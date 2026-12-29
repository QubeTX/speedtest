import { describe, it, expect } from 'vitest';
import { initialProgress, type SpeedTestResult } from '../types/speedtest';
import { currentStep, readResult, formatValue, intervals, type Live, type PassTrace } from './readings';
import { pose, route, numericLight, lamp, move } from '../components/mechanism/transport';

describe('instrument contract', () => {
  const sample = (
    stopReason: string,
    dl: number | null,
    ul: number | null,
    ping: number | null,
    jitter: number | null,
  ) =>
    ({
      v6: {
        stopReason,
        download: { sustainedMbps: dl, ceilingMbps: 42 },
        upload: { sustainedMbps: ul, ceilingMbps: 9 },
        latency: { ping, jitter },
      },
      downloadSpeed: 999,
      uploadSpeed: 999,
      ping: 12,
      jitter: 0,
      measurement: { download: { sustainedMbps: 333 }, upload: { sustainedMbps: 222 } },
    }) as unknown as SpeedTestResult;
  it('reads complete Quick and interrupted Deep from only one version', () => {
    expect(readResult({ ...sample('complete', 81, 6, 0, 3), providerSet: 'fast' })).toMatchObject({
      values: [81, 6, 0, 3],
      partial: false,
    });
    expect(readResult({ ...sample('cancelled', 0, null, 7, null), providerSet: 'full' })).toMatchObject({
      values: [0, null, 7, null],
      partial: true,
      status: 'Test stopped',
    });
    expect(readResult(sample('byte-limit', null, 1, 0, 0))?.values).toEqual([null, 1, 0, 0]);
    expect(readResult(sample('complete', 0, 0, 0, 0))?.partial).toBe(false);
    const older = sample('complete', 0, 0, 0, 0);
    expect(readResult({ ...older, v6: undefined, latencyStats: undefined } as SpeedTestResult)?.values).toEqual(
      [333, 222, null, null],
    );
  });
  it('keeps fractions and separates genuine zero from missing values', () => {
    expect(formatValue(0, 'auto')).toBe('0 Mbps');
    expect(formatValue(0.00025, 'Gbps')).toBe('2.5e-7 Gbps');
    expect(formatValue(0.00025, 'Kbps')).toBe('0.25 Kbps');
    expect(formatValue(1013, 'auto')).toBe('1.01 Gbps');
    expect(formatValue(null, 'ms')).toBe('Unavailable');
  });
  it('uses job identity and purpose instead of provider labels or pass counts', () => {
    const p: Live = {
      ...initialProgress(),
      phase: 'download',
      currentProvider: 'M-Lab',
      downloadSpeed: 0,
      step: { runId: 'A', index: 4, count: 6, direction: 'download', purpose: 'base', pass: 2 },
    };
    expect(currentStep(p)).toMatchObject({
      key: 'A-4',
      title: 'Measuring download',
      value: 0,
      source: 'M-Lab · Pass 2',
    });
    p.step = { ...p.step!, index: 7, count: 7, pass: 3, purpose: 'confirm' };
    expect(currentStep({ ...p, downloadSpeed: null })).toMatchObject({
      key: 'A-7',
      title: 'Confirming download',
      value: null,
    });
    expect(currentStep({ ...p, phase: 'discovering' }).value).toBeNull();
    expect(currentStep({ ...p, step: { ...p.step, purpose: 'diagnostic' } }).title).toBe('Comparing download');
  });
  it('plots measured intervals, preserving zero and breaking at invalid samples', () => {
    const trace = {
      warmupMs: 500,
      points: [
        { t: 0, bytes: 0 },
        { t: 500, bytes: 125000 },
        { t: 1000, bytes: 125000 },
        { t: 1000, bytes: 125001 },
        { t: 1500, bytes: 126000, valid: false },
        { t: 2000, bytes: 127000 },
      ],
    } as PassTrace;
    expect(intervals(trace).map((s) => s && [s.mbps, s.warmup])).toEqual([
      [2, true],
      [0, false],
      null,
      null,
      null,
    ]);
  });
});
describe('tape and glass', () => {
  it('conserves winding area with tangent contacts at either extreme and through reversals', () => {
    let pos = 0;
    for (const velocity of [0.2, 0.25, -0.1, -0.4, 0.2]) {
      for (let j = 0; j < 500; j++) pos = move(pos, velocity, 0.04);
      expect(pos).toBeGreaterThan(0);
      expect(pos).toBeLessThan(1);
    }
    for (let i = 0; i <= 100; i++) {
      const {
        radii: [left, right],
      } = pose(i / 100);
      expect(left * left + right * right).toBeCloseTo(121 ** 2 + 73 ** 2);
      const ribbon = route(left, right);
      expect(ribbon.path).not.toMatch(/NaN|undefined/);
      for (const { a, b, x, r } of [ribbon.l, ribbon.r]) {
        expect(Math.hypot(a[0] - x, a[1] - 257)).toBeCloseTo(r);
        expect((a[0] - x) * (b[0] - a[0]) + (a[1] - 257) * (b[1] - a[1])).toBeCloseTo(0);
      }
    }
  });
  it('varies lamp intensity without blacking out and never dims digits more than five percent', () => {
    const values = Array.from({ length: 600 }, (_, i) => lamp(i / 30, 1, 0, 78));
    expect(Math.min(...values)).toBeGreaterThan(0.7);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.1);
    values.forEach((v, i) => {
      const n = numericLight(i / 30, 78, false, v);
      expect(n).toBeGreaterThanOrEqual(0.95);
      expect(n).toBeLessThanOrEqual(1);
    });
    expect(numericLight(0, 78, true)).toBe(1);
  });
});
