// Copyright (c) 2026 QubeTX - ES Development LLC. All rights reserved.
import {
  initialProgress,
  type SpeedTestProvider,
  type SpeedTestProgress,
  type SpeedTestResult,
} from '../../types/speedtest';
import { RunBudget, locateMlab, locateSupplementary } from '../acquisition-v5';
import { median, type Direction, type StopReason } from '../measurement-v5';
import type { EngineOptions } from '../engine-v5';
import { collect, Allowance, makePayload, type Target } from './collect';
import {
  agree,
  measure,
  scoreDirection,
  scoreProbes,
  type Job,
  type Trace,
  type Source,
  type Outcome,
  type RunRecord,
} from './score';
import { Reference, idleProbes, loadProbes, delay } from './probes';
import contract from './contract.json';

type Options = EngineOptions & { consentActive?: () => boolean };
const dirs = ['download', 'upload'] as const;
const cloudflare: Target = {
  machine: 'speed.cloudflare.com',
  download: 'https://speed.cloudflare.com/__down',
  upload: 'https://speed.cloudflare.com/__up',
  probe: 'https://speed.cloudflare.com/__down?bytes=0',
};
const transient = (reason?: string) => /^(Transfer failed|HTTP 50[0234])$/.test(reason ?? '');
const mlab = (s: Source) => s === 'msak' || s === 'ndt7';
const label = (s: Source) => (s === 'ndt7' ? 'M-Lab NDT7' : contract.networkGroups[s]);

export function planBase(sources: Source[], deep: boolean, reverse: boolean): Job[] {
  const first = reverse ? [...sources].reverse() : [...sources];
  const both = first.findIndex((p) => ['cloudflare', 'librespeed', 'msak'].includes(p));
  if (both > 0) first.unshift(...first.splice(both, 1));
  const rounds = deep ? [first, [...first].reverse()] : [first];
  return rounds.flatMap((order, r) =>
    order.flatMap((provider) =>
      dirs
        .filter((d) => d === 'download' || ['cloudflare', 'librespeed', 'msak'].includes(provider))
        .map((direction) => ({
          provider,
          direction,
          pass: r + 1,
          purpose: 'base' as const,
          durationMs: contract.profiles[deep ? 'full' : 'fast'].directionMs,
        })),
    ),
  );
}

// Rebuild the remaining plan after each Quick transfer. Include attempted
// jobs because discovery and time-limit skips do not always leave a trace.
export function confirmations(traces: Trace[], deep: boolean, attempted: Job[] = []): Job[] {
  const pending: { priority: number; job: Job }[] = [];
  for (const direction of dirs) {
    const metric = scoreDirection(traces, direction, deep ? 'full' : 'fast');
    const ranked = metric.contributors.sort((a, b) =>
      !deep && metric.variable ? a.mbps - b.mbps : b.mbps - a.mbps,
    );
    for (const c of ranked) {
      const provider = c.provider;
      const add = (pass: number, priority: number) => {
        pending.push({
          priority,
          job: {
            provider,
            direction,
            purpose: 'confirm',
            pass,
            durationMs: deep ? contract.profiles.full.directionMs : contract.confirmationMs,
          },
        });
      };
      if (deep) {
        if (c.mbps > 0 && (c.passes.length === 1 || !agree(c.passes[0], c.passes[1]))) add(3, 0);
        continue;
      }
      if (!metric.variable && (c !== ranked[0] || c.mbps <= 0)) continue;
      const same = (t: Job | Trace) => t.direction === direction && t.provider === provider;
      const runs = traces.filter(same);
      const tried = (pass: number) =>
        runs.some((t) => t.pass === pass) || attempted.some((j) => same(j) && j.pass === pass);
      if (tried(3)) continue;

      const base = runs.find((t) => t.purpose === 'base' && measure(t).mbps !== null);
      if (!base) continue;
      if (!tried(2) || base.pass === 2) {
        // Include observed stalls when a peer disagrees. Cover both paths
        // before tie-breaks, then spend spare time on ordinary rankings.
        add(base.pass + 1, metric.variable ? 0 : 2);
        continue;
      }
      const check = runs.find((t) => t.pass === 2 && t.purpose === 'confirm');
      if (!check || (check.stopReason !== 'complete' && !transient(check.reason))) continue;
      const rate = measure(check).mbps;
      if (rate !== null && check.route === base.route && agree(c.mbps, rate)) continue;
      add(3, metric.variable && !c.verified ? 1 : 3);
    }
  }
  return pending.sort((a, b) => a.priority - b.priority).map((p) => p.job);
}

export class V6Provider implements SpeedTestProvider {
  name = 'SpeedQX';
  supportsPacketLoss = false;
  requiresConsent = false;
  private run?: RunBudget;
  constructor(private readonly options: Options = {}) {}
  stop(reason: StopReason = 'cancelled') {
    this.run?.stop(reason);
  }

  async start(onProgress: (progress: SpeedTestProgress) => void): Promise<SpeedTestResult> {
    this.stop();
    const profile = this.options.profile ?? 'fast',
      deep = profile === 'full',
      policy = contract.profiles[profile];
    const consent = this.options.consent === true && (this.options.consentActive?.() ?? true) === true;
    const canUseMLab = () => consent && (this.options.consentActive?.() ?? true) === true;
    const run = new RunBudget(this.options.maxBytes ?? policy.defaultMaxBytes, policy.capMs);
    this.run = run;
    const { signal } = run;
    const runId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    const targets = new Map<Source, Target>([['cloudflare', cloudflare]]);
    const blocked = new Map<Source, string>();
    const refs = [new Reference(cloudflare.probe!)];
    const traces: Trace[] = [],
      jobs: Outcome[] = [],
      warnings = new Set<string>();
    let progress = initialProgress(),
      counted = 0,
      active = 0,
      payload: Uint8Array | undefined;
    let total = 0;
    const elapsed = () => performance.now() - run.started;
    const emit = (patch: Partial<SpeedTestProgress>) => {
      progress = {
        ...progress,
        ...patch,
        runData: {
          confirmedBytes: counted + active,
          budgetBytes: run.used,
          byteLimit: run.limit,
          elapsedMs: elapsed(),
        },
      };
      onProgress(progress);
    };
    const hidden = () => {
      if (document.hidden) run.stop('background');
    };
    const pageHidden = () => run.stop('background');
    const offline = () => run.stop('network-change');
    const connection = (navigator as Navigator & { connection?: EventTarget & { type?: string } }).connection;
    const type = connection?.type;
    const changed = () => {
      if (type && type !== connection?.type) offline();
    };
    const refuse = (provider: Source, message: string) => {
      if (mlab(provider) && message.includes('429')) {
        blocked.set('ndt7', 'M-Lab rate limit');
        blocked.set('msak', 'M-Lab rate limit');
      } else blocked.set(provider, message);
      warnings.add(label(provider) + ': ' + message);
    };
    const rateLimited = (key: Source) =>
      (key === 'cloudflare' && refs[0].rateLimited) || (key === 'librespeed' && refs[1]?.rateLimited);
    const canAttempt = ({ provider, direction }: Job) =>
      !blocked.has(provider) &&
      !rateLimited(provider) &&
      (!mlab(provider) || canUseMLab()) &&
      (!targets.has(provider) || !!targets.get(provider)?.[direction]);
    const discover = async (key: Source, duration: number) => {
      if (rateLimited(key)) refuse(key, 'HTTP 429');
      if (signal.aborted || blocked.has(key)) return;
      if (mlab(key) && !canUseMLab()) {
        refuse(key, 'Consent unavailable');
        return;
      }
      if (targets.has(key)) return targets.get(key);
      try {
        const value =
          key === 'msak' || key === 'ndt7'
            ? await locateMlab(key, duration, run)
            : key === 'cloudflare'
              ? cloudflare
              : await locateSupplementary(key, run);
        if (key === 'librespeed' && value.upload) {
          const u = new URL(value.upload);
          u.searchParams.set('cors', 'true');
          value.upload = u.href;
        }
        targets.set(key, value);
        return value;
      } catch (e) {
        if (!signal.aborted) refuse(key, String(e).includes('429') ? 'HTTP 429' : 'Discovery unavailable');
      }
    };
    async function transfer(job: Job, upcomingBase: readonly Job[] = []) {
      if (signal.aborted) return;
      if (run.used >= run.limit) {
        run.stop('byte-limit');
        return;
      }
      const { provider, direction, purpose, pass, durationMs } = job;
      const entry: Outcome = { ...job };
      jobs.push(entry);
      const step = { runId, pass, purpose, direction, index: jobs.length, count: total };
      emit({
        step,
        phase: 'discovering',
        warmingUp: false,
        currentProvider: label(provider),
        serverName: null,
        // Show the other direction's qualified base reading between jobs.
        downloadSpeed:
          direction === 'download' ? null : scoreDirection(traces, 'download', profile).sustainedMbps,
        uploadSpeed: direction === 'upload' ? null : scoreDirection(traces, 'upload', profile).sustainedMbps,
        downloadProgress: 0,
        uploadProgress: 0,
      });
      const target = await discover(provider, durationMs);
      if (!target?.[direction] || signal.aborted || (mlab(provider) && !canUseMLab())) {
        entry.reason = signal.aborted ? run.reason : (blocked.get(provider) ?? 'Direction unavailable');
        return;
      }
      if (purpose !== 'base' && policy.capMs - elapsed() < durationMs) {
        entry.reason = 'Insufficient time';
        return;
      }
      const remaining = run.limit - run.used;
      // Only hold data for an unmeasured direction that can still use it.
      const other = direction === 'download' ? 'upload' : 'download';
      const reserve =
        !traces.some((t) => t.direction === other && measure(t).mbps !== null) &&
        upcomingBase.some((next) => next.direction === other && canAttempt(next))
          ? Math.ceil(remaining * (direction === 'download' ? 0.25 : 0.5))
          : 0;
      const allowance = new Allowance(run, remaining - reserve);
      if (allowance.left < 1024) {
        entry.reason = 'Insufficient data';
        run.stop('byte-limit');
        return;
      }
      const owner = new AbortController(),
        end = () => owner.abort();
      signal.addEventListener('abort', end, { once: true });
      emit({ phase: direction, serverName: target.machine, warmingUp: true });
      if (direction === 'upload') payload ??= makePayload(contract.maxRequestBytes);
      entry.startedMs = elapsed();
      const previous = refs.map(({ record: r }) => ({
        count: r.samples[direction].length,
        attempts: r.attempts[direction],
        failures: r.failures[direction],
      }));
      let validLoad = false;
      const probing = purpose === 'base' ? loadProbes(refs, direction, owner.signal) : Promise.resolve();
      try {
        const ref = refs.find((r) => r.record.reference === target.machine);
        const baseline = ref?.record.samples.idle.length ? median(ref.record.samples.idle) : 0;
        const trace = await collect(
          job,
          target,
          allowance,
          (rate, pct, n) => {
            active = n;
            emit({
              warmingUp: (pct / 100) * durationMs < contract.warmupMs,
              ...(direction === 'download'
                ? { downloadProgress: pct, downloadSpeed: rate }
                : { uploadProgress: pct, uploadSpeed: rate }),
            });
          },
          baseline,
          direction === 'upload' ? payload : undefined,
        );
        entry.traceIndex = traces.length;
        traces.push(trace);
        counted += trace.points[trace.points.length - 1].bytes;
        const result = measure(trace);
        validLoad = result.mbps !== null;
        if (result.reason) {
          entry.reason = result.reason;
          if (result.reason.includes('429')) {
            refuse(provider, 'HTTP 429');
            if (ref) ref.rateLimited = true;
          } else if (mlab(provider) && trace.stopReason === 'failed') targets.delete(provider);
        }
      } finally {
        active = 0;
        end();
        signal.removeEventListener('abort', end);
        await probing;
        entry.endedMs = elapsed();
        // A failed transfer cannot establish a direction-specific load.
        if (!validLoad)
          refs.forEach(({ record: r }, i) => {
            r.samples[direction].length = previous[i].count;
            r.attempts[direction] = previous[i].attempts;
            r.failures[direction] = previous[i].failures;
          });
      }
      if (run.used >= run.limit) run.stop('byte-limit');
      if (!signal.aborted) await delay(200, signal);
    }

    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('offline', offline);
    window.addEventListener('pagehide', pageHidden);
    connection?.addEventListener('change', changed);
    try {
      hidden();
      emit({ phase: 'discovering', currentProvider: 'Finding nearby networks' });
      const libre = await discover('librespeed', policy.directionMs);
      if (libre?.upload) refs.push(new Reference(libre.upload));
      const second = canUseMLab() ? await discover('msak', policy.directionMs) : undefined;
      const sources: Source[] = ['cloudflare'];
      if (second) sources.push('msak');
      if (libre && (deep || !second)) sources.push('librespeed');
      if (deep) sources.push('cachefly', 'vultr', 'fastcom');
      if (!consent) warnings.add('M-Lab omitted without consent');
      emit({ phase: 'latency', currentProvider: 'Idle response time' });
      await idleProbes(refs, policy.idleCount, signal, () => {
        const summary = scoreProbes(refs.map((r) => r.record));
        emit({ ping: summary.ping, jitter: summary.jitter });
      });
      const reverse = Math.random() < 0.5;
      // Never let a group of download-only routes precede the first upload.
      const base = planBase(sources, deep, reverse);
      const alternate = !deep && second && libre ? planBase(['librespeed'], false, false) : [];
      const runBase = async (plan: Job[], fallback: Job[] = []) => {
        total += plan.length;
        for (const [index, job] of plan.entries()) {
          if (signal.aborted) break;
          await transfer(job, plan.slice(index + 1).concat(fallback));
        }
      };
      await runBase(base, alternate);
      // An unmeasured direction always qualifies for the alternate. Decide
      // which jobs actually run only after the main providers have finished.
      if (alternate.length && !signal.aborted) {
        await runBase(alternate.filter((j) => scoreDirection(traces, j.direction).contributors.length < 2));
      }
      // Recover a missing Quick direction once, only after the alternate
      // had its chance. Never retry rate limits or invalid response bodies.
      if (!deep && !signal.aborted) {
        const recovery: Job[] = [];
        for (const direction of dirs) {
          if (scoreDirection(traces, direction).sustainedMbps !== null) continue;
          const failed = jobs.find(
            (j) => j.direction === direction && !mlab(j.provider) && canAttempt(j) && transient(j.reason),
          );
          if (failed && policy.capMs - elapsed() >= (recovery.length + 1) * failed.durationMs)
            recovery.push({
              direction,
              provider: failed.provider,
              durationMs: failed.durationMs,
              purpose: 'base',
              pass: 2,
            });
        }
        await runBase(recovery);
      }
      if (deep) {
        const extra = confirmations(traces, true);
        if (canUseMLab() && !blocked.has('ndt7'))
          for (const direction of dirs)
            extra.push({ provider: 'ndt7', direction, durationMs: 10000, pass: 1, purpose: 'diagnostic' });
        total += extra.length;
        for (const job of extra) {
          if (signal.aborted) break;
          await transfer(job);
        }
      } else {
        while (!signal.aborted) {
          const plan = confirmations(traces, false, jobs);
          if (!plan.length) break;
          total = jobs.length + plan.length;
          await transfer(plan[0]);
        }
      }
    } finally {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('offline', offline);
      window.removeEventListener('pagehide', pageHidden);
      connection?.removeEventListener('change', changed);
      run.dispose();
      if (this.run === run) this.run = undefined;
    }
    const download = scoreDirection(traces, 'download', profile),
      upload = scoreDirection(traces, 'upload', profile);
    const probes = refs.map((r) => r.record),
      latency = scoreProbes(probes);
    const record: RunRecord = {
      runId,
      consent,
      jobs,
      traces,
      probes,
      latency,
      download,
      upload,
      primaryProviders: {
        download: download.contributors.map((c) => c.provider),
        upload: upload.contributors.map((c) => c.provider),
      },
      elapsedMs: elapsed(),
      byteLimit: run.limit,
      budgetBytes: run.used,
      bytesTransferred: counted,
      stopReason:
        run.reason === 'complete' &&
        download.sustainedMbps === null &&
        upload.sustainedMbps === null &&
        latency.ping === null
          ? 'failed'
          : run.reason,
    };
    for (const d of dirs) for (const warning of record[d].warnings) warnings.add(d + ': ' + warning);
    if (latency.jitter === null) warnings.add('Insufficient idle samples for jitter');
    const result: SpeedTestResult = {
      provider: this.name,
      methodologyVersion: contract.version,
      platform: 'web',
      timestamp: Date.now(),
      providerSet: profile,
      measurement: record,
      v6: record,
      warnings: [...warnings],
      serverName: 'HTTP references',
      packetLoss: null,
      // Numeric aliases serve legacy consumers only. All v6 presentation reads the nullable record.
      ping: latency.ping ?? 0,
      jitter: latency.jitter ?? 0,
      downloadSpeed: download.sustainedMbps ?? 0,
      uploadSpeed: upload.sustainedMbps ?? 0,
    };
    emit({
      phase: 'complete',
      warmingUp: false,
      ping: latency.ping,
      jitter: latency.jitter,
      downloadSpeed: download.sustainedMbps,
      uploadSpeed: upload.sustainedMbps,
    });
    return result;
  }
}
