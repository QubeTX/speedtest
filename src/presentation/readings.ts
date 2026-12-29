import type { SpeedTestResult, SpeedTestProgress, SpeedUnit } from '../types/speedtest';
import type {
  Direction,
  MeasurementSummary,
  MeasurementTrace,
  DirectionEstimate,
} from '../services/measurement-v5';

import { agree, measure, type Outcome, type RunRecord, type Trace } from '../services/v6/score';
import contract from '../services/v6/contract.json';

type Value = number | null;
export type Live = SpeedTestProgress;
export type PassTrace = MeasurementTrace & Partial<Omit<Trace, keyof MeasurementTrace>>;
type Estimate = DirectionEstimate & Partial<Pick<RunRecord[Direction], 'contributors' | 'fastest' | 'tied'>>;
export type RecordView = Omit<MeasurementSummary, Direction | 'traces'> &
  Record<Direction, Estimate> & {
    jobs?: Outcome[];
    traces: PassTrace[];
    latency?: RunRecord['latency'];
  };
export const labels = ['Download', 'Upload', 'Ping', 'Jitter'] as const;
export const stopLabels = {
  complete: 'Test complete',
  'time-limit': 'Time limit reached',
  'byte-limit': 'Data limit reached',
  cancelled: 'Test stopped',
  background: 'Test interrupted in background',
  'network-change': 'Network changed',
  failed: 'Test failed',
};

// Use the engine's qualified measurement, never a hovered interval or a peak.
export function passReading(trace: PassTrace) {
  const isV6 = (t: PassTrace): t is Trace => t.purpose !== undefined && t.confirmedLanes !== undefined;
  return isV6(trace) ? measure(trace) : null;
}

export function repeatNote(run: RecordView, direction: Direction) {
  const metric = run[direction];
  if (metric.ceilingMbps !== null || !metric.contributors) return null;
  if (!metric.contributors.length) return 'No usable base pass.';
  const tolerance = Math.round(contract.tolerance * 100) + '%';
  const routes = new Map<string, { network: string; rates: number[] }>();
  const seen = new Set<string>();
  let incomplete = false;
  for (const t of run.traces) {
    if (t.direction !== direction || t.purpose === 'diagnostic' || t.provider === 'ndt7') continue;
    const source = metric.contributors.find((c) => c.provider === t.provider);
    if (!source) continue;
    const mbps = passReading(t)?.mbps;
    if (mbps == null) {
      if (t.purpose === 'confirm') incomplete = true;
      continue;
    }
    const pass = source.network + '/' + t.pass;
    if (seen.has(pass)) continue;
    seen.add(pass);
    const key = JSON.stringify([source.network, t.route]);
    const route = routes.get(key) ?? { network: source.network, rates: [] as number[] };
    route.rates.push(mbps);
    routes.set(key, route);
  }
  const repeated = [...routes.values()].filter((r) => r.rates.length >= 2);
  if (repeated.length) {
    if (repeated.every((r) => r.rates.filter((n) => n > 0).length < 2))
      return 'Two positive rates are needed on the same route.';
    const { network, rates } = repeated[0];
    if (repeated.length === 1 && rates.length === 2 && !agree(rates[0], rates[1]))
      return network + ' passes differed by more than ' + tolerance + '.';
    return 'No two usable passes on the same route agreed within ' + tolerance + '.';
  }
  if (run.stopReason !== 'complete') return stopLabels[run.stopReason] + ' before confirmation.';
  const skipped = run.jobs?.find((j) => j.direction === direction && j.purpose === 'confirm' && j.reason);
  if (skipped?.reason === 'Insufficient data') return 'Too little data left for a confirmation pass.';
  if (skipped?.reason === 'Insufficient time') return 'Too little time left for a confirmation pass.';
  if (incomplete || skipped) return 'The confirmation pass didn’t yield a usable rate.';
  return 'Needs two usable passes on the same route within ' + tolerance + '.';
}
export function readResult(result: SpeedTestResult | null) {
  if (!result) return null;
  const record: RecordView | undefined = result.v6 ?? result.measurement;
  if (!record) return null;
  // Pick one version for the entire run. The legacy numbers are zero-filled.
  const latency = result.v6
    ? result.v6.latency
    : { ping: result.latencyStats?.p50 ?? null, jitter: result.latencyStats?.pdv ?? null };
  const values = [record.download.sustainedMbps, record.upload.sustainedMbps, latency.ping, latency.jitter];
  // An individual pass can exhaust its allocation while the run still has a reserve.
  const limitedDirection = record.traces?.find(
    (t) => t.stopReason === 'byte-limit' && record[t.direction].sustainedMbps === null,
  )?.direction;
  const limited = record.stopReason === 'complete' && limitedDirection !== undefined;
  const missing = labels.filter((_, i) => values[i] === null);
  const failed =
    missing.length === labels.length &&
    (record.stopReason === 'failed' || record.stopReason === 'complete') &&
    !limited;
  const partial = record.stopReason !== 'complete' || missing.length > 0;
  const variable = (['download', 'upload'] as const).filter((d) => result.v6?.[d].variable);
  const provisional = variable.filter((d) => record[d].qualification === 'provisional');
  const affected = provisional.length ? provisional : variable;
  const passConflict = variable.some((d) => result.v6?.[d].contributors.some((c) => c.inconsistent));
  const readings =
    affected.length === 2 ? 'Download and upload' : affected[0] === 'download' ? 'Download' : 'Upload';
  function explain(run: RecordView) {
    if (!partial) return '';
    if (failed) {
      return run.jobs?.some((j) => j.reason?.includes('429'))
        ? 'A test server limited requests. Wait a few minutes before retrying.'
        : 'No test server returned enough data. Check your connection and try again.';
    }
    if (run.stopReason === 'background') return 'The page was hidden. Keep this tab visible during the test.';
    if (run.stopReason === 'network-change') return 'Your connection changed. Retry when it’s stable.';
    if (run.stopReason !== 'complete') return stopLabels[run.stopReason] + '.';
    if (missing.length === 1 && missing[0] === 'Jitter' && run.latency?.references) {
      const count = Math.max(0, ...run.latency.references.map((r) => r.idle.count));
      return `Jitter needs ${contract.minimumJitterSamples} idle replies from one server. The most any server returned was ${count}.`;
    }
    return 'Too few samples for ' + missing.join(', ').toLowerCase() + '. See Advanced for details.';
  }
  return {
    record,
    failed,
    explanation: explain(record),
    values,
    limitedDirection,
    status: failed
      ? 'Test failed'
      : record.stopReason === 'complete' && partial
        ? 'Limited results'
        : stopLabels[record.stopReason],
    partial,
    variation: provisional.length
      ? readings +
        (provisional.length === 1 ? ' is' : ' are') +
        ' provisional. See Advanced for unverified rates.'
      : variable.length
        ? passConflict
          ? readings + ' varied by over 20%. See Advanced.'
          : 'Speeds differed by over 20% across networks.'
        : '',
  };
}
export function numberText(value: number) {
  if (value === 0) return '0';
  const digits = Math.min(12, Math.max(2, 1 - Math.floor(Math.log10(Math.abs(value)))));
  const rounded = +value.toFixed(digits);
  return rounded === 0 ? value.toExponential(1) : String(rounded);
}
// Keep ordinary instrument readings on a two-place scale without rounding
// small, positive values to a false zero. Reports retain their own precision.
export function instrumentText(text: string) {
  return /^\d+(\.\d{1,2})?$/.test(text) ? Number(text).toFixed(2) : text;
}
export function rate(value: Value, preference: SpeedUnit = 'auto') {
  const unit =
    preference === 'auto'
      ? value != null && value >= 1000
        ? 'Gbps'
        : value != null && value > 0 && value < 1
          ? 'Kbps'
          : 'Mbps'
      : preference;
  const scale = unit === 'Kbps' ? 1000 : unit === 'Gbps' ? 0.001 : 1;
  return { text: value === null ? 'Unavailable' : numberText(value * scale), unit };
}
// Keep Auto on one scale throughout a run. Explicit preferences still win.
export function liveRate(value: Value, preference: SpeedUnit) {
  return rate(value, preference === 'auto' ? 'Mbps' : preference);
}
export function timing(value: Value) {
  return { text: value === null ? 'Unavailable' : numberText(value), unit: 'ms' };
}
export function formatValue(value: Value, unit: SpeedUnit | 'ms') {
  if (value === null) return 'Unavailable';
  const reading = unit === 'ms' ? timing(value) : rate(value, unit);
  return reading.text + ' ' + reading.unit;
}
export function bytes(n: number) {
  if (n >= 1e9) return numberText(n / 1e9) + ' GB';
  if (n >= 1e6) return numberText(n / 1e6) + ' MB';
  if (n >= 1000) return numberText(n / 1000) + ' KB';
  return n + ' B';
}
export const timer = (elapsed: number) =>
  [Math.floor(elapsed / 60000), Math.floor(elapsed / 1000) % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
export function currentStep(p: Live) {
  const direction = p.phase === 'download' || p.phase === 'upload' ? p.phase : null;
  const { step } = p;
  const valid = direction && (!step || step.direction === direction);
  const value = valid ? (direction === 'download' ? p.downloadSpeed : p.uploadSpeed) : null;
  const progress = valid ? (direction === 'download' ? p.downloadProgress : p.uploadProgress) : 0;
  const purpose =
    step?.purpose === 'diagnostic' ? 'Comparing' : step?.purpose === 'confirm' ? 'Confirming' : 'Measuring';
  const key = step ? step.runId + '-' + step.index : direction + '-' + p.currentProvider;
  return {
    key,
    direction,
    value,
    progress,
    title:
      valid && p.warmingUp
        ? direction === 'download'
          ? 'Download warm-up'
          : 'Upload warm-up'
        : purpose + ' ' + direction,
    source: p.currentProvider + (step ? ' · Pass ' + step.pass : ''),
  };
}
// Invalid counters create gaps on both sides. An observed flat counter is still a measurement.
export function intervals(trace: PassTrace) {
  const { points, warmupMs } = trace;
  return points.slice(1).map((p, i) => {
    const prev = points[i],
      dt = p.t - prev.t,
      delta = p.bytes - prev.bytes;
    if (
      prev.valid === false ||
      p.valid === false ||
      dt <= 0 ||
      delta < 0 ||
      prev.t < 0 ||
      prev.bytes < 0 ||
      !Number.isFinite(dt) ||
      !Number.isSafeInteger(p.bytes) ||
      !Number.isSafeInteger(prev.bytes)
    )
      return null;
    return {
      index: i,
      t: p.t - points[0].t,
      mbps: (delta * 0.008) / dt,
      warmup: prev.t - points[0].t < warmupMs,
    };
  });
}
