// Pair identical local HTTP transfers with load probes disabled and enabled.
// One probe shares the receiver origin, the second has its own server.
// Use an ABBA order to counterbalance a linear change in host load.
import assert from 'node:assert/strict';
import { startReference, scenarios } from './controlled-reference.mjs';
import { createServer } from 'vite';
import { chromium, firefox, webkit } from '@playwright/test';
const host = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await host.listen();
scenarios.slow = { rate: () => 3, latency: 117 };
scenarios.fast = { rate: () => 120, latency: 117 };
const ref = await startReference(),
  secondary = await startReference();
try {
  await Promise.all(
    Object.entries({ chromium, firefox, webkit }).map(async ([name, engine]) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage();
        await page.route('**/*', (route) =>
          route.request().url().startsWith('http://127.0.0.1:') ? route.continue() : route.abort(),
        );
        await page.goto(host.resolvedUrls.local[0].replace('localhost', '127.0.0.1'));
        for (const scenario of ['slow', 'fast'])
          for (const direction of ['download', 'upload'])
            for (const on of [false, true, true, false]) {
              const key = [name, scenario, direction, on, Date.now()].join('-');
              const data = await page.evaluate(
                async ({ scenario, direction, on, url, second, key }) => {
                  const { RunBudget } = await import('/src/services/acquisition-v5.ts');
                  const { collect, Allowance } = await import('/src/services/v6/collect.ts');
                  const { measure } = await import('/src/services/v6/score.ts');
                  const { Reference, loadProbes } = await import('/src/services/v6/probes.ts');
                  const b = new RunBudget(500e6, 20000);
                  const endpoint = url + '/test?scenario=' + scenario + '&run=' + key;
                  const refs = [url, second].map(
                    (u) => new Reference(u + '/test?scenario=' + scenario + '&bytes=0&run=' + key),
                  );
                  for (const r of refs) r.record.samples.idle = Array(20).fill(117);
                  const stop = new AbortController();
                  const probes = on ? loadProbes(refs, direction, stop.signal) : null;
                  try {
                    const trace = await collect(
                      { durationMs: 10000, provider: 'cloudflare', purpose: 'base', pass: 1, direction },
                      { download: endpoint, upload: endpoint, machine: 'loopback' },
                      new Allowance(b, b.limit),
                      () => {},
                      117,
                    );
                    return {
                      mbps: measure(trace).mbps,
                      counts: refs.map((r) => r.record.samples[direction].length),
                      reason: trace.stopReason,
                    };
                  } finally {
                    stop.abort();
                    await probes;
                    b.dispose();
                  }
                },
                { scenario, direction, on, url: ref.url, second: secondary.url, key },
              );
              assert.equal(data.reason, 'complete');
              assert.ok(Number.isFinite(data.mbps));
              assert.ok(data.counts.every((n) => (on ? n > 0 : n === 0)));
              console.log(JSON.stringify({ name, scenario, direction, on, ...data }));
            }
      } finally {
        await browser.close();
      }
    }),
  );
} finally {
  await host.close();
  await ref.close();
  await secondary.close();
}
