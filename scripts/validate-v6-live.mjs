// A single bounded, non-publishing, opt-in browser check. Keep this out of CI.
import { createServer } from 'vite';
import { chromium, webkit, firefox } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
if (process.env.SPEEDQX_LIVE !== '1')
  throw Error(
    'Opt in with SPEEDQX_LIVE=1 to contact Cloudflare and Clouvider. Default budget is 500 MB plus overhead.',
  );
const engine = process.env.BROWSER_ENGINE || 'chromium';
const limit = Number(process.env.SQX_MAX_BYTES ?? 500000000);
if (!Number.isSafeInteger(limit) || limit < 1 || limit > 5000000000)
  throw Error('Invalid Quick payload limit');
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome' })
    : await { chromium, webkit, firefox }[engine].launch();
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
try {
  await server.listen();
  const page = await browser.newPage();
  // Avoid routing the network through browser automation during a measurement.
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = (target, options) => {
      const url = new URL(target instanceof Request ? target.url : String(target), location.href);
      const h = url.hostname;
      if (
        url.origin === location.origin ||
        h === 'speed.cloudflare.com' ||
        h.endsWith('.speedtest.clouvider.net')
      )
        return original(target, options);
      throw Error('Not a Quick HTTP reference');
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  const result = await page.evaluate(async (maxBytes) => {
    const { V6Provider } = await import('/src/services/v6/engine.ts');
    const r = await new V6Provider({ profile: 'fast', consent: false, maxBytes }).start(() => {});
    const { jobs, download, upload, latency, elapsedMs, stopReason, budgetBytes, bytesTransferred, traces } =
      r.v6;
    return {
      method: r.methodologyVersion,
      jobs,
      download,
      upload,
      latency,
      elapsedMs,
      stopReason,
      budgetBytes,
      bytesTransferred,
      traces: traces.map(
        ({
          provider,
          pass,
          direction,
          streams,
          protocol,
          confirmedLanes,
          accounting,
          stopReason,
          maxGapMs,
          offeredBytes,
        }) => ({
          provider,
          pass,
          direction,
          streams,
          protocol,
          confirmedLanes,
          accounting,
          stopReason,
          maxGapMs,
          offeredBytes,
        }),
      ),
      warnings: r.warnings,
    };
  }, limit);
  const date = new Date().toISOString();
  const record = {
    date,
    engine,
    version: browser.version(),
    profile: 'fast',
    consent: false,
    limit,
    kind: 'Uncontrolled reachability check only',
    ...result,
  };
  await mkdir('evidence/v6/live', { recursive: true });
  await writeFile(
    'evidence/v6/live/' + date.replace(/[:.]/g, '-') + '-' + engine + '.json',
    JSON.stringify(record, null, 2) + '\n',
    { flag: 'wx' },
  );
  console.log(
    engine,
    result.stopReason,
    result.download.sustainedMbps,
    result.upload.sustainedMbps,
    result.budgetBytes,
    result.warnings,
  );
} finally {
  await server.close();
  await browser.close();
}
