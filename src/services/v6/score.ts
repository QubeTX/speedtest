// Copyright (c) 2026 QubeTX - ES Development LLC. All rights reserved.
import contract from './contract.json';
import type { TestProfile } from '../../types/speedtest';
import {
  median,
  latencyStatistics,
  type Direction,
  type MeasurementTrace,
  type StopReason,
} from '../measurement-v5';

export type Source = keyof typeof contract.networkGroups;
export type Purpose = 'base' | 'confirm' | 'diagnostic';
export interface Trace extends MeasurementTrace {
  provider: Source;
  pass: number;
  purpose: Purpose;
  /** No URLs containing query parameters. Distinguishes different machines for repeats. */
  route: string;
  confirmedLanes: number;
  offeredBytes: number;
  maxGapMs: number;
  protocol?: string;
  reportAgeMs?: number;
  reason?: string;
}
export interface Job {
  provider: Source;
  direction: Direction;
  purpose: Purpose;
  pass: number;
  durationMs: number;
}
export type Outcome = Job & { reason?: string; traceIndex?: number; startedMs?: number; endedMs?: number };
export type Phase = 'idle' | Direction;
export interface ProbeSet {
  reference: string;
  samples: Record<Phase, number[]>;
  failures: Record<Phase, number>;
  attempts: Record<Phase, number>;
}
export function newProbes(reference: string): ProbeSet {
  return {
    reference,
    samples: { idle: [], download: [], upload: [] },
    attempts: { idle: 0, download: 0, upload: 0 },
    failures: { idle: 0, download: 0, upload: 0 },
  };
}
export function average(rates: number[]) {
  return rates.length ? rates.reduce((total, n) => total + n, 0) / rates.length : null;
}
function spread(values: number[]) {
  return values.length > 1 ? { lower: Math.min(...values), upper: Math.max(...values) } : null;
}
const phases = ['idle', 'download', 'upload'] as const;
export function scoreProbes(sets: ProbeSet[]) {
  // A reference used twice still has only one vote. Combine its samples
  // before computing medians instead of weighting by the number of attempts.
  const byHost = new Map<string, ProbeSet>();
  for (const set of sets) {
    const pooled = byHost.get(set.reference) ?? newProbes(set.reference);
    for (const phase of phases) {
      pooled.samples[phase].push(...set.samples[phase]);
      pooled.attempts[phase] += set.attempts[phase];
      pooled.failures[phase] += set.failures[phase];
    }
    byHost.set(set.reference, pooled);
  }
  const references = [...byHost.values()].map((set) => {
    const row = (phase: Phase) => {
      const values = set.samples[phase].filter((x) => Number.isFinite(x) && x >= 0);
      const stats = values.length >= contract.minimumPingSamples ? latencyStatistics(values) : null;
      return {
        count: values.length,
        median: stats?.p50 ?? null,
        jitter: stats && values.length >= contract.minimumJitterSamples ? stats.pdv : null,
        failed: set.failures[phase],
        attempted: set.attempts[phase],
      };
    };
    return { reference: set.reference, idle: row('idle'), download: row('download'), upload: row('upload') };
  });
  const qualified = references.filter((r) => r.idle.median !== null);
  function loaded(phase: Direction) {
    const matched = qualified.filter((r) => r[phase].median !== null);
    return {
      ms: average(matched.map((r) => r[phase].median!)),
      delta: average(matched.map((r) => r[phase].median! - r.idle.median!)),
      references: matched.map((r) => r.reference),
    };
  }
  return {
    references,
    ping: average(qualified.map((r) => r.idle.median!)),
    jitter: average(qualified.flatMap((r) => r.idle.jitter ?? [])),
    download: loaded('download'),
    upload: loaded('upload'),
    failures: phases.reduce((n, phase) => n + sets.reduce((s, r) => s + r.failures[phase], 0), 0),
    attempts: phases.reduce((n, phase) => n + sets.reduce((s, r) => s + r.attempts[phase], 0), 0),
  };
}
export function measure(t: Trace) {
  const missing = (reason: string) => ({ mbps: null, bytes: 0, ms: 0, intervals: 0, reason });
  if (t.integrityError || t.stopReason === 'failed')
    return missing(t.integrityError || t.reason || 'Transfer failed');
  if (
    t.confirmedLanes !== t.streams ||
    !Number.isSafeInteger(t.streams) ||
    t.streams < 1 ||
    t.accounting !==
      (t.direction === 'download'
        ? 'received'
        : t.transport === 'websocket'
          ? 'server-received'
          : 'completed-request')
  )
    return missing('Incomplete receiver evidence');
  if ((t.reportAgeMs ?? 0) > contract.maxReportAgeMs) return missing('Receiver reports expired');
  if (!Number.isFinite(t.warmupMs) || t.warmupMs < 0) return missing('Invalid warm-up');
  let bytes = 0,
    ms = 0,
    intervals = 0;
  for (let i = 0; i < t.points.length; i++) {
    const p = t.points[i],
      prev = t.points[i - 1];
    if (
      !Number.isSafeInteger(p.bytes) ||
      p.bytes < 0 ||
      !Number.isFinite(p.t) ||
      p.t < 0 ||
      (prev && (p.t <= prev.t || p.bytes < prev.bytes))
    )
      return missing('Invalid counters');
    if (!prev || prev.t < t.points[0].t + t.warmupMs || prev.valid === false || p.valid === false) continue;
    bytes += p.bytes - prev.bytes;
    ms += p.t - prev.t;
    intervals++;
  }
  if (ms < contract.minimumMs || intervals < 2) return missing('Insufficient time after warm-up');
  return { mbps: (bytes * 0.008) / ms, bytes, ms, intervals, reason: null };
}

export function agree(a: number, b: number) {
  return Math.max(a, b) - Math.min(a, b) <= contract.tolerance * Math.max(a, b);
}
export function confirm(rates: number[]) {
  if (rates.length === 2 && rates.every((r) => r > 0) && agree(rates[0], rates[1])) return Math.min(...rates);
  if (rates.length === 3) {
    const [lo, mid, hi] = [...rates].sort((a, b) => a - b);
    if (mid > 0 && (agree(lo, mid) || agree(mid, hi))) return mid;
  }
  return null;
}

type ScoredPass = { mbps: number; purpose: Purpose; complete: boolean };

function varied(rates: number[]) {
  return rates.length > 1 && Math.min(...rates) < (1 - contract.variationThreshold) * Math.max(...rates);
}

// Quick has one base pass per network. Correct an outlier in either direction
// only with two complete, mutually consistent checks on that exact route.
function recheckMedian(passes: Map<number, ScoredPass>) {
  const first = passes.get(1),
    second = passes.get(2),
    third = passes.get(3);
  if (
    passes.size !== 3 ||
    first?.purpose !== 'base' ||
    second?.purpose !== 'confirm' ||
    third?.purpose !== 'confirm' ||
    !first.complete ||
    !second.complete ||
    !third.complete
  )
    return null;
  const rates = [first.mbps, second.mbps, third.mbps];
  if (
    varied([second.mbps, third.mbps]) ||
    !varied([first.mbps, second.mbps]) ||
    !varied([first.mbps, third.mbps])
  )
    return null;
  return { mbps: median(rates), rates };
}

export function scoreDirection(traces: Trace[], direction: Direction, profile: TestProfile = 'fast') {
  const groups = new Map<
    string,
    {
      bytes: number;
      ms: number;
      count: number;
      base: number[];
      routes: Map<string, Map<number, ScoredPass>>;
      provider: Source;
    }
  >();
  const warnings = new Set<string>();
  for (const t of traces) {
    if (!Object.prototype.hasOwnProperty.call(contract.networkGroups, t.provider)) {
      warnings.add('Unknown network');
      continue;
    }
    if (t.direction !== direction || t.purpose === 'diagnostic' || t.provider === 'ndt7') continue;
    const m = measure(t);
    if (m.mbps === null) {
      warnings.add(t.provider + ': ' + m.reason);
      continue;
    }
    if (t.maxGapMs > 2 * contract.sampleMs) warnings.add('Delayed sampling on ' + t.provider);
    const key = contract.networkGroups[t.provider];
    const group = groups.get(key) ?? {
      bytes: 0,
      ms: 0,
      count: 0,
      base: [] as number[],
      routes: new Map<string, Map<number, ScoredPass>>(),
      provider: t.provider,
    };
    if ([...group.routes.values()].some((passes) => passes.has(t.pass))) continue;
    const repeats = group.routes.get(t.route) ?? new Map<number, ScoredPass>();
    repeats.set(t.pass, { mbps: m.mbps, purpose: t.purpose, complete: t.stopReason === 'complete' });
    group.routes.set(t.route, repeats);
    if (t.purpose === 'base') {
      group.bytes += m.bytes;
      group.ms += m.ms;
      group.count += m.intervals;
      group.base.push(m.mbps);
    }
    groups.set(key, group);
  }
  const networks = [...groups.entries()].filter(([, g]) => g.ms > 0).sort(([a], [b]) => a.localeCompare(b));
  const quick = profile === 'fast';
  const observations: number[] = [];
  const contributors = networks.map(([network, g]) => {
    const routes = [...g.routes.values()];
    const correction = quick && routes.length === 1 ? recheckMedian(routes[0]) : null;
    const inconsistent = routes.some((passes) => varied([...passes.values()].map((p) => p.mbps)));
    if (inconsistent) warnings.add(network + ' passes differed by over 20%');
    // Verification concerns this network's own vote. Another network's
    // repeatable speed (or a different machine) cannot validate it.
    const verified =
      quick &&
      (correction !== null ||
        routes.some((passes) => {
          const completed = [...passes.values()].filter((p) => p.complete);
          const base = completed.find((p) => p.purpose === 'base');
          return base && completed.some((p) => p.purpose === 'confirm' && !varied([p.mbps, base.mbps]));
        }));
    if (quick) for (const route of routes) for (const pass of route.values()) observations.push(pass.mbps);
    return {
      network,
      provider: g.provider,
      weight: 1 / networks.length,
      mbps: correction?.mbps ?? (g.bytes * 0.008) / g.ms,
      passes: g.base,
      variation: spread(g.base),
      inconsistent,
      verified: quick ? verified : undefined,
      medianOf: correction?.rates,
    };
  });
  const rates = contributors.map((c) => c.mbps);
  const variable = varied(rates) || varied(observations) || contributors.some((c) => c.inconsistent);
  const unresolved = quick && variable ? contributors.filter((c) => !c.verified) : [];
  for (const c of unresolved)
    warnings.add(c.network + ' rate is provisional. No complete same-route recheck verified it within 20%.');
  const high = networks
    .flatMap(([network, g]) =>
      [...g.routes].flatMap(([route, passes]) => {
        const runs = [...passes.entries()].sort(([a], [b]) => a - b).map(([, value]) => value.mbps);
        const speed = confirm(runs);
        return speed === null ? [] : [{ network, provider: g.provider, route, runs, mbps: speed }];
      }),
    )
    .sort((a, b) => b.mbps - a.mbps || a.route.localeCompare(b.route));
  const fastest = high[0] ?? null;
  const sustainedMbps = average(rates);
  if (!networks.length) warnings.add('No qualifying transfer');
  if (networks.length === 1) warnings.add('One network measured');
  if (varied(rates)) warnings.add('Network speeds differed by over 20%');
  else if (variable && !contributors.some((c) => c.inconsistent))
    warnings.add('Individual pass speeds differed by over 20%');
  if (fastest && sustainedMbps !== null && fastest.mbps < sustainedMbps)
    warnings.add('Only a lower rate repeated consistently');
  return {
    sustainedMbps,
    variable,
    ceilingMbps: fastest?.mbps ?? null,
    fastest,
    contributors,
    tied: high.filter((h) => h.mbps === fastest?.mbps).map((h) => h.provider),
    qualification: !networks.length
      ? ('unavailable' as const)
      : unresolved.length
        ? ('provisional' as const)
        : ('measured' as const),
    measuredMs: networks.reduce((n, [, g]) => n + g.ms, 0),
    measuredBytes: networks.reduce((n, [, g]) => n + g.bytes, 0),
    samples: networks.reduce((n, [, g]) => n + g.count, 0),
    repeatability: spread(rates),
    warnings: [...warnings],
  };
}
export interface RunRecord {
  runId: string;
  consent: boolean;
  jobs: Outcome[];
  probes: ProbeSet[];
  latency: ReturnType<typeof scoreProbes>;
  download: ReturnType<typeof scoreDirection>;
  upload: ReturnType<typeof scoreDirection>;
  traces: Trace[];
  primaryProviders: Record<Direction, Source[]>;
  elapsedMs: number;
  byteLimit: number;
  budgetBytes: number;
  bytesTransferred: number;
  stopReason: StopReason;
}
