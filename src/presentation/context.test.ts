import { describe, it, expect } from 'vitest';
import { scoreDirection, type Trace } from '../services/v6/score';
import { comparison, usBenchmark } from './benchmarks';
import { passReading, repeatNote, type RecordView } from './readings';

describe('U.S. reference comparisons', () => {
  it('compares throughput in the underlying Mbps, including at rounding boundaries', () => {
    expect(comparison('Download', 295.12)).toMatch(/^10% faster/);
    expect(comparison('Upload', 40.5)).toMatch(/^50% slower/);
    expect(comparison('Download', 269.5)).toMatch(/same/);
    expect(comparison('Upload', 0.01)).toMatch(/Less than 1%/);
  });
  it('describes idle delays in ms with the correct direction', () => {
    expect(comparison('Ping', 31.5)).toMatch(/5.5 ms less/);
    expect(comparison('Ping', 50)).toMatch(/13 ms longer/);
    expect(comparison('Jitter', 3)).toMatch(/10 ms below/);
    expect(comparison('Jitter', 18)).toMatch(/5 ms above/);
    expect(comparison('Jitter', usBenchmark.values.Jitter)).toMatch(/same/);
  });
  it('keeps measured zero separate from pending, missing and invalid readings', () => {
    expect(comparison('Download', 0)).toMatch(/No data/);
    expect(comparison('Ping', 0)).toMatch(/37 ms less/);
    for (const n of [undefined, null, NaN, Infinity, -1]) expect(comparison('Jitter', n)).toBeNull();
  });
});

describe('fastest repeatable evidence', () => {
  function trace(pass: number, mbps: number, route = 'a'): Trace {
    const warmupBytes = 66_407_500;
    return {
      direction: 'download',
      provider: 'cloudflare',
      endpoint: 'test',
      transport: 'https',
      streams: 1,
      accounting: 'received',
      warmupMs: 2000,
      points: [
        { t: 0, bytes: 0 },
        { t: 2000, bytes: warmupBytes },
        { t: 4000, bytes: warmupBytes + mbps * 250000 },
        { t: 6000, bytes: warmupBytes + mbps * 500000 },
      ],
      stopReason: 'complete',
      route,
      confirmedLanes: 1,
      offeredBytes: 0,
      maxGapMs: 0,
      pass,
      purpose: pass === 1 ? 'base' : 'confirm',
    };
  }
  const run = (traces: Trace[]): RecordView => ({
    traces,
    download: scoreDirection(traces, 'download'),
    upload: scoreDirection(traces, 'upload'),
    primaryProviders: { download: ['cloudflare'], upload: [] },
    stopReason: 'complete',
    bytesTransferred: 0,
    budgetBytes: 0,
    byteLimit: 5e9,
    elapsedMs: 60000,
  });
  it('reports a missed confirmation separately from warm-up and the composite', () => {
    const first = trace(1, 339.8),
      second = trace(2, 260);
    const result = run([first, { ...trace(1, 250.43), provider: 'librespeed' }, second]);
    expect(result.download.sustainedMbps).toBeCloseTo(295.115);
    expect(passReading(second)?.mbps).toBe(260);
    expect(repeatNote(result, 'download')).toMatch(/Cloudflare passes differed by more than 10%/);
    expect(repeatNote(result, 'upload')).toMatch(/No usable base/);
  });
  it('recognizes agreement at exactly 10%, and a matching third pass', () => {
    expect(repeatNote(run([trace(1, 100), trace(2, 90)]), 'download')).toBeNull();
    expect(repeatNote(run([trace(1, 100), trace(2, 60), trace(3, 95)]), 'download')).toBeNull();
    expect(repeatNote(run([trace(1, 100), trace(2, 0)]), 'download')).toMatch(/positive/);
  });
  it('does not compare unrelated routes or duplicate passes', () => {
    for (const other of [trace(2, 10, 'b'), trace(1, 10)])
      expect(repeatNote(run([trace(1, 100), other]), 'download')).toMatch(/Needs two/);
  });
  it('distinguishes failed samples and skipped checks from disagreement', () => {
    const first = trace(1, 100);
    const second = { ...trace(2, 120), points: [] };
    expect(repeatNote(run([first, second]), 'download')).toMatch(/usable rate/);
    const result = run([first]);
    result.jobs = [
      {
        direction: 'download',
        provider: 'cloudflare',
        purpose: 'confirm',
        pass: 2,
        durationMs: 8000,
        reason: 'Insufficient data',
      },
    ];
    expect(repeatNote(result, 'download')).toMatch(/Too little data/);
    result.stopReason = 'cancelled';
    expect(repeatNote(result, 'download')).toMatch(/stopped/);
    expect(passReading({ ...first, purpose: undefined })).toBeNull();
    result.download.contributors = undefined;
    expect(repeatNote(result, 'download')).toBeNull();
  });
});
