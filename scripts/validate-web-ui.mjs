// Copyright (c) 2026 QubeTX - ES Development LLC. All rights reserved.
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { startReference } from './controlled-reference.mjs';

const reference = await startReference(),
  evidence = [];
const out = process.env.SQX_OUT || '.bench.local/web-ui';
await mkdir(out, { recursive: true });
try {
  for (const [name, type] of Object.entries({ chromium, firefox, webkit })) {
    if (process.env.BROWSERS && !process.env.BROWSERS.split(',').includes(name)) continue;
    const browser = await type.launch(name === 'chromium' ? { channel: 'chrome' } : {});
    try {
      const page = await browser.newPage({
          viewport: { width: 375, height: 812 },
          reducedMotion: 'no-preference',
        }),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.routeWebSocket('**', (socket) => socket.close());
      await page.addInitScript(
        ({ reference }) => {
          localStorage.setItem(
            'qubetx-speedtest-settings',
            JSON.stringify({
              dataPolicyAccepted: false, testProfile: 'fast', autoCopyResults: false, maxBytes: 250e6,
            }),
          );
          const original = window.fetch.bind(window);
          window.fetch = (input, options) => {
            const url = new URL(
              typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
              location.href,
            );
            if (url.hostname === 'speed.cloudflare.com' && ['/__down', '/__up'].includes(url.pathname)) {
              const target = new URL(reference + '/test' + url.search);
              target.searchParams.set('run', 'ui');
              target.searchParams.set('scenario', 'steady');
              return original(target, options);
            }
            if (url.origin !== location.origin)
              return Promise.reject(new Error('Public requests disabled in UI fixture'));
            return original(input, options);
          };
        },
        { reference: reference.url },
      );
      await page.goto(process.env.SQX_URL || 'http://127.0.0.1:5175/');
      const fits = async () =>
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          true,
          'Page must not overflow horizontally',
        );
      await fits();
      assert.equal(await page.locator('.limit b').textContent(), '1 GB');
      await page.screenshot({ path: `${out}/web-${name}-idle.png`, fullPage: true });
      const sharing = page.getByRole('switch', { name: 'Include M-Lab' });
      const dialog = page.getByRole('dialog');
      const optedIn = () =>
        page.evaluate(() => JSON.parse(localStorage.getItem('qubetx-speedtest-settings')).dataPolicyAccepted);
      await sharing.click();
      await dialog.getByText(/publishes your IP address and test results/).waitFor();
      assert.equal(await optedIn(), false);
      await page.keyboard.press('Escape');
      assert.equal(await sharing.getAttribute('aria-checked'), 'false');
      await sharing.click();
      await dialog.getByRole('button', { name: 'Agree and enable M-Lab' }).click();
      assert.equal(await sharing.getAttribute('aria-checked'), 'true');
      await sharing.click();
      assert.equal(await optedIn(), false);
      await page.getByRole('button', { name: 'start speed test', exact: true }).click();
      await page.waitForSelector('.deck.download', { timeout: 45000 });
      const anchors = () =>
        page.evaluate(() => {
          const nodes = document.querySelectorAll(
            '.digits circle, .glass small, .live .fraction, .live > span, .clock',
          );
          return Array.from(nodes, (node) => node.getBoundingClientRect().x);
        });
      await page.waitForSelector('.live .fraction');
      assert.equal(await page.locator('.live > span').textContent(), 'Mbps');
      assert.equal(await page.locator('.glass small').first().textContent(), 'Mbps');
      await page.evaluate(() => document.fonts.ready);
      const initial = await anchors();
      assert.equal(initial.length, 11);
      await page.waitForTimeout(1700);
      assert.deepEqual(await anchors(), initial, 'Live decimal points, units and timer must stay aligned');
      await page.screenshot({ path: `${out}/web-${name}-live.png`, fullPage: true });
      const rotations = () => page.locator('[data-rotor]').first().getAttribute('transform');
      const start = await rotations();
      await page.waitForTimeout(420);
      assert.notEqual(await rotations(), start);
      await page
        .getByRole('button', { name: 'new test speed test', exact: true })
        .waitFor({ timeout: 95000 });
      await page.screenshot({ path: `${out}/web-${name}-results.png`, fullPage: true });
      const final = await anchors();
      assert.deepEqual(final.slice(-8), initial.slice(-8), 'Final digits must use the live meter positions');
      await page.getByRole('button', { name: 'Advanced', exact: true }).click();
      await page.getByRole('heading', { name: 'Advanced', exact: true }).waitFor();
      await fits();
      await page.waitForTimeout(380);
      await page.screenshot({ path: `${out}/web-${name}-complete.png`, fullPage: true });
      const scrubber = page.getByLabel('Inspect recorded throughput sample');
      await scrubber.press('ArrowRight');
      assert.equal(await scrubber.inputValue(), '1');
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Advanced');
      for (const [metric, reference] of Object.entries({
        download: '269 Mbps',
        upload: '81 Mbps',
        ping: '37 ms',
        jitter: '13 ms',
      })) {
        const button = page.getByRole('button', {
          name: new RegExp('^' + metric + ',.*Show metric explanation'),
        });
        const reading = (await button.getAttribute('aria-label')).split(', ')[1].split('. Show')[0];
        await button.click();
        await dialog.getByRole('link', { name: 'Cloudflare Radar' }).waitFor();
        const rows = await dialog.locator('.comparison-row strong').allTextContents();
        const missing = reading === 'Unavailable';
        assert.deepEqual(rows, missing ? [reference] : [reading, reference]);
        assert.equal(await dialog.locator('.comparison-summary').isVisible(), !missing);
        assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        await page.keyboard.press('Escape');
        assert.equal(await dialog.isVisible(), false);
      }
      await page.getByRole('button', { name: 'new test speed test', exact: true }).click();
      // Sample on animation frames. Locator backoff can skip the full transition.
      await page.waitForFunction(
        () => !!document.querySelector('.actions[data-reset="settle"] .transport-key [data-glyph]'),
        undefined,
        { polling: 'raf', timeout: 3000 },
      );
      await page.getByRole('button', { name: 'start speed test', exact: true }).waitFor();
      assert.equal(await page.locator('.morph-text [data-glyph]').count(), 0);
      await fits();
      await page.getByRole('button', { name: 'start speed test', exact: true }).click();
      await page.getByRole('button', { name: 'stop speed test', exact: true }).click();
      await page.getByText('Test stopped', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'new test speed test', exact: true }).click();
      await page.getByRole('link', { name: 'Settings', exact: true }).click();
      const limits = page.getByRole('group', { name: 'Data limit for next test' });
      const dial = page.getByRole('slider', { name: 'Data limit dial' });
      await limits.waitFor();
      const options = ['Default', '1 GB', '5 GB', '20 GB'];
      assert.deepEqual(await limits.getByRole('button').allTextContents(), options);
      assert.deepEqual(
        await page.locator('#radio text[y="132"]').allTextContents(),
        options.map((option) => option.toUpperCase()),
      );
      assert.equal(await dial.getAttribute('aria-valuetext'), '1 GB');
      await dial.press('End');
      assert.equal(await dial.getAttribute('aria-valuetext'), '20 GB');
      await limits.getByRole('button', { name: 'Default' }).click();
      await fits();
      await page.screenshot({ path: `${out}/web-${name}-settings.png`, fullPage: true });
      await dial.press('ArrowRight');
      assert.equal(await dial.getAttribute('aria-valuetext'), '1 GB');
      await page.getByRole('link', { name: 'Method', exact: true }).click();
      await page.getByRole('button', { name: /Downloading/ }).click();
      await page.getByText(/Downloading an update adds/).waitFor();
      await page.getByRole('link', { name: 'Settings', exact: true }).click();
      assert.equal(await dial.getAttribute('aria-valuetext'), '1 GB');
      await page.getByRole('link', { name: 'Back to test' }).click();
      for (const width of [320, 640, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await fits();
        const footer = page.locator('footer');
        const row = await footer.boundingBox();
        const copyright = await footer.getByText('© 2026 QubeTX', { exact: true }).boundingBox();
        assert.ok(Math.abs(copyright.x + copyright.width / 2 - (row.x + row.width / 2)) < 1);
      }
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.getByRole('button', { name: 'start speed test', exact: true }).click();
      await page.waitForTimeout(3000);
      const transforms = () =>
        page
          .locator('[data-rotor]')
          .evaluateAll((elements) => elements.map((element) => element.getAttribute('transform')));
      const before = await transforms();
      await page.waitForTimeout(300);
      assert.deepEqual(await transforms(), before);
      await page.getByRole('button', { name: 'stop speed test', exact: true }).click();
      await page.getByRole('button', { name: 'new test speed test', exact: true }).waitFor();
      await page.getByRole('button', { name: 'new test speed test', exact: true }).click();
      assert.equal(await page.locator('.actions[data-reset], .morph-text [data-glyph]').count(), 0);
      await page.evaluate(() => {
        window.fetch = async () => new Response(null, { status: 429 });
      });
      await page.getByRole('button', { name: 'start speed test', exact: true }).click();
      const retry = page.getByRole('button', { name: 'Retry test', exact: true });
      await retry.waitFor();
      assert.equal(await page.locator('.legend em').count(), 4);
      await page.getByText(/limited requests/).waitFor();
      await page.evaluate(() => {
        window.fetch = async () => {
          throw new Error('Simulated outage');
        };
      });
      await retry.click();
      await page.getByText(/Check your connection/).waitFor();
      assert.deepEqual(errors, []);
      evidence.push({
        browser: name,
        version: browser.version(),
        widths: [320, 375, 640, 1440],
        errors,
        checks: [
          'complete result and details',
          'stable decimal points and units',
          'rate limit, retry and outage',
          'trace inspection',
          'metric dialog and Escape',
          'stop and reset',
          'retired limit migration and four dial positions',
          'centered footer copyright',
          'horizontal fit',
          'reduced motion',
        ],
      });
      console.log(
        `${name}: live completion, stop, details, settings, responsive fit and reduced motion passed`,
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  await reference.close();
  await writeFile(
    `${out}/web-ui.json`,
    JSON.stringify(
      { capturedAt: new Date().toISOString(), kind: 'Actual website with loopback HTTP fixture', evidence },
      null,
      2,
    ) + '\n',
  );
}
