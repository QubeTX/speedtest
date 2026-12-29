import { describe, it, expect } from 'vitest';
import { initialProgress, type SpeedTestResult } from '../types/speedtest';
import {
  currentStep,
  instrumentText,
  liveRate,
  readResult,
  formatValue,
  intervals,
  type Live,
  type PassTrace,
} from './readings';
import { estimate, guide, profiles, report } from './method';
import { scoreDirection, scoreProbes, type RunRecord } from '../services/v6/score';
import { USE_V6, createProvider } from '../services/provider-factory';
import { V6Provider } from '../services/v6/engine';
import { V5Provider } from '../services/engine-v5';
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
    expect(
      readResult({ ...older, v6: undefined, latencyStats: undefined } as SpeedTestResult)?.values,
    ).toEqual([333, 222, null, null]);
  });
  it('identifies empty runs without misreporting cancellations or measured zeros', () => {
    const empty = sample('complete', null, null, null, null);
    expect(readResult(empty)).toMatchObject({ failed: true, status: 'Test failed' });
    empty.v6!.stopReason = 'failed';
    empty.v6!.jobs = [{ reason: 'HTTP 429' } as RunRecord['jobs'][number]];
    expect(readResult(empty)?.explanation).toContain('limited requests');
    empty.v6!.stopReason = 'cancelled';
    expect(readResult(empty)).toMatchObject({ failed: false, status: 'Test stopped' });
    expect(readResult(sample('complete', 0, null, null, null))).toMatchObject({
      failed: false,
      status: 'Limited results',
    });
  });
  it('holds two decimal places while preserving tiny positive readings', () => {
    expect(['0', '9.9', '10', '999.99', '0.00025'].map(instrumentText)).toEqual([
      '0.00',
      '9.90',
      '10.00',
      '999.99',
      '0.00025',
    ]);
  });
  it('distinguishes an individual allowance from a run-wide cap', () => {
    const result = sample('complete', null, 21, 14, 1);
    result.v6!.traces = [{ direction: 'download', stopReason: 'byte-limit' } as RunRecord['traces'][number]];
    expect(readResult(result)).toMatchObject({
      status: 'Limited results',
      limitedDirection: 'download',
      partial: true,
    });
    result.v6!.stopReason = 'byte-limit';
    expect(readResult(result)?.status).toBe('Data limit reached');
    result.v6!.stopReason = 'complete';
    result.v6!.download.sustainedMbps = 0;
    expect(readResult(result)).toMatchObject({ status: 'Test complete', partial: false });
  });
  it('selects matching limits, guide and active provider', () => {
    expect(createProvider('both')).toBeInstanceOf(USE_V6 ? V6Provider : V5Provider);
    expect(guide.version).toContain(USE_V6 ? '6.2' : '5.0');
    expect(profiles.full.capMs).toBe(USE_V6 ? 600000 : 300000);
    expect(estimate('fast')).toBe(USE_V6 ? '40–90 sec' : 'Up to 90 sec');
  });
  it('exports the recorded version and retains tiny readings, missing values and signed deltas', () => {
    const record: RunRecord = {
      runId: 'test',
      consent: false,
      jobs: [],
      probes: [],
      traces: [],
      primaryProviders: { download: [], upload: [] },
      bytesTransferred: 1,
      budgetBytes: 1,
      byteLimit: 1000,
      elapsedMs: 8000,
      stopReason: 'cancelled',
      download: { ...scoreDirection([], 'download'), sustainedMbps: 0.00025 },
      upload: scoreDirection([], 'upload'),
      latency: {
        ...scoreProbes([]),
        ping: 0,
        jitter: 0.00004,
        download: { ms: 0.00023, delta: -0.00021, references: ['local'] },
      },
    };
    const result = {
      ...sample('cancelled', null, null, null, null),
      v6: record,
      measurement: { ...record, upload: { ...record.upload, sustainedMbps: 42 } },
    };
    const current = report(result);
    expect(current).toContain('method 6.2');
    const last = report({ ...result, methodologyVersion: '6.1' });
    expect(last).toContain('Methodology 6.1');
    expect(last).not.toContain('provisional speed');
    const prior = report({ ...result, methodologyVersion: '6.0' });
    expect(prior).toContain('method 6.0');
    expect(prior).toContain('Methodology 6.0');
    expect(prior).not.toContain('variationThreshold');
    expect(current).toContain('Download 0.00025 Mbps');
    expect(current).toContain('Upload Unavailable');
    expect(current).toContain('download repeatable Unconfirmed');
    expect(current).toContain('upload repeatable No usable base pass');
    expect(current).toContain('Ping 0.00 ms');
    expect(current).toContain('Jitter 0.00004 ms');
    expect(current).toContain('change -0.00021 ms');
    const history = report({ ...result, v6: undefined });
    expect(history).toContain('Methodology 5.0');
    expect(history).toContain('Download speed: 0.00025 Mbps');
    expect(history).toContain('Upload speed: 42.0 Mbps');
  });
  it('keeps fractions and separates genuine zero from missing values', () => {
    for (const n of [0, 0.262, 0.573, 9, 1000, null]) expect(liveRate(n, 'auto').unit).toBe('Mbps');
    expect(liveRate(0.262, 'Kbps')).toEqual({ text: '262', unit: 'Kbps' });
    expect(liveRate(1250, 'Gbps')).toEqual({ text: '1.25', unit: 'Gbps' });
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
    expect(currentStep({ ...p, warmingUp: true }).title).toBe('Download warm-up');
    p.step = { ...p.step!, index: 7, count: 7, pass: 3, purpose: 'confirm' };
    expect(currentStep({ ...p, downloadSpeed: null })).toMatchObject({
      key: 'A-7',
      title: 'Confirming download',
      value: null,
    });
    expect(currentStep({ ...p, phase: 'discovering' }).value).toBeNull();
    expect(currentStep({ ...p, step: { ...p.step, purpose: 'diagnostic' } }).title).toBe(
      'Comparing download',
    );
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
