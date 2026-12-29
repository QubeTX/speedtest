// Offline organizer for human-run comparisons on independently calibrated links.
// No calls to competitors, no IPs or provider credentials in the input schema.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const sites = ['Ookla', 'Cloudflare', 'FAST', 'Xfinity', 'TestMy'];
const metrics = ['download', 'upload', 'ping', 'jitter'];
const blank = () => Object.fromEntries(metrics.map((k) => [k, null]));
export function schedule(seed = 4127) {
  let state = seed;
  const next = (n) => {
    state = (state * 48271) % 2147483647;
    return state % n;
  };
  const sessions = [];
  const offsets = { quick: next(5), deep: next(5) };
  const rotation = sites.slice();
  for (let k = rotation.length - 1; k > 0; k--) {
    const j = next(k + 1);
    [rotation[j], rotation[k]] = [rotation[k], rotation[j]];
  }
  for (let day = 1; day <= 7; day++)
    for (const slot of ['am', 'pm']) {
      const profile = (day % 2 === 1) === (slot === 'am') ? 'quick' : 'deep';
      const chosen = [rotation[offsets[profile]++ % 5], rotation[offsets[profile]++ % 5]];
      if (next(2)) chosen.reverse();
      const order = next(2) ? ['SpeedQX', ...chosen] : [...chosen, 'SpeedQX'];
      sessions.push({
        day,
        slot,
        profile,
        device: '',
        link: '',
        holdout: false,
        before: blank(),
        after: blank(),
        tests: [...order, ...order.slice().reverse()].map((site) => ({ site, ...blank() })),
      });
    }
  return sessions;
}
const percentile = (x, p) => {
  if (!x.length) return null;
  const s = [...x].sort((a, b) => a - b),
    i = p * (s.length - 1);
  return s[Math.floor(i)] + (i % 1) * (s[Math.ceil(i)] - s[Math.floor(i)]);
};
const diff = (a, b) => (a + b === 0 ? 0 : (200 * Math.abs(a - b)) / (a + b));
const number = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
export function evaluate(sessions) {
  const groups = new Map(),
    issues = [];
  for (const [index, row] of sessions.entries()) {
    assert.ok(
      row.device && row.link && ['quick', 'deep'].includes(row.profile) && typeof row.holdout === 'boolean',
      'Complete profile, anonymous device/link IDs and holdout assignment',
    );
    const keys = new Set(row.tests.map((t) => t.site));
    assert.ok(
      keys.has('SpeedQX') && keys.size >= 2 && [...keys].every((key) => ['SpeedQX', ...sites].includes(key)),
    );
    const tests = ['SpeedQX', ...[...keys].filter((site) => site !== 'SpeedQX')].map((site) =>
      row.tests.filter((r) => r.site === site),
    );
    assert.ok(
      tests.every((t) => t.length === 2),
      'Retain a null value for every missed comparison',
    );
    for (const metric of metrics) {
      const a = row.before[metric],
        b = row.after[metric],
        speed = metric === 'download' || metric === 'upload';
      const valid = number(a) && number(b) && (!speed || (a > 0 && b > 0));
      const stable = valid && (speed ? diff(a, b) <= 5 : Math.abs(a - b) <= Math.max(2, (0.1 * (a + b)) / 2));
      if (!stable)
        issues.push({ index, metric, reason: valid ? 'reference drift' : 'no comparable reference' });
      const ref = (a + b) / 2;
      for (const test of tests.slice(1)) {
        const site = test[0].site;
        const id = {
          site,
          metric,
          device: row.device,
          link: row.link,
          profile: row.profile,
          holdout: row.holdout,
        };
        const key = JSON.stringify(id);
        const g = groups.get(key) ?? {
          ...id,
          units: speed ? 'percent' : 'ms',
          scheduled: 0,
          missingSpeedQX: 0,
          missingPeer: 0,
          matched: [],
        };
        groups.set(key, g);
        g.scheduled++;
        const pair = [tests[0], test].map((t, i) => {
          assert.equal(i === 0, t[0].site === 'SpeedQX', 'SpeedQX must be first in normalized pairs');
          const v = t.map((r) => r[metric]);
          assert.ok(
            v.every((x) => x === null || number(x)),
            'Use a nonnegative reading or null',
          );
          if (v.includes(null)) {
            if (i === 0) g.missingSpeedQX++;
            else g.missingPeer++;
            return null;
          }
          if (!stable) return null;
          const errors = v.map((x) => (x - ref) * (speed ? 100 / ref : 1));
          return {
            bias: (errors[0] + errors[1]) / 2,
            absolute: (Math.abs(errors[0]) + Math.abs(errors[1])) / 2,
            variation: speed ? diff(...v) : Math.abs(v[0] - v[1]),
          };
        });
        if (pair.every(Boolean))
          g.matched.push({ index, day: row.day, slot: row.slot, speedqx: pair[0], peer: pair[1] });
      }
    }
  }
  return {
    issues,
    groups: [...groups.values()].map((g) => {
      const summary = (k) => {
        const vals = (name) => g.matched.map((r) => r[k][name]);
        return {
          medianSignedBias: percentile(vals('bias'), 0.5),
          medianAbsoluteError: percentile(vals('absolute'), 0.5),
          p90AbsoluteError: percentile(vals('absolute'), 0.9),
          medianRepeatDifference: percentile(vals('variation'), 0.5),
        };
      };
      return { ...g, speedqx: summary('speedqx'), peer: summary('peer') };
    }),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2];
  console.log(JSON.stringify(path ? evaluate(JSON.parse(readFileSync(path, 'utf8'))) : schedule(), null, 2));
}
