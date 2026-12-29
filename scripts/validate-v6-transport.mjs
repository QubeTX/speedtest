// Local paired transfers. The pacer records payload before a socket write for
// downloads, so only upload records are independent receiver observations.
import { chromium, firefox, webkit } from '@playwright/test';
import { createServer } from 'vite';
import { writeFile, mkdir } from 'node:fs/promises';
import { startReference, scenarios } from './controlled-reference.mjs';
import { gzipSync } from 'node:zlib';
scenarios.long = { rate: () => 20, latency: 300 };
const ref = await startReference();
const host = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await host.listen();
const out = process.env.SQX_OUT || '.bench.local/transport';
await mkdir(out, { recursive: true });
const versions = { chromium, firefox, webkit };
const cases = (
  process.env.CASES ||
  'latency:upload,long:upload,steady:upload,asymmetric:upload,steady:download,bursty:download,stalls:upload'
).split(',');
try {
  for (const name of (process.env.BROWSERS || 'chromium,firefox,webkit').split(',')) {
    const browser = await versions[name].launch();
    const rows = [];
    try {
      const page = await browser.newPage();
      await page.route('**/*', (route) =>
        route.request().url().startsWith('http://127.0.0.1:') ? route.continue() : route.abort(),
      );
      await page.goto(host.resolvedUrls.local[0].replace('localhost', '127.0.0.1'));
      for (let r = 0; r < Number(process.env.REPEATS || 1); r++)
        for (const item of cases) {
          const [scenario, direction] = item.split(':');
          const sweep = process.env.LANES?.split(',').map(Number);
          const order = sweep || [5, 6];
          const pair = (r + cases.indexOf(item)) % 2 ? [...order].reverse() : order;
          for (const candidate of pair) {
            const v = sweep ? 6 : candidate,
              lanes = sweep ? candidate : v === 5 ? 2 : undefined;
            const key = [name, r, item, v, lanes].join('-');
            const endpoint = ref.url + '/test?scenario=' + scenario + '&run=' + key;
            const result = await page.evaluate(
              async ({ endpoint, direction, v, probe, lanes }) => {
                const { RunBudget, httpTransfer } = await import('/src/services/acquisition-v5.ts');
                const { estimateTrace } = await import('/src/services/measurement-v5.ts');
                const { Allowance, collect, makePayload } = await import('/src/services/v6/collect.ts');
                const { measure } = await import('/src/services/v6/score.ts');
                const b = new RunBudget(200_000_000, 30000),
                  data = makePayload(8000000);
                try {
                  let delay = 0;
                  if (probe) {
                    const warm = new URL(endpoint);
                    warm.searchParams.set('run', 'probe');
                    warm.searchParams.set('bytes', '0');
                    const now = performance.now();
                    await (await fetch(warm)).arrayBuffer();
                    delay = performance.now() - now;
                  }
                  const start = performance.timeOrigin + performance.now();
                  const trace =
                    v === 5
                      ? (await httpTransfer('cloudflare', endpoint, direction, 10000, b, () => {})).trace
                      : await collect(
                          { provider: 'cloudflare', direction, durationMs: 10000, pass: 1, purpose: 'base' },
                          { download: endpoint, upload: endpoint, machine: 'loopback' },
                          new Allowance(b, b.limit),
                          () => {},
                          delay,
                          data,
                          lanes,
                        );
                  const end = performance.timeOrigin + performance.now();
                  return {
                    trace,
                    start,
                    end,
                    delay,
                    mbps: v === 5 ? estimateTrace(trace).sustainedMbps : measure(trace).mbps,
                  };
                } finally {
                  b.dispose();
                }
              },
              { endpoint, direction, v, probe: process.env.PROBE !== '0', lanes },
            );
            const t = result.trace.points,
              from = t.find((p) => p.t >= result.trace.warmupMs)?.t,
              to = t[t.length - 1].t;
            const history = ref.snapshot(key + '-' + direction);
            const reference =
              from === undefined || from >= to
                ? null
                : (history
                    .filter((p) => p.t > result.start + from && p.t <= result.start + to)
                    .reduce((a, b) => a + b.bytes, 0) *
                    0.008) /
                  (to - from);
            const error =
              result.mbps !== null && reference > 0 ? (100 * (result.mbps - reference)) / reference : null;
            const usedLanes = result.trace.streams;
            console.log(
              name,
              r,
              item,
              v,
              usedLanes,
              result.mbps?.toFixed(3),
              reference?.toFixed(3),
              error?.toFixed(2),
            );
            rows.push({
              name,
              version: browser.version(),
              r,
              scenario,
              direction,
              v,
              lanes: usedLanes,
              ...result,
              reference,
              error,
              history,
            });
            await writeFile(
              out + '/transport-' + name + '.json.gz',
              gzipSync(JSON.stringify(rows), { level: 6 }),
            );
          }
        }
    } finally {
      await browser.close();
    }
  }
} finally {
  await host.close();
  await ref.close();
}
