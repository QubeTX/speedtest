import { preview } from 'vite';
import { chromium, firefox, webkit } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { startReference } from './controlled-reference.mjs';
import assert from 'node:assert/strict';

const out = process.env.SQX_OUT || '.bench.local/ui';
await mkdir(out, { recursive: true });
const host = await preview({ preview: { host: '127.0.0.1', port: 4278 } });
const base = host.resolvedUrls.local[0].replace('localhost', '127.0.0.1');
const browsers = { chromium, firefox, webkit };
const runs = [];
async function exercise(name, profile) {
  const ref = await startReference(),
    browser = await browsers[name].launch();
  const issues = [];
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
    page.on('pageerror', (e) => issues.push(e.message));
    await page.route('**/*', (r) =>
      r.request().url().startsWith('http://127.0.0.1:') ? r.continue() : r.abort(),
    );
    await page.routeWebSocket('**', (s) => s.close());
    await page.addInitScript(
      ({ reference }) => {
        const original = window.fetch.bind(window);
        window.fetch = async (input, options = {}) => {
          const url = new URL(input instanceof Request ? input.url : String(input), location.href);
          if (url.hostname.includes('measurementlab.net'))
            throw Error('Unexpected discovery without consent');
          const libre = url.hostname.endsWith('clouvider.net');
          if (url.hostname === 'speed.cloudflare.com' || libre) {
            if (options.method === 'HEAD') return new Response('');
            if (
              (libre && url.pathname.endsWith('empty.php') && options.method !== 'POST') ||
              url.searchParams.get('bytes') === '0'
            ) {
              await new Promise((r) => setTimeout(r, libre ? 35 : 12));
              return new Response('');
            }
            const target = new URL(reference + '/test' + url.search);
            if (libre)
              target.searchParams.set('bytes', String(Number(url.searchParams.get('ckSize')) * 1048576));
            target.searchParams.set('run', libre ? 'secondary' : 'primary');
            target.searchParams.set('scenario', libre ? 'asymmetric' : 'steady');
            return original(target, options);
          }
          if (url.origin === location.origin) return original(input, options);
          throw Error('External requests are disabled');
        };
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (text) => {
              window.testReport = text;
            },
          },
        });
      },
      { reference: ref.url },
    );
    await page.goto(base);
    const tap = (label) => page.getByRole('button', { name: label, exact: true }).click();
    const rotate = async (state) => {
      for (const [width, height] of [
        [812, 375],
        [568, 320],
        [390, 844],
        [844, 390],
        [1920, 1080],
        [1080, 1920],
        [375, 812],
      ]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        const check = await page.evaluate(() => {
          const dialog = document.querySelector('dialog[open]');
          const key = document.querySelector(dialog ? '.dialog-bar button' : '.transport-key');
          const rect = key.getBoundingClientRect();
          const visible =
            rect.top >= 0 && rect.bottom <= innerHeight + 1 && rect.left >= 0 && rect.right <= innerWidth + 1;
          const fits =
            document.documentElement.scrollWidth <= innerWidth + 1 &&
            (!dialog || dialog.scrollWidth <= dialog.clientWidth + 1);
          const readings = document.querySelector('.readings').getBoundingClientRect();
          return { visible, fits, meters: readings.bottom <= innerHeight + 1 };
        });
        if (process.env.SQX_SCREENSHOTS)
          await page.screenshot({
            path: out + '/' + name + '-' + profile + '-' + state + '-' + width + '.png',
          });
        assert.ok(check.fits && check.visible, JSON.stringify({ name, state, width, height, check }));
        if (state === 'results' || state === 'idle')
          assert.ok(check.meters, JSON.stringify({ name, state, width, height, check }));
      }
    };
    await page.getByText('40–90 sec', { exact: true }).first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    await rotate('idle');
    if (profile === 'full') await page.locator('.profiles label').filter({ hasText: 'Deep' }).click();
    await tap('start speed test');
    await page.locator('.deck.download').waitFor();
    await rotate('running');
    await page.getByRole('button', { name: 'Advanced', exact: true }).waitFor({ timeout: 185000 });
    await rotate('results');
    const metrics = await page
      .getByRole('group', { name: 'Composite results' })
      .getByRole('button')
      .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label')));
    assert.deepEqual(
      metrics.map((s) => s.split(',')[0]),
      ['download', 'upload', 'ping', 'jitter'],
    );
    assert.equal(metrics.length, 4);
    assert.ok(
      metrics.every((s) => !/—|unavailable|pending|repeatable|cloudflare|clouvider/i.test(s)),
      JSON.stringify(metrics),
    );
    await tap('Advanced');
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    const fits = () =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth + 1 &&
          [...document.querySelectorAll('dialog[open]')].every((d) => d.scrollWidth <= d.clientWidth + 1),
      );
    assert.ok(await fits());
    const tabs = dialog.getByRole('group', { name: 'Measurement', exact: true });
    await tabs.getByRole('button', { name: 'Upload', exact: true }).click();
    await dialog.getByRole('button', { name: 'Clouvider', exact: true }).click();
    await dialog.getByRole('button', { name: /Pass 1 · Base/ }).click();
    const scrubber = dialog.getByLabel('Inspect recorded throughput sample');
    await scrubber.press('ArrowRight');
    await rotate('advanced');
    assert.equal(await scrubber.inputValue(), '1');
    assert.equal(await dialog.locator('.sources tbody tr').count(), 2);
    await dialog.getByRole('button', { name: 'Latency', exact: true }).click();
    assert.ok(await fits());
    await tap('Copy report');
    const report = await page.evaluate(() => window.testReport);
    const { version, record } = JSON.parse(report.slice(report.indexOf('{')));
    assert.equal(version, '6.2');
    assert.equal(record.upload.contributors.length, 2);
    assert.ok(record.upload.contributors.every((c) => c.weight === 0.5));
    assert.equal(record.consent, false);
    // Both controlled paths disagree by over 20% in both directions.
    if (profile === 'fast')
      for (const direction of ['download', 'upload']) {
        const checks = record.jobs.filter(
          (j) => j.direction === direction && j.purpose === 'confirm' && j.pass === 2 && !j.reason,
        );
        assert.deepEqual(checks.map((j) => j.provider).sort(), ['cloudflare', 'librespeed']);
        assert.ok(record[direction].contributors.every((c) => c.verified));
        assert.equal(record[direction].qualification, 'measured');
      }
    assert.ok(
      record.download.sustainedMbps > 26 && record.download.sustainedMbps < 34,
      JSON.stringify(metrics),
    );
    assert.ok(record.upload.sustainedMbps > 10 && record.upload.sustainedMbps < 15, JSON.stringify(metrics));
    assert.ok(record.latency.ping >= 20 && record.latency.jitter < 20, JSON.stringify(metrics));
    assert.ok(!record.traces.some((t) => ['msak', 'ndt7'].includes(t.provider)));
    await page.setViewportSize({ width: 1366, height: 850 });
    assert.ok(await fits());
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await tap('new test speed test');
    await tap('start speed test');
    await page
      .getByRole('button', { name: /stop speed test/i })
      .first()
      .click();
    await page.getByText('Test stopped', { exact: true }).first().waitFor();
    await page.getByRole('button', { name: 'Advanced', exact: true }).waitFor();
    assert.deepEqual(issues, []);
    runs.push({ name, browserVersion: browser.version(), profile, metrics, record, issues });
    console.log(name, profile, metrics, record.stopReason);
  } finally {
    await browser.close();
    await ref.close();
  }
}
try {
  const jobs = (process.env.BROWSERS || 'chromium,firefox,webkit').split(',').map((name) => [name, 'fast']);
  if (!process.env.QUICK_ONLY) jobs.push(['chromium', 'full']);
  const results = await Promise.allSettled(jobs.map(([name, profile]) => exercise(name, profile)));
  await writeFile(out + '/browser.json', JSON.stringify(runs, null, 2));
  for (const r of results)
    if (r.status === 'rejected') {
      console.error(r.reason);
      process.exitCode = 1;
    }
} finally {
  host.httpServer.closeAllConnections();
  host.httpServer.close();
}
