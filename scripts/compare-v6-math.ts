// Offline analysis only. Compare merges with the *same* eligibility and inputs.
// The target is average achieved throughput across distinct eligible networks.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { mergeProviders } from '../src/services/statistics';
import { median, estimateTrace } from '../src/services/measurement-v5';
import { scoreDirection, measure, average, type Trace, type Source } from '../src/services/v6/score';
const read = (file: string) => JSON.parse(gunzipSync(readFileSync(file)));
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const seed = 4127;
let state = seed;
const random = (n: number) => {
  state = (state * 48271) % 2147483647;
  return state % n;
};
const blockCount = 512;
function variance(traces: Trace[]) {
  const passes = traces.map((t) =>
    t.points.slice(1).flatMap((p, i) => {
      const last = t.points[i];
      return last.t >= t.warmupMs && last.valid !== false && p.valid !== false
        ? [[p.bytes - last.bytes, p.t - last.t]]
        : [];
    }),
  );
  if (passes.some((p) => p.length < 8)) return NaN;
  const draws: number[] = [];
  for (let draw = 0; draw < blockCount; draw++) {
    let bytes = 0,
      time = 0;
    for (let k = 0; k < passes.length; k++) {
      const pass = passes[random(passes.length)];
      for (let i = 0; i < pass.length; ) {
        const start = random(pass.length);
        for (let j = 0; j < 4 && i < pass.length; j++, i++) {
          const [n, dt] = pass[(start + j) % pass.length];
          bytes += n;
          time += dt;
        }
      }
    }
    draws.push((bytes * 0.008) / time);
  }
  const mean = average(draws)!;
  return sum(draws.map((v) => (v - mean) ** 2)) / (draws.length - 1);
}
function cap(values: number[]) {
  if (values.length === 1) return [1];
  const total = sum(values);
  const weights = values.map((v) => v / total);
  const largest = Math.max(...weights);
  if (largest <= 0.7) return weights;
  const i = weights.indexOf(largest);
  const rest = sum(values.filter((_, j) => j !== i));
  return weights.map((_, j) => (j === i ? 0.7 : rest ? (0.3 * values[j]) / rest : 0.3 / (values.length - 1)));
}
assert.deepEqual(cap([90, 10]), [0.7, 0.3]);
assert.deepEqual(cap([10, 90]), [0.3, 0.7]);
const cases: any[] = [];
function compare(name: string, group: Trace[][], reference: number[]) {
  const traces = group.flat(),
    actual = scoreDirection(traces, traces[0].direction);
  const rates = group.map((ts) => scoreDirection(ts, ts[0].direction).sustainedMbps!);
  assert.ok(rates.every((x) => Number.isFinite(x)));
  const target = average(reference)!;
  const inputs = group.map((ts, i) => ({
    name: ts[0].provider,
    y: rates[i],
    v: variance(ts),
    samples: sum(ts.map((t) => measure(t).intervals)),
  }));
  const earlier = mergeProviders(inputs);
  assert.equal(earlier.k, rates.length);
  const equal = 1 / rates.length;
  const raw = inputs.map((o) => 1 / (o.v + earlier.tau2));
  const weights =
    inputs.length < 3 ||
    inputs.some((o) => !Number.isFinite(o.v) || o.v <= 0) ||
    raw.some((w) => !Number.isFinite(w) || w <= 0)
      ? rates.map(() => equal)
      : cap(raw.map((x) => (0.5 * x) / sum(raw) + 0.5 * equal));
  assert.ok(Math.abs(sum(weights) - 1) < 1e-10 && weights.every((w) => w > 0 && w <= 0.7));
  const methods = {
    equal: actual.sustainedMbps!,
    median: median(rates),
    legacyConsensus: earlier.consensus,
    legacyCapacity: earlier.capacity,
    regularized: sum(weights.map((w, i) => w * rates[i])),
  };
  cases.push({
    name,
    target,
    reference,
    rates,
    methods,
    weights,
    absPct: Object.fromEntries(
      Object.entries(methods).map(([k, x]) => [k, (100 * Math.abs(x - target)) / target]),
    ),
  });
}
const archives = ['chromium', 'firefox', 'webkit'];
let compared = 0;
for (const browser of archives) {
  const old = read('evidence/v5/transport-' + browser + '-release-candidate.json.gz').outcomes;
  for (const { trace: t, surface } of old) {
    if (surface !== 'browser') continue;
    const v5 = estimateTrace(t);
    // These old records lack per-lane evidence. Assume qualification only for a numerical replay.
    const result = measure({ ...t, confirmedLanes: t.streams });
    assert.equal(result.mbps, v5.sustainedMbps);
    compared++;
  }
  const all = read('evidence/v6/transport-' + browser + '.json.gz');
  const providers: Source[] = ['cloudflare', 'librespeed', 'msak'];
  for (const [label, names] of Object.entries({
    stable: ['steady', 'asymmetric', 'latency'],
    variable: ['long', 'stalls', 'steady'],
  })) {
    const inputs = names.map((n) =>
      all.find((r: any) => r.scenario === n && r.v === 6 && r.direction === 'upload'),
    );
    // The same loopback server emulates distinct paths. These are not live providers.
    compare(
      browser + '-' + label,
      inputs.map((r, i) => [{ ...r.trace, provider: providers[i], route: 'loopback-' + i }]),
      inputs.map((r) => r.reference),
    );
  }
}
function make(rate: number, i: number, pass: number) {
  const t: Trace = {
    provider: (['cloudflare', 'msak', 'librespeed'] as const)[i],
    route: 'simulated-' + i,
    pass,
    purpose: 'base',
    direction: 'download',
    endpoint: 'https://example.test',
    transport: 'https',
    streams: 2,
    accounting: 'received',
    warmupMs: 2000,
    stopReason: 'complete',
    points: [{ t: 0, bytes: 0 }],
    confirmedLanes: 2,
    offeredBytes: 0,
    maxGapMs: 500,
  };
  // Each 4-second cycle combines a busy and a slow half. No clipping of zero blocks.
  for (let j = 0; j < 20; j++) {
    const p = t.points[j];
    const factor = (j + pass * 4) % 8 < 4 ? 0.5 * i : 2 - 0.5 * i;
    t.points.push({ t: p.t + 500, bytes: p.bytes + rate * 62500 * factor });
  }
  return t;
}
for (const [label, rates] of Object.entries({
  mixed: [100, 100, 40],
  slowdown: [80, 80, 32],
  recovery: [100, 100, 40],
})) {
  compare(
    label,
    rates.map((rate, i) => [make(rate, i, 1), make(rate, i, 2)]),
    rates,
  );
}
assert.deepEqual(
  cases.slice(-3).map((r) => r.methods.equal),
  [80, 64, 80],
);
const replay = cases.slice(0, -3);
const medianAbsolutePct = Object.fromEntries(
  Object.keys(replay[0].methods).map((k) => [k, median(replay.map((r) => r.absPct[k]))]),
);
const report = {
  seed,
  blockCount,
  compared,
  medianAbsolutePct,
  cases,
  limitations:
    'Same qualified rates for all merges. Six illustrative upload groups from one pacer. v5 raw traces assume lane qualification. Synthetic slowdown cases check arithmetic. No independent device holdout.',
};
writeFileSync('evidence/v6/math.json', JSON.stringify(report, null, 2) + '\n');
console.log({ compared, medianAbsolutePct });
