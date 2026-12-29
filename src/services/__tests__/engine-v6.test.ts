import { describe, it, vi, expect, afterEach, beforeEach } from 'vitest';
import type { Job, Trace } from '../v6/score';
import type { SpeedTestProgress } from '../../types/speedtest';
import { V6Provider } from '../v6/engine';
import { readResult } from '../../presentation/readings';
import { formatV6Result } from '../v6/report';

const mock = vi.hoisted(() => ({
  locate: vi.fn(),
  calls: [] as Job[],
  failed: false,
  startMs: 0,
  exhaustAfter: 0,
  adjust: null as null | ((trace: Trace) => void),
  hook: null as null | (() => void),
}));
vi.mock('../acquisition-v5', async (load) => {
  const real = await load<typeof import('../acquisition-v5')>();
  return {
    ...real,
    locateMlab: mock.locate,
    locateSupplementary: async (p: string) => ({
      machine: p,
      download: 'https://' + p + '.example/file',
      upload: p === 'librespeed' ? 'https://librespeed.example/up' : undefined,
    }),
  };
});
vi.mock('../v6/collect', async (load) => {
  const real = await load<typeof import('../v6/collect')>();
  return {
    ...real,
    makePayload: () => new Uint8Array(1),
    collect: async (job: Job, _target: unknown, allowance: import('../v6/collect').Allowance) => {
      if (mock.startMs) {
        if (!mock.calls.length) await new Promise((r) => setTimeout(r, mock.startMs - performance.now()));
        await new Promise((r) => setTimeout(r, job.durationMs));
      }
      mock.calls.push(job);
      const speed = job.provider === 'ndt7' ? 900 : job.provider === 'msak' ? 40 : 20;
      const fail = mock.failed && job.provider === 'msak' && job.direction === 'upload';
      const socket = ['msak', 'ndt7'].includes(job.provider);
      const trace: Trace = {
        ...job,
        route: job.provider,
        streams: 2,
        confirmedLanes: 2,
        transport: socket ? 'websocket' : 'https',
        endpoint: 'https://example.test',
        accounting:
          job.direction === 'download' ? 'received' : socket ? 'server-received' : 'completed-request',
        stopReason: fail ? 'failed' : 'complete',
        warmupMs: 2000,
        offeredBytes: 0,
        maxGapMs: 500,
        points: Array.from({ length: 21 }, (_, i) => ({ t: 500 * i, bytes: speed * i * 62500 })),
      };
      mock.adjust?.(trace);
      if (mock.calls.length === mock.exhaustAfter) allowance.charge(allowance.left, 0);
      mock.hook?.();
      return trace;
    },
  };
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('fetch', async () => {
    await new Promise((r) => setTimeout(r, 10));
    return new Response(null);
  });
  mock.calls = [];
  mock.failed = false;
  mock.startMs = 0;
  mock.exhaustAfter = 0;
  mock.adjust = null;
  mock.hook = null;
  mock.locate.mockReset().mockImplementation(async (key: string) => ({
    machine: key,
    download: 'wss://example.test/download',
    upload: 'wss://example.test/upload',
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
async function exercise(options: ConstructorParameters<typeof V6Provider>[0] = {}) {
  const events: SpeedTestProgress[] = [];
  const pending = new V6Provider(options).start((p) => events.push(p));
  await vi.runAllTimersAsync();
  const result = await pending;
  expect(vi.getTimerCount()).toBe(0);
  expect(events[events.length - 1].runData?.confirmedBytes).toBe(result.v6?.bytesTransferred);
  return { events, result, r: result.v6! };
}
describe('v6 orchestration and report', () => {
  it('uses two web networks and no M-Lab discovery by default', async () => {
    const { events, r, result } = await exercise();
    expect(mock.locate).not.toHaveBeenCalled();
    expect(r.consent).toBe(false);
    expect(r.jobs).toHaveLength(6);
    expect(r.download.contributors).toHaveLength(2);
    expect(r.jobs.filter((j) => j.purpose === 'confirm')).toHaveLength(2);
    expect(r.latency).toMatchObject({ ping: 10, jitter: 0 });
    expect(events.filter((e) => e.phase === 'download').map((e) => e.step?.runId)).toEqual([
      r.runId,
      r.runId,
      r.runId,
    ]);
    expect(formatV6Result(result)).toContain('Download 20.00 Mbps');
    expect(result.v6).toBe(result.measurement);
    expect(result.packetLoss).toBeNull();
  });
  it('replaces missed idle probes without relaxing the jitter threshold', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async () => new Response(null, { status: ++calls === 7 ? 503 : 200 }));
    const { r } = await exercise();
    expect(r.latency.references.map((ref) => ref.idle.count)).toEqual([20, 20]);
    expect(r.latency.failures).toBe(1);
    expect(r.latency.jitter).toBe(0);
  });
  it('bounds repeated failures and leaves missing readings null', async () => {
    const fetch = vi.fn(async () => {
      throw new Error('offline');
    });
    vi.stubGlobal('fetch', fetch);
    mock.adjust = (t) => Object.assign(t, { stopReason: 'failed', reason: 'Transfer failed' });
    const { r } = await exercise();
    expect(fetch).toHaveBeenCalledTimes(8);
    expect(r.jobs).toHaveLength(6);
    expect(r.stopReason).toBe('failed');
    expect(r.download.sustainedMbps).toBeNull();
    expect(r.upload.sustainedMbps).toBeNull();
    expect(r.latency.ping).toBeNull();
  });
  it('recovers only the missing direction, with a distinct confirmation pass', async () => {
    mock.adjust = (t) => {
      if (t.direction === 'upload' && t.pass === 1)
        Object.assign(t, { stopReason: 'failed', reason: 'HTTP 503' });
    };
    const { r } = await exercise();
    expect(r.jobs.filter((j) => j.direction === 'upload').map((j) => j.pass)).toEqual([1, 1, 2, 3]);
    expect(r.jobs.filter((j) => j.direction === 'download').map((j) => j.pass)).toEqual([1, 1, 2]);
    expect(r.upload.ceilingMbps).toBe(20);
  });
  it('replans a new discrepancy after a check and prioritizes both routes over unrelated rankings', async () => {
    mock.adjust = (t) => {
      if (t.direction === 'download' && t.pass === 2) t.points.forEach((p) => (p.bytes *= 2));
    };
    const { r } = await exercise();
    expect(r.jobs.slice(4).map((j) => [j.direction, j.pass])).toEqual([
      ['download', 2],
      ['download', 2],
      ['download', 3],
      ['download', 3],
      ['upload', 2],
    ]);
    expect(r.download.fastest?.runs).toEqual([20, 40, 20]);
    expect(r.download.ceilingMbps).toBe(20);
    expect(r.download.sustainedMbps).toBe(20);
  });
  // Only the original Cloudflare passes were recorded. An absent recording
  // fails closed. Explicit counterfactuals below exercise both possible paths.
  function replayQuick(cloudflare?: number) {
    mock.startMs = 8139;
    mock.adjust = (t) => {
      const down = t.direction === 'download';
      const cf = t.provider === 'cloudflare';
      if (cf && t.pass > 1 && cloudflare === undefined) {
        Object.assign(t, { stopReason: 'failed', reason: 'No recorded recheck' });
        return;
      }
      const [bytes, ms] = cf
        ? t.pass > 1
          ? [Math.round((down ? cloudflare! : 5.07) * 750000), 6000]
          : down
            ? [1682411, 7998.9]
            : [5072844, 8005]
        : (down
            ? [
                [3401728, 8000.7],
                [88080384, 6002.5],
                [104071168, 5994.6],
              ]
            : [
                [95903744, 8000.5],
                [84934656, 6002.8],
                [79167488, 5998.3],
              ])[t.pass - 1];
      const count = t.pass === 1 ? 16 : 12;
      t.points = Array.from({ length: count + 1 }, (_, i) => ({
        t: 2000 + (ms * i) / count,
        bytes: Math.floor((bytes * i) / count),
      }));
      t.points.unshift({ t: 0, bytes: 0 });
    };
  }
  it('requests both missing Cloudflare checks and marks the recorded-only replay provisional', async () => {
    replayQuick();
    const { r, result } = await exercise({ consent: true });
    expect(r.jobs.slice(4, 8).map((j) => [j.provider, j.direction, j.pass])).toEqual([
      ['cloudflare', 'download', 2],
      ['msak', 'download', 2],
      ['cloudflare', 'upload', 2],
      ['msak', 'upload', 2],
    ]);
    expect(r.download.contributors.map((c) => c.weight)).toEqual([0.5, 0.5]);
    expect(r.download.contributors.map((c) => c.verified)).toEqual([false, true]);
    expect(r.download.sustainedMbps).toBeCloseTo(59.54);
    expect(r.upload.sustainedMbps).toBeCloseTo(50.48);
    expect(r.download.ceilingMbps).toBeNull();
    expect(r.download.qualification).toBe('provisional');
    expect(r.upload.qualification).toBe('provisional');
    expect(readResult(result)?.variation).toMatch(/provisional/i);
    expect(formatV6Result(result)).toContain('Download 59.54 Mbps (provisional)');
    expect(formatV6Result(result)).toContain('Median of 3.40 Mbps / 117.39 Mbps / 138.89 Mbps');
    expect(r.elapsedMs).toBeLessThanOrEqual(90000);
  });
  it('keeps both votes when the slow path repeats and the fast path needs a third pass', async () => {
    replayQuick(1.68);
    const { r } = await exercise({ consent: true });
    expect(r.download.contributors.every((c) => c.verified)).toBe(true);
    expect(r.download.qualification).toBe('measured');
    expect(r.download.variable).toBe(true);
    expect(r.download.sustainedMbps).toBeCloseTo(59.54);
    expect(r.download.fastest?.provider).toBe('cloudflare');
    expect(r.jobs.filter((j) => j.pass === 3 && !j.reason).map((j) => j.provider)).toEqual(['msak']);
    expect(r.jobs[r.jobs.length - 1].reason).toBe('Insufficient time');
    expect(r.elapsedMs).toBeLessThanOrEqual(90000);
  });
  it('keeps an unresolved direction provisional when only one of two tie-breaks fits', async () => {
    replayQuick(120);
    const { r } = await exercise({ consent: true });
    expect(r.download.qualification).toBe('provisional');
    expect(r.download.contributors.filter((c) => c.verified)).toHaveLength(1);
    expect(r.jobs.some((j) => j.direction === 'download' && j.reason === 'Insufficient time')).toBe(true);
    expect(r.elapsedMs).toBeLessThanOrEqual(90000);
  });
  it('keeps both observed rates provisional when the data budget runs out after the first recheck', async () => {
    mock.exhaustAfter = 5;
    const { r, result } = await exercise({ consent: true, maxBytes: 250_000_000 });
    expect(r.stopReason).toBe('byte-limit');
    expect(r.budgetBytes).toBe(250_000_000);
    expect(r.traces).toHaveLength(5);
    expect(r.download.contributors.map((c) => c.verified)).toEqual([true, false]);
    expect(r.download.qualification).toBe('provisional');
    expect(r.upload.qualification).toBe('provisional');
    expect(readResult(result)?.status).toBe('Data limit reached');
    expect(readResult(result)?.variation).toContain('provisional');
  });
  it('does not retry a rate limited provider or allow a peer to verify its rate', async () => {
    mock.adjust = (t) => {
      if (t.provider === 'cloudflare' && t.purpose === 'confirm')
        Object.assign(t, { stopReason: 'failed', reason: 'HTTP 429' });
    };
    const { r } = await exercise({ consent: true });
    expect(mock.calls.filter((j) => j.provider === 'cloudflare' && j.purpose === 'confirm')).toHaveLength(1);
    expect(r.download.qualification).toBe('provisional');
    expect(r.upload.qualification).toBe('provisional');
  });
  it('never promotes a spike when all three passes disagree', async () => {
    mock.adjust = (t) => t.points.forEach((p) => (p.bytes *= t.pass));
    const { r } = await exercise();
    expect(r.jobs).toHaveLength(12);
    expect(new Set(r.jobs.map((j) => [j.provider, j.direction, j.pass].join('/'))).size).toBe(12);
    expect(r.download.qualification).toBe('provisional');
    expect(r.download.ceilingMbps).toBeNull();
    expect(r.upload.ceilingMbps).toBeNull();
  });
  it('rechecks consent before discovery and never starts a revoked provider', async () => {
    await exercise({ profile: 'full', consent: true, consentActive: () => false });
    expect(mock.locate).not.toHaveBeenCalled();
    expect(mock.calls.some((j) => j.provider === 'msak' || j.provider === 'ndt7')).toBe(false);
  });
  it('uses independent base networks and isolates NDT7 in Deep', async () => {
    const { r } = await exercise({ profile: 'full', consent: true });
    expect(mock.locate.mock.calls.map((c) => c[0])).toEqual(['msak', 'ndt7']);
    expect(r.download.contributors).toHaveLength(6);
    expect(r.upload.contributors).toHaveLength(3);
    expect(r.upload.sustainedMbps).toBeCloseTo(80 / 3);
    expect(r.download.ceilingMbps).toBe(40);
    expect(r.jobs.filter((j) => j.purpose === 'diagnostic')).toHaveLength(2);
    expect(r.jobs.filter((j) => j.purpose === 'confirm')).toHaveLength(0);
  });
  it('honors HTTP rate limits during probe warm-up', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 429 }));
    vi.stubGlobal('fetch', fetch);
    const { r } = await exercise();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(mock.calls).toHaveLength(0);
    expect(r.latency.ping).toBeNull();
    expect(r.download.sustainedMbps).toBeNull();
  });
  it('suppresses all further M-Lab requests after a rate limit', async () => {
    mock.locate.mockRejectedValueOnce(new Error('HTTP 429'));
    const { result } = await exercise({ profile: 'full', consent: true });
    expect(mock.locate).toHaveBeenCalledOnce();
    expect(result.warnings).toContain('M-Lab: HTTP 429');
  });
  it('replaces only a failed Quick direction when an alternate is available', async () => {
    mock.failed = true;
    const { r } = await exercise({ consent: true });
    expect(r.primaryProviders.download).toContain('msak');
    expect(r.primaryProviders.upload).toContain('librespeed');
    expect(r.upload.sustainedMbps).toBe(20);
    expect(r.download.sustainedMbps).toBe(30);
  });
  it.each([
    ['pagehide', 'background'],
    ['offline', 'network-change'],
  ])('stops on %s with preserved partial readings', async (event, reason) => {
    mock.hook = () => window.dispatchEvent(new Event(event));
    const { r, result } = await exercise();
    expect(r.stopReason).toBe(reason);
    expect(r.jobs).toHaveLength(1);
    expect(r.download.sustainedMbps).toBe(20);
    expect(r.upload.sustainedMbps).toBeNull();
    expect(formatV6Result(result)).toContain('Upload Unavailable');
  });
  it('does not contact any service from an already hidden page', async () => {
    Object.assign(document, { hidden: true });
    const { r } = await exercise({ consent: true });
    expect(mock.locate).not.toHaveBeenCalled();
    expect(mock.calls).toHaveLength(0);
    expect(r.stopReason).toBe('background');
    expect(r.latency.ping).toBeNull();
  });
});
