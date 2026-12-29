import type { SpeedTestResult, SpeedTestProgress, SpeedUnit } from '../types/speedtest';
import type {
  Direction,
  MeasurementSummary,
  MeasurementTrace,
  DirectionEstimate,
} from '../services/measurement-v5';

type Value = number | null;
type Job = {
  provider: string;
  direction: Direction;
  purpose: 'base' | 'confirm' | 'diagnostic';
  pass: number;
  reason?: string;
  traceIndex?: number;
};
export type Live = SpeedTestProgress & {
  step?: Omit<Job, 'provider'> & { runId: string; index: number; count: number };
};
export type PassTrace = MeasurementTrace & Partial<Job> & { reason?: string; maxGapMs?: number };
type Source = {
  network: string;
  provider: string;
  weight: number;
  mbps: number;
  passes: number[];
  variation: DirectionEstimate['repeatability'];
};
type Estimate = DirectionEstimate & {
  contributors?: Source[];
  fastest?: { network: string; runs: number[] } | null;
  tied?: string[];
};
type Probe = { count: number; median: Value; jitter: Value; failed: number; attempted: number };
type Load = { ms: Value; delta: Value; references: string[] };
type Latency = {
  ping: Value;
  jitter: Value;
  download: Load;
  upload: Load;
  failures: number;
  attempts: number;
  references: ({ reference: string } & Record<Direction | 'idle', Probe>)[];
};
export type RecordView = Omit<MeasurementSummary, Direction | 'traces'> &
  Record<Direction, Estimate> & {
    jobs?: Job[];
    traces: PassTrace[];
    latency?: Latency;
  };
type Input = SpeedTestResult & { v6?: RecordView & { latency: Latency } };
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
export function readResult(result: Input | null) {
  if (!result) return null;
  const record: RecordView | undefined = result.v6 ?? result.measurement;
  if (!record) return null;
  // Pick one version for the entire run. The legacy numbers are zero-filled.
  const latency = result.v6
    ? result.v6.latency
    : { ping: result.latencyStats?.p50 ?? null, jitter: result.latencyStats?.pdv ?? null };
  const values = [record.download.sustainedMbps, record.upload.sustainedMbps, latency.ping, latency.jitter];
  return {
    record,
    values,
    status: stopLabels[record.stopReason],
    partial: record.stopReason !== 'complete' || values.includes(null),
  };
}
export function numberText(value: number) {
  if (value === 0) return '0';
  const digits = Math.min(12, Math.max(2, 1 - Math.floor(Math.log10(Math.abs(value)))));
  const rounded = +value.toFixed(digits);
  return rounded === 0 ? value.toExponential(1) : String(rounded);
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
    title: purpose + ' ' + direction,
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
