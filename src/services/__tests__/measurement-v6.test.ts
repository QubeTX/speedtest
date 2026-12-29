import { describe, it, expect } from 'vitest';
import {
  measure,
  scoreDirection,
  newProbes,
  scoreProbes,
  confirm,
  type Source,
  type Trace,
} from '../v6/score';
import { planBase, confirmations } from '../v6/engine';
import { ms, rate } from '../v6/report';

function trace(provider: Source, speed: number, pass = 1, seconds = 8): Trace {
  return {
    provider,
    route: provider,
    pass,
    purpose: 'base',
    endpoint: 'https://example.test',
    direction: 'download',
    streams: 2,
    confirmedLanes: 2,
    maxGapMs: 500,
    transport: 'https',
    accounting: 'received',
    stopReason: 'complete',
    offeredBytes: 0,
    warmupMs: 2000,
    points: Array.from({ length: seconds * 2 + 1 }, (_, i) => ({ t: 500 * i, bytes: i * 62500 * speed })),
  };
}
describe('v6 payload and time', () => {
  it('excludes warmup and uses real durations, including long stalls', () => {
    const t = trace('cloudflare', 100);
    t.points = [
      { t: 0, bytes: 0 },
      { t: 2000, bytes: 90e6 },
      { t: 3500, bytes: 120e6 },
      { t: 6700, bytes: 120e6 },
      { t: 7000, bytes: 140e6 },
    ];
    expect(measure(t)).toMatchObject({ mbps: 80, ms: 5000, bytes: 50e6 });
    t.points[2].valid = false;
    expect(measure(t).mbps).toBeNull();
  });
  it('keeps a confirmed zero distinct from missing evidence', () => {
    const t = trace('cloudflare', 0);
    expect(measure(t).mbps).toBe(0);
    expect(rate(0)).toBe('0.00 Mbps');
    expect(ms(null)).toBe('Unavailable');
    for (const patch of [
      { confirmedLanes: 1 },
      { reportAgeMs: 1801 },
      { stopReason: 'failed' as const },
      { accounting: 'sender-drained' as const },
      { integrityError: 'truncated' },
      { points: t.points.slice(0, 12) },
    ])
      expect(measure({ ...t, ...patch }).mbps).toBeNull();
    expect(measure({ ...t, stopReason: 'cancelled' }).mbps).toBe(0);
  });
  it('rejects corrupt time, fractional bytes and counter resets', () => {
    for (const patch of [{ t: 0 }, { bytes: 5.1 }, { bytes: NaN }, { bytes: 2 }]) {
      const t = trace('librespeed', 1);
      Object.assign(t.points[8], patch);
      expect(measure(t).mbps).toBeNull();
    }
  });
  it('averages once per independent provider and keeps separate confirmations', () => {
    const a = trace('cloudflare', 600),
      b = trace('msak', 930),
      confirmB = { ...trace('msak', 960, 2), purpose: 'confirm' as const };
    const all = [
      a,
      b,
      confirmB,
      trace('ndt7', 2000),
      { ...a, route: 'another endpoint' },
      trace('unknown' as Source, 999),
    ];
    for (const data of [all, [...all].reverse()]) {
      const r = scoreDirection(data, 'download');
      expect(r.sustainedMbps).toBe(765);
      expect(r.ceilingMbps).toBe(930);
      expect(r.contributors.map((x) => x.weight)).toEqual([0.5, 0.5]);
      expect(scoreDirection(data, 'upload').sustainedMbps).toBeNull();
    }
    expect(scoreDirection([b, { ...confirmB, route: 'other' }], 'download').fastest).toBeNull();
    expect(scoreDirection([confirmB], 'download').sustainedMbps).toBeNull();
  });
  it('corrects unusually high and low first passes symmetrically without relaxing repeatability', () => {
    for (const first of [3, 350]) {
      const passes = [
        trace('msak', first),
        { ...trace('msak', 117, 2), purpose: 'confirm' as const },
        { ...trace('msak', 139, 3), purpose: 'confirm' as const },
      ];
      for (const order of [passes, [...passes].reverse()]) {
        const r = scoreDirection([...order, trace('cloudflare', 2)], 'download');
        expect(r.variable).toBe(true);
        expect(r.sustainedMbps).toBe(((first === 3 ? 117 : 139) + 2) / 2);
        expect(r.contributors[1]).toMatchObject({
          weight: 0.5,
          passes: [first],
          medianOf: [first, 117, 139],
        });
        expect(r.fastest).toBeNull();
      }
    }
  });
  it('keeps the base on one spike, a split pair, a different route, or an incomplete recheck', () => {
    const first = trace('msak', 12);
    const second = { ...trace('msak', 100, 2), purpose: 'confirm' as const };
    const third = { ...trace('msak', 80, 3), purpose: 'confirm' as const };
    for (const last of [
      [],
      [second],
      [{ ...third, route: 'elsewhere' }],
      [{ ...third, stopReason: 'byte-limit' as const }],
      [{ ...third, stopReason: 'failed' as const }],
      [{ ...third, purpose: 'diagnostic' as const }],
      [{ ...trace('msak', 79, 3), purpose: 'confirm' as const }],
    ]) {
      const r = scoreDirection([first, second, ...last], 'download');
      expect(r.sustainedMbps).toBe(12);
      expect(r.contributors[0].medianOf).toBeUndefined();
      expect(r.variable).toBe(true);
    }
    expect(scoreDirection([first, second, third], 'download').sustainedMbps).toBe(80);
    expect(scoreDirection([trace('msak', 64), second, third], 'download').sustainedMbps).toBe(64);
  });
  it('pools base bytes and time within a network without increasing its vote', () => {
    const r = scoreDirection(
      [trace('cloudflare', 100, 1, 6), trace('cloudflare', 10, 2, 10), trace('msak', 200)],
      'download',
    );
    expect(r.sustainedMbps).toBe(120);
    expect(r.ceilingMbps).toBeNull();
  });
  it('handles the exact agreement boundary and corroborated medians', () => {
    expect(confirm([90, 100])).toBe(90);
    expect(confirm([89, 100])).toBeNull();
    expect(confirm([30, 60, 90])).toBeNull();
    expect(confirm([100, 95, 50])).toBe(95);
    expect(confirm([0, 0])).toBeNull();
  });
  it('includes a stalled network but leaves equal and exactly 20% spreads on the ordinary schedule', () => {
    for (const [rate, count] of [
      [0, 2],
      [79, 2],
      [80, 1],
      [100, 1],
    ]) {
      const plan = confirmations([trace('cloudflare', rate), trace('msak', 100)], false);
      expect(plan).toHaveLength(count);
      expect(plan[0].provider).toBe(count === 2 ? 'cloudflare' : rate === 100 ? 'cloudflare' : 'msak');
    }
  });
  it('requires complete same-route evidence and leaves Deep unchanged', () => {
    const inputs = [
      trace('cloudflare', 10),
      trace('msak', 100),
      { ...trace('msak', 100, 2), purpose: 'confirm' as const },
    ];
    const cf = { ...trace('cloudflare', 10, 2), purpose: 'confirm' as const };
    expect(scoreDirection(inputs, 'download', 'full').qualification).toBe('measured');
    expect(scoreDirection([...inputs, cf], 'download').qualification).toBe('measured');
    for (const other of [
      { ...cf, route: 'elsewhere' },
      { ...cf, stopReason: 'byte-limit' as const },
    ]) {
      expect(scoreDirection([...inputs, other], 'download').qualification).toBe('provisional');
    }
  });
  it('schedules opposing rounds and checks both networks in the disputed direction', () => {
    const plan = planBase(['cloudflare', 'msak', 'vultr', 'cachefly'], true, true);
    const order = (p: number) =>
      plan.filter((x) => x.direction === 'download' && x.pass === p).map((x) => x.provider);
    expect(order(2)).toEqual(order(1).reverse());
    expect(plan[1].direction).toBe('upload');
    const traces = [
      trace('cloudflare', 20),
      trace('msak', 90),
      { ...trace('cloudflare', 70), direction: 'upload' as const, accounting: 'completed-request' as const },
    ];
    expect(confirmations(traces, false).map((x) => [x.provider, x.direction, x.pass])).toEqual([
      ['cloudflare', 'download', 2],
      ['msak', 'download', 2],
      ['cloudflare', 'upload', 2],
    ]);
    expect(confirmations([trace('msak', 20), trace('msak', 21, 2)], true)).toEqual([]);
    expect(confirmations([trace('msak', 20), trace('msak', 60, 2)], true)[0].pass).toBe(3);
  });
});
describe('v6 per-reference timing', () => {
  it('never creates jitter from geographic differences or an unmatched load baseline', () => {
    const a = newProbes('A'),
      b = newProbes('B'),
      c = newProbes('C');
    a.samples.idle = Array(20).fill(10);
    b.samples.idle = Array(40).fill(50);
    a.samples.download = Array(10).fill(25);
    c.samples.download = Array(20).fill(500);
    const r = scoreProbes([a, b, c]);
    expect(scoreProbes([a, b, c, a]).ping).toBe(30);
    expect(r.ping).toBe(30);
    expect(r.jitter).toBe(0);
    expect(r.download).toEqual({ ms: 25, delta: 15, references: ['A'] });
    expect(r.upload.delta).toBeNull();
    a.samples.idle[18] = a.samples.idle[19] = 30;
    expect(scoreProbes([b, a]).jitter).toBe(10);
  });
  it('uses separate sample minima and rejects invalid samples', () => {
    const r = newProbes('x');
    r.samples.idle = [NaN, -10, 8, 8, 8, 8];
    expect(scoreProbes([r]).ping).toBeNull();
    r.samples.idle.push(8);
    expect(scoreProbes([r])).toMatchObject({ ping: 8, jitter: null });
  });
});
