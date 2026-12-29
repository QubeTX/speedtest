import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const dir = resolve(process.argv[2] || 'evidence/v6/staggered');
const files = readdirSync(dir).filter((f) => /^transport-.*\.json\.gz$/.test(f));
assert.ok(files.length, 'Expected transport observations');
const quantile = (values, q) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b),
    i = q * (values.length - 1);
  return +(sorted[Math.floor(i)] + (i % 1) * (sorted[Math.ceil(i)] - sorted[Math.floor(i)])).toFixed(4);
};
const groups = new Map();
for (const f of files) {
  const rows = JSON.parse(gunzipSync(readFileSync(resolve(dir, f))));
  for (const row of rows) {
    const { trace, scenario, direction, v, mbps, history, start } = row;
    const id = [scenario, direction, 'v' + v, trace.streams + ' lanes'].join(' ');
    const group = groups.get(id) || { speeds: [], ref: [], errors: [], signed: [], offered: [], missing: 0 };
    groups.set(id, group);
    const a = trace.points.find((p) => p.t >= trace.warmupMs)?.t,
      b = trace.points.at(-1).t;
    if (
      !Number.isFinite(mbps) ||
      !Number.isFinite(a) ||
      a >= b ||
      trace.points.some((p) => p.valid === false)
    ) {
      group.missing++;
      continue;
    }
    const n = history.filter((p) => p.t > start + a && p.t <= start + b).reduce((s, p) => s + p.bytes, 0);
    const reference = (n * 0.008) / (b - a);
    assert.ok(Math.abs(row.reference - reference) < 1e-7);
    group.speeds.push(mbps);
    group.ref.push(reference);
    if (trace.offeredBytes) group.offered.push(trace.offeredBytes);
    if (reference > 0) {
      const err = (100 * (mbps - reference)) / reference;
      group.errors.push(Math.abs(err));
      group.signed.push(err);
    }
  }
}
const results = [...groups].map(([id, g]) => ({
  id,
  n: g.speeds.length,
  missing: g.missing,
  medianMbps: quantile(g.speeds, 0.5),
  medianReferenceMbps: quantile(g.ref, 0.5),
  medianBiasPct: quantile(g.signed, 0.5),
  medianAbsoluteErrorPct: quantile(g.errors, 0.5),
  p90AbsoluteErrorPct: quantile(g.errors, 0.9),
  medianOfferedBytes: quantile(g.offered, 0.5),
}));
console.log(
  JSON.stringify(
    {
      note: 'Paced loopback, independent receiver only for uploads. Download reference uses server writes. Grouped by condition, pooled across browsers.',
      results,
    },
    null,
    2,
  ),
);
