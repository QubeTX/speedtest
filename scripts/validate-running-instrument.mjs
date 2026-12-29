// Test the actual built app against a paced local receiver. No public discovery or transfers.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { startReference } from './controlled-reference.mjs';

const url = process.env.SQX_URL || 'http://127.0.0.1:5175';
const out = process.env.SQX_OUT || '.bench.local/instrument';
const rows = [];
await mkdir(out, { recursive: true });
const ref = await startReference(),
  browser = await chromium.launch({ channel: 'chrome' });
const median = (xs) => {
  const values = xs.slice().sort((a, b) => a - b);
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
};
try {
  for (const cpu of [1, 4])
    for (let pair = 0; pair < Number(process.env.PAIRS || 3); pair++)
      for (const motion of pair % 2 ? [true, false] : [false, true]) {
        const run = [cpu, pair, motion].join('-');
        const page = await browser.newPage({
          viewport: cpu === 4 ? { width: 390, height: 844 } : { width: 1366, height: 850 },
          reducedMotion: motion ? 'no-preference' : 'reduce',
          colorScheme: 'dark',
        });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.routeWebSocket('**', (s) => s.close());
        await page.route('**/*', (r) =>
          r.request().url().startsWith('http://127.0.0.1:') ? r.continue() : r.abort(),
        );
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
        await page.addInitScript(
          ({ reference, run }) => {
            const original = window.fetch.bind(window);
            window.fetch = async (input, options = {}) => {
              const req = new URL(input instanceof Request ? input.url : String(input), location.href);
              if (req.origin === location.origin) return original(input, options);
              if (req.hostname !== 'speed.cloudflare.com') throw Error('Single controlled path');
              if (req.searchParams.get('bytes') === '0' || options.method === 'HEAD') {
                await new Promise((resolve) => setTimeout(resolve, 15));
                return new Response('');
              }
              const target = new URL(reference + '/test' + req.search);
              target.searchParams.set('run', run);
              target.searchParams.set('scenario', 'steady');
              return original(target, options);
            };
            Object.defineProperty(navigator, 'clipboard', {
              configurable: true,
              value: { writeText: async (s) => (window.report = s) },
            });
            const frameTimes = [],
              positions = new Set();
            let prior = 0;
            function animate(now) {
              if (document.querySelector('.deck.download,.deck.upload')) {
                if (prior) frameTimes.push(now - prior);
                prior = now;
                positions.add(document.querySelector('[data-rotor]').getAttribute('transform'));
              } else prior = 0;
              requestAnimationFrame(animate);
            }
            window.stats = () => ({
              frames: frameTimes.length,
              maxFrameMs: Math.max(...frameTimes),
              over50ms: frameTimes.filter((x) => x > 50).length,
              positions: positions.size,
            });
            requestAnimationFrame(animate);
          },
          { reference: ref.url, run },
        );
        await page.goto(url);
        const button = (name) => page.getByRole('button', { name, exact: true });
        await button('start speed test').click();
        await page.waitForSelector('.deck.upload', { timeout: 32000 });
        await page.waitForSelector('.tracking:has-text("Step 3"),.finished', { timeout: 25000 });
        const stop = Date.now();
        if (await button('stop speed test').isVisible()) await button('stop speed test').click();
        await button('Advanced').waitFor();
        const stopMs = Date.now() - stop,
          stats = await page.evaluate(() => window.stats());
        await button('Advanced').click();
        await button('Copy report').click();
        const { record } = await page.evaluate(() =>
          JSON.parse(window.report.slice(window.report.indexOf('{'))),
        );
        assert.deepEqual(errors, []);
        assert.equal(record.consent, false);
        assert.equal(stats.positions > 1, motion);
        for (const direction of ['download', 'upload']) {
          const trace = record.traces.find((t) => t.direction === direction && t.purpose === 'base');
          const history = ref.snapshot(run + '-' + direction);
          const observed = history.filter((p) => p.t >= history[0].t + 2200 && p.t < history[0].t + 9700);
          const delivered = (observed.reduce((sum, p) => sum + p.bytes, 0) * 0.008) / 7500;
          const rate = record[direction].sustainedMbps;
          assert.ok(rate !== null && delivered > 0);
          rows.push({
            cpu,
            pair,
            motion,
            direction,
            delivered,
            rate,
            ping: record.latency.ping,
            jitter: record.latency.jitter,
            maxGapMs: trace.maxGapMs,
            stopMs,
            ...stats,
          });
        }
        console.log(
          run,
          rows.slice(-2).map((r) => [r.direction, r.delivered.toFixed(3), r.rate.toFixed(3)]),
          stats,
          stopMs,
        );
        await writeFile(out + '/pairs.json', JSON.stringify(rows, null, 2));
        await page.close();
      }
  const results = [];
  for (const cpu of [1, 4])
    for (const direction of ['download', 'upload']) {
      const entries = rows.filter((r) => r.direction === direction && r.cpu === cpu);
      const deltas = entries
        .filter((r) => r.motion)
        .map((on) => {
          const off = entries.find((r) => r.pair === on.pair && !r.motion);
          return {
            delivery: 100 * (on.delivered / off.delivered - 1),
            reported: 100 * (on.rate / off.rate - 1),
          };
        });
      results.push({
        cpu,
        direction,
        medianDelivery: median(deltas.map((r) => r.delivery)),
        medianReported: median(deltas.map((r) => r.reported)),
        deltas,
      });
    }
  console.log(JSON.stringify(results));
  await writeFile(out + '/summary.json', JSON.stringify(results, null, 2));
  assert.ok(results.every((r) => Math.abs(r.medianDelivery) < 2));
} finally {
  await browser.close();
  await ref.close();
}
