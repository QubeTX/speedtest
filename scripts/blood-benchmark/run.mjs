import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { transformSync } from 'esbuild';
import { chromium, firefox, webkit } from '@playwright/test';
import assert from 'node:assert/strict';
const output = process.env.SQX_OUTPUT;
if (!output) throw Error('Use npm run benchmark:blood');
const variants = JSON.parse(process.env.SQX_BINARIES);
const assets = Object.fromEntries(
  Object.entries(variants).map(([v, path]) => ['/' + v + '.wasm', readFileSync(path)]),
);
const files = {
  '/': '<!doctype html><title>Isolated scoring benchmark</title>',
  '/kernel.js': transformSync(readFileSync('scripts/blood-benchmark/kernel.ts', 'utf8'), {
    loader: 'ts',
    minify: true,
    format: 'esm',
  }).code,
  '/worker.js': readFileSync('scripts/blood-benchmark/worker.mjs'),
  ...assets,
};
const server = createServer((req, res) => {
  if (!Object.hasOwn(files, req.url)) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'Content-Type',
    req.url === '/' ? 'text/html' : req.url.endsWith('.js') ? 'text/javascript' : 'application/wasm',
  );
  res.end(files[req.url]);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + server.address().port;
const data = ['chromium', 'firefox', 'webkit'].flatMap((s) =>
  JSON.parse(gunzipSync(readFileSync('evidence/v5/transport-' + s + '-release-candidate.json.gz')))
    .outcomes.filter((o) => o.surface === 'browser')
    .map((o) => o.trace.points),
);
assert.ok(
  data.length && data.every((p) => p.length > 1),
  'Archived inputs must contain at least two points per trace',
);
const modes = ['main', 'worker', ...Object.keys(variants)];
const all = {
  traces: data.length,
  rows: [],
  modules: Object.entries(assets).map(([name, bytes]) => ({
    name,
    size: bytes.length,
    gzip: gzipSync(bytes).length,
  })),
};

try {
  for (const [browserName, engine] of Object.entries({ chromium, firefox, webkit })) {
    const browser = await engine.launch();
    try {
      for (const [kind, rows, n, draws, count] of [
        ['quick', 2, 20, 0, 10000],
        ['deep', 6, 40, 0, 1500],
        ['resampling', 6, 40, 512, 3],
      ]) {
        const timings = [];
        for (let trial = 0; trial < 10; trial++) {
          const page = await browser.newPage();
          const timeout = setTimeout(() => void page.close().catch(() => {}), 30000);
          try {
            await page.goto(url);
            const result = await page.evaluate(
              async ({ data, rows, n, draws, count, trial, modes }) => {
                const a = new Float64Array(3 * rows * n),
                  stride = rows * n;
                for (let r = 0; r < rows; r++) {
                  const p = data[(trial * rows + r) % data.length],
                    base = r * n;
                  for (let i = 0; i < n; i++) {
                    const j = i % (p.length - 1);
                    a[base + i] = p[j + 1].bytes - p[j].bytes;
                    a[stride + base + i] = p[j + 1].t - p[j].t;
                    a[stride * 2 + base + i] = 12 + ((i * 31 + trial) % 41) * 0.25 + r * 6;
                  }
                }
                // Independently recompute the three ordinary outputs, using sorted copies.
                const expected = [0, 0, 0];
                for (let i = 0; i < rows; i++) {
                  const col = (j) => a.slice(j * stride + i * n, j * stride + (i + 1) * n);
                  const sum = (j) => col(j).reduce((x, y) => x + y, 0);
                  const sorted = col(2).sort();
                  const q = (p) => {
                    const x = p * (n - 1);
                    return sorted[Math.floor(x)] * (1 - (x % 1)) + sorted[Math.ceil(x)] * (x % 1);
                  };
                  expected[0] += (sum(0) * 8) / (sum(1) * 1000 * rows);
                  expected[1] += q(0.5) / rows;
                  expected[2] += (q(0.95) - q(0.5)) / rows;
                }
                const order = modes.slice();
                order.push(...order.splice(0, trial % order.length));
                const workers = {},
                  input = new Float64Array(a.length),
                  output = new Float64Array(4),
                  trials = [];
                let compute;
                try {
                  for (let rep = 0; rep < 4; rep++) {
                    for (const mode of order) {
                      const start = performance.now();
                      let value;
                      if (mode === 'main') {
                        compute ??= (await import('/kernel.js')).compute;
                        input.set(a);
                        compute(input, rows, n, draws, output);
                        value = { result: Array.from(output) };
                      } else {
                        const worker = (workers[mode] ??= new Worker('/worker.js', { type: 'module' }));
                        value = await new Promise((resolve, reject) => {
                          worker.onmessage = (e) => resolve(e.data);
                          worker.onerror = (e) => reject(new Error(e.message));
                          worker.postMessage({ mode, packed: a, rows, n, draws, count: 1 });
                        });
                      }
                      trials.push({ trial, mode, cold: !rep, ms: performance.now() - start, ...value });
                    }
                    order.reverse();
                  }
                  // Repeat a batch to resolve compute costs below browser clock precision.
                  for (const mode of order) {
                    let inside;
                    if (mode === 'main') {
                      const s = performance.now();
                      for (let i = 0; i < count; i++) {
                        input.set(a);
                        compute(input, rows, n, draws, output);
                      }
                      inside = (performance.now() - s) / count;
                    } else {
                      const w = workers[mode];
                      inside = await new Promise((resolve) => {
                        w.onmessage = (e) => resolve(e.data.inside);
                        w.postMessage({ mode, packed: a, rows, n, draws, count });
                      });
                    }
                    trials.find((t) => t.mode === mode).batchMs = inside;
                  }
                  return { trials, expected };
                } finally {
                  for (const w of Object.values(workers)) w.terminate();
                }
              },
              { data, rows, n, draws, count, trial, modes },
            );
            const ref = [...result.expected, result.trials.find((t) => t.mode === 'main').result[3]];
            for (const row of result.trials) {
              assert.equal(row.result.length, 4);
              assert.ok(row.ms >= 0 && (!row.cold || row.batchMs >= 0));
              row.result.forEach((value, i) =>
                assert.ok(
                  Number.isFinite(value) && Math.abs(value - ref[i]) <= 1e-9 * Math.max(1, Math.abs(ref[i])),
                  JSON.stringify({ row, ref }),
                ),
              );
            }
            timings.push(...result.trials);
          } finally {
            clearTimeout(timeout);
            await page.close();
          }
        }
        for (const mode of modes) {
          const group = timings.filter((t) => t.mode === mode);
          const stats = (v) => {
            v.sort((a, b) => a - b);
            return {
              median: (v[v.length / 2 - 1] + v[v.length / 2]) / 2,
              p95: v[Math.ceil(0.95 * v.length) - 1],
            };
          };
          const row = {
            browserName,
            version: browser.version(),
            kind,
            mode,
            draws,
            rows,
            n,
            cold: stats(group.filter((t) => t.cold).map((t) => t.ms)),
            warm: stats(group.filter((t) => !t.cold).map((t) => t.ms)),
            kernel: stats(group.filter((t) => t.cold).map((t) => t.batchMs)),
            wasmMemory: group[0].memory,
          };
          console.log(browserName, kind, mode, row.cold.median, row.warm.median, row.kernel.median);
          all.rows.push({ ...row, timings: group });
        }
        writeFileSync(output + '/raw.json.gz', gzipSync(JSON.stringify(all)));
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.closeAllConnections();
  server.close();
}
