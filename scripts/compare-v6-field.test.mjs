import test from 'node:test';
import assert from 'node:assert/strict';
import { schedule, evaluate } from './compare-v6-field.mjs';
test('rotates peers, profiles and pair order without network access', () => {
  const rows = schedule();
  assert.equal(rows.length, 14);
  assert.equal(new Set(rows.flatMap((r) => r.tests.map((t) => t.site))).size, 6);
  assert.equal(rows.filter((r) => r.profile === 'deep').length, 7);
  assert.ok(rows.some((r) => r.tests[0].site !== 'SpeedQX'));
  assert.deepEqual(rows, schedule());
});
test('reports omissions and excludes drift from both sides of a matched pair', () => {
  const rows = schedule().slice(0, 2);
  for (const row of rows) {
    row.device = 'phone-A';
    row.link = 'wifi-A';
    row.before = { download: 100, upload: 100, ping: 20, jitter: 0 };
    row.after = { download: 100, upload: 50, ping: 20, jitter: 0 };
    for (const t of row.tests)
      Object.assign(t, {
        download: t.site === 'SpeedQX' ? 102 : 95,
        ping: 19,
        jitter: t.site === 'SpeedQX' ? 0 : null,
        upload: 78,
      });
  }
  const result = evaluate(rows);
  assert.equal(result.issues.length, 2);
  for (const g of result.groups) {
    if (g.metric === 'download') {
      assert.equal(g.speedqx.medianAbsoluteError, 2);
      assert.equal(g.peer.medianSignedBias, -5);
    } else if (g.metric === 'upload') {
      assert.equal(g.matched.length, 0);
    } else if (g.metric === 'jitter') {
      assert.equal(g.missingPeer, 1);
      assert.equal(g.speedqx.medianAbsoluteError, null);
    } else assert.equal(g.speedqx.medianAbsoluteError, 1);
  }
});
