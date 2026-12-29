// Copyright (c) 2026 QubeTX - ES Development LLC. All rights reserved.

import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { startReference } from './controlled-reference.mjs';

const candidate = process.env.SQX_METHOD !== '5';
const out = process.env.SQX_OUT ?? '.bench.local/motion-v' + (candidate ? '6' : '5');
const reference = await startReference();
const browser = await chromium.launch(process.env.CHANNEL ? { channel: process.env.CHANNEL } : {});
const rows = [],
  errors = [];
try {
  const page = await browser.newPage({
    viewport: { width: 393, height: 852 },
    reducedMotion: 'no-preference',
  });
  // Freeze this loaded candidate while unrelated files are edited in the workspace.
  await page.routeWebSocket('**', (socket) => socket.close());
  page.on('pageerror', (e) => errors.push(e.message));
  // Mount one production deck. The normal idle application must not animate
  // behind it, especially in the reduced-motion arm.
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: "import '/src/index.css'; import '/src/views/instrument.css';",
    }),
  );
  await page.goto(process.env.SPEEDQX_WEB_URL ?? 'http://127.0.0.1:5175');
  await page.evaluate(async (candidate) => {
    const { default: React } = await import('/node_modules/.vite/deps/react.js');
    const { default: ReactDOM } = await import('/node_modules/.vite/deps/react-dom_client.js');
    const { AppearanceProvider, useAppearance } = await import('/src/presentation/Appearance.tsx');
    const { initialProgress } = await import('/src/types/speedtest.ts');
    const { default: Cassette } = await import('/src/components/mechanism/TapeMechanism.tsx');
    const { httpTransfer, RunBudget } = await import('/src/services/acquisition-v5.ts');
    const { estimateTrace } = await import('/src/services/measurement-v5.ts');
    const { Allowance, collect } = await import('/src/services/v6/collect.ts');
    const { measure } = await import('/src/services/v6/score.ts');
    const host = document.getElementById('root');
    if (host.childElementCount) throw Error('Default UI mounted underneath motion trial');
    const root = ReactDOM.createRoot(host);
    // A standalone upload would start fully rewound with no room to move
    // backwards. Give both directions and both arms the same starting position.
    function TrialDeck(props) {
      const { position } = useAppearance();
      const [ready, setReady] = React.useState(false);
      React.useLayoutEffect(() => {
        position.current = 0.5;
        setReady(true);
      }, [position]);
      return ready ? React.createElement(Cassette, props) : null;
    }
    window.runAnimationComparison = async ({ endpoint, direction, motion }) => {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches === motion)
        throw Error('Wrong motion preference');
      const readRotors = () =>
        [...host.querySelectorAll('.deck [data-rotor]')].map((node) => node.getAttribute('transform'));
      const snapshots = [];
      const render = (rate, pct, confirmedBytes) => {
        const progress = {
          ...initialProgress(),
          phase: direction,
          currentProvider: 'Loopback',
          [direction + 'Speed']: rate,
          [direction + 'Progress']: pct,
          step: { runId: 'motion', index: 1, count: 1, pass: 1, purpose: 'base', direction },
          runData: {
            confirmedBytes,
            budgetBytes: confirmedBytes,
            byteLimit: 500000000,
            elapsedMs: pct * 100,
          },
        };
        root.render(
          React.createElement(
            AppearanceProvider,
            { key: endpoint },
            React.createElement(
              'section',
              { className: 'test-page' },
              React.createElement(
                'div',
                { className: 'console' },
                React.createElement(TrialDeck, {
                  phase: direction,
                  progress,
                  unit: 'auto',
                  rewind: false,
                  stopped: false,
                  stopping: false,
                }),
              ),
            ),
          ),
        );
        if (confirmedBytes > 0) snapshots.push(readRotors());
      };
      render(null, 0, 0);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const initial = readRotors();
      if (!initial.length || initial.some((t) => !t)) throw Error('Missing deck rotor transforms');
      const budget = new RunBudget(500_000_000, 90000);
      const startedAt = performance.timeOrigin + performance.now();
      try {
        const trace = candidate
          ? await collect(
              { provider: 'cloudflare', direction, durationMs: 10000, pass: 1, purpose: 'base' },
              { download: endpoint, upload: endpoint, machine: 'localhost' },
              new Allowance(budget, budget.limit),
              render,
              0,
            )
          : (await httpTransfer('cloudflare', endpoint, direction, 10000, budget, render)).trace;
        const rotations = readRotors();
        snapshots.push(rotations);
        const moved = snapshots.some((sample) => sample.some((value, i) => value !== initial[i]));
        return {
          trace,
          estimate: candidate ? { sustainedMbps: measure(trace).mbps } : estimateTrace(trace),
          startedAt,
          initial,
          rotations,
          moved,
        };
      } finally {
        budget.dispose();
        root.render(null);
      }
    };
  }, candidate);
  const cdp = await page.context().newCDPSession(page);
  for (const cpuRate of (process.env.CPU_RATES ?? '1,4').split(',').map(Number)) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
    for (const direction of ['download', 'upload'])
      for (let pair = 0; pair < Number(process.env.PAIRS ?? 4); pair++) {
        for (const motion of pair % 2 ? [true, false] : [false, true]) {
          const run = `animation-${cpuRate}-${direction}-${pair}-${motion}-${Date.now()}`;
          await page.emulateMedia({ reducedMotion: motion ? 'no-preference' : 'reduce' });
          const output = await page.evaluate((args) => window.runAnimationComparison(args), {
            endpoint: `${reference.url}/test?scenario=steady&run=${run}`,
            direction,
            motion,
          });
          const start = output.trace.points.find((p) => p.t >= 2000).t,
            end = output.trace.points.at(-1).t;
          const deliveredBytes = reference
            .snapshot(`${run}-${direction}`)
            .filter((p) => p.t >= output.startedAt + start && p.t <= output.startedAt + end)
            .reduce((n, p) => n + p.bytes, 0);
          const deliveredMbps = (deliveredBytes * 0.008) / (end - start);
          assert.equal(output.moved, motion, 'Rotor movement must match the motion setting');
          assert.ok(
            output.estimate.sustainedMbps > 0 && deliveredMbps > 0,
            'A complete measured transfer is required',
          );
          rows.push({ cpuRate, direction, pair, motion, deliveredMbps, ...output });
          console.log(
            `CPU ${cpuRate}x ${direction} pair ${pair + 1} motion ${motion}: ${deliveredMbps.toFixed(3)} Mbps at the fixture`,
          );
        }
      }
  }
} finally {
  await browser.close();
  await reference.close();
  const median = (values) => {
    const v = [...values].sort((a, b) => a - b);
    return v.length ? (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2 : null;
  };
  const comparisons = [];
  for (const cpuRate of [...new Set(rows.map((r) => r.cpuRate))])
    for (const direction of ['download', 'upload']) {
      const pairs = [
        ...new Set(rows.filter((r) => r.cpuRate === cpuRate && r.direction === direction).map((r) => r.pair)),
      ]
        .map((pair) => {
          const match = rows.filter(
              (r) => r.cpuRate === cpuRate && r.direction === direction && r.pair === pair,
            ),
            on = match.find((r) => r.motion),
            off = match.find((r) => !r.motion);
          return on && off ? { pair, regressionPct: (1 - on.deliveredMbps / off.deliveredMbps) * 100 } : null;
        })
        .filter(Boolean);
      comparisons.push({
        cpuRate,
        direction,
        pairs,
        medianRegressionPct: median(pairs.map((p) => p.regressionPct)),
      });
    }
  await mkdir(out, { recursive: true });
  await writeFile(
    out + '/animation-impact-browser.json',
    JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        browserVersion: browser.version(),
        method: candidate ? '6.0' : '5.0',
        kind: 'Production deck with loopback acquisition and alternating motion preference',
        limitations:
          'Same component, half-wound initial tape, direction, live updates and clock in each arm. The reduced-motion preference changes. Download counts are server writes. CPU throttling is not a physical mobile device.',
        comparisons,
        errors,
        rows,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(JSON.stringify({ comparisons, errors }, null, 2));
  assert.deepEqual(errors, []);
}
