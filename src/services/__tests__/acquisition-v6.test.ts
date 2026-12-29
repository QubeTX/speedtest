import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { RunBudget } from '../acquisition-v5';
import { Allowance, collect, nextUpload, previewMbps, validRange } from '../v6/collect';
import { V6Provider } from '../v6/engine';
import { measure, type Job } from '../v6/score';

let run: RunBudget;
const job: Job = { provider: 'cloudflare', direction: 'upload', durationMs: 10000, purpose: 'base', pass: 1 };
const target = {
  machine: 'example.test',
  download: 'https://example.test/file',
  upload: 'https://example.test/upload',
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  run = new RunBudget(500000000, 90000);
});
afterEach(() => {
  run.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('live throughput preview', () => {
  it('smooths a constant 20 Mbps delivered in one-second batches, without changing raw samples', () => {
    const points = Array.from({ length: 21 }, (_, i) => ({ t: 500 * i, bytes: Math.floor(i / 2) * 2500000 }));
    for (let i = 5; i <= points.length; i++) expect(previewMbps(points.slice(0, i))).toBe(20);
    expect(points[5].bytes).toBe(points[4].bytes);
    expect(points[6].bytes - points[5].bytes).toBe(2500000);
  });
  it('uses elapsed time, includes stalls and does not turn a short final flush into a peak', () => {
    const points = [
      { t: 0, bytes: 0 },
      { t: 1000, bytes: 1000000 },
      { t: 2500, bytes: 1000000 },
    ];
    expect(previewMbps(points)).toBe(2);
    expect(previewMbps([...points, { t: 2501, bytes: 1016384 }])).toBeCloseTo(2.061536);
    expect(
      previewMbps([
        { t: 0, bytes: 0 },
        { t: 1, bytes: 16384 },
      ]),
    ).toBeNull();
    expect(previewMbps([...points, { t: 3200, bytes: 1000000 }])).toBe(0);
  });
  it('never bridges invalid receiver reports or a new transfer', () => {
    const points = [
      { t: 0, bytes: 0 },
      { t: 500, bytes: 1e6, valid: false },
      { t: 1000, bytes: 5e6 },
    ];
    expect(previewMbps(points.slice(0, 2))).toBeNull();
    expect(previewMbps(points)).toBeNull();
    expect(previewMbps([...points, { t: 1500, bytes: 5.5e6 }])).toBe(8);
    expect(previewMbps([{ t: 0, bytes: 0 }])).toBeNull();
  });
});

describe('Quick data allocation', () => {
  it.each([
    ['unavailable', 62_500_000],
    ['rate-limited', 62_500_000],
    ['available', 31_250_000],
  ] as const)(
    'reserves data only for a usable later download when Clouvider is %s',
    async (alternate, firstUpload) => {
      vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
      vi.stubGlobal('window', new EventTarget());
      vi.stubGlobal('navigator', {});
      vi.spyOn(Math, 'random').mockReturnValue(0.75); // Cloudflare first
      const chunk = new Uint8Array(8_000_000);
      let offered = 0;
      vi.stubGlobal('fetch', async (input: URL | string, init: RequestInit) => {
        const url = new URL(input);
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (init.method === 'HEAD')
          return new Response(null, { status: alternate === 'unavailable' ? 503 : 200 });
        if (url.hostname.endsWith('.clouvider.net') && alternate === 'rate-limited')
          return new Response(null, { status: 429 });
        if (init.method === 'POST') {
          offered += (init.body as Uint8Array).byteLength;
          return new Response(null, { status: 204 });
        }
        const n = Number(url.searchParams.get('bytes')) || Number(url.searchParams.get('ckSize')) * 1048576;
        if (!n) return new Response(null);
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(chunk.subarray(0, n));
              controller.close();
            },
          }),
          { headers: { 'Content-Length': String(n) } },
        );
      });
      const pending = new V6Provider({ maxBytes: 250_000_000, consent: false }).start(() => {});
      await vi.advanceTimersByTimeAsync(10_000);
      const record = (await pending).v6!;
      const [down, up] = record.traces;
      expect(down.points[down.points.length - 1].bytes).toBe(187_500_000);
      expect(up.offeredBytes).toBe(firstUpload);
      expect(up.points[up.points.length - 1].bytes).toBe(firstUpload);
      expect(record.traces).toHaveLength(alternate === 'available' ? 4 : 2);
      expect(offered).toBe(record.traces.reduce((sum, trace) => sum + trace.offeredBytes, 0));
      expect(record.budgetBytes).toBe(250_000_000);
      expect(record.bytesTransferred).toBe(250_000_000);
      expect(record.stopReason).toBe('byte-limit');
      expect(record.download.sustainedMbps).toBeNull();
      expect(record.upload.sustainedMbps).toBeNull();
    },
  );
});

describe('HTTP accounting', () => {
  it('grows at a 300ms response floor but bounds growth, shrinkage and payload', () => {
    expect(nextUpload(8192, 305, 300)).toBe(16384);
    expect(nextUpload(8192, 10000, 1)).toBe(1024);
    expect(nextUpload(8e6, 100, 90)).toBe(8e6);
  });
  it.each([
    [119, 2],
    [120, 4],
  ])('starts the expected HTTP lanes for a %s ms warmed delay', async (delay, expected) => {
    vi.stubGlobal(
      'fetch',
      async (_: unknown, options: RequestInit) =>
        new Promise((_, reject) =>
          options.signal!.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
    );
    const pending = collect(job, target, new Allowance(run, 200000), () => {}, delay, new Uint8Array(32768));
    await vi.advanceTimersByTimeAsync(301);
    run.stop('cancelled');
    const trace = await pending;
    expect(trace.streams).toBe(expected);
    expect(trace.confirmedLanes).toBe(0);
    expect(trace.stopReason).toBe('cancelled');
    expect(measure(trace).mbps).toBeNull();
  });
  it('distinguishes ignored, hidden and malformed Content-Range', () => {
    for (const [status, header, accepted] of [
      [200, 'bytes 0-99/100', false],
      [206, 'bytes 1-100/101', false],
      [206, 'bytes 0-99/100', true],
      [206, '', true],
    ] as const)
      expect(
        validRange(
          new Response(null, { status, headers: { 'Content-Range': header, 'Content-Length': '100' } }),
          100,
        ),
      ).toBe(accepted);
    expect(validRange(new Response(null, { status: 206 }), 100)).toBe(false);
  });
  it('does not reuse reserved bytes or discard the final exact-limit confirmation', async () => {
    const q = new Allowance(run, 16000);
    expect(q.take(8192)).toBe(8192);
    expect(q.take(8192)).toBe(7808);
    expect(q.left).toBe(0);
    q.release(16000);
    vi.stubGlobal('fetch', async () => {
      await new Promise((r) => setTimeout(r, 300));
      return new Response(null, { status: 204 });
    });
    const pending = collect(job, target, q, () => {}, 300, new Uint8Array(8192));
    expect(run.used).toBe(16000);
    expect(run.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    const trace = await pending;
    expect(trace.points[trace.points.length - 1].bytes).toBe(16000);
    expect(trace.stopReason).toBe('byte-limit');
    expect(trace.confirmedLanes).toBe(2);
    expect(measure(trace).mbps).toBeNull();
  });
  it.each([429, 500, 202, 200])('rejects an error or document returned by a POST (%s)', async (status) => {
    vi.stubGlobal(
      'fetch',
      async () => new Response('<html>Error</html>', { status, headers: { 'content-type': 'text/html' } }),
    );
    const t = await collect(job, target, new Allowance(run, 16384), () => {}, 0, new Uint8Array(8192));
    expect(t.stopReason).toBe('failed');
    expect(t.confirmedLanes).toBe(0);
    expect(t.offeredBytes).toBe(16384);
    expect(measure(t).mbps).toBeNull();
  });
  it('keeps Clouvider POST bodies within the verified 4 MiB ceiling', async () => {
    const sizes: number[] = [];
    vi.stubGlobal('fetch', async (_: unknown, options: RequestInit) => {
      sizes.push((options.body as Uint8Array).length);
      await new Promise((resolve) => setTimeout(resolve, 5));
      return new Response(null, { status: 200 });
    });
    const task = collect(
      { ...job, provider: 'librespeed' },
      target,
      new Allowance(run, 50e6),
      () => {},
      5,
      new Uint8Array(8e6),
    );
    await vi.advanceTimersByTimeAsync(500);
    const trace = await task;
    expect(Math.max(...sizes)).toBe(4194304);
    expect(trace.offeredBytes).toBe(50e6);
    expect(trace.points[trace.points.length - 1].bytes).toBe(50e6);
  });
  it('rejects a truncated HTTP body even after receiving some data', async () => {
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array(999)));
    const q = new Allowance(run, 2e6);
    const t = await collect({ ...job, direction: 'download' }, target, q, () => {}, 0);
    expect(t.reason).toBe('Truncated response');
    expect(measure(t).mbps).toBeNull();
    expect(q.left + run.used).toBe(2e6);
  });
});
class Socket {
  static OPEN = 1;
  static all: Socket[] = [];
  bufferedAmount = 0;
  readyState = 1;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  constructor() {
    Socket.all.push(this);
  }
  send(data: Uint8Array) {
    this.bufferedAmount += data.length;
  }
  close = vi.fn();
  message(bytes: number, time: number) {
    this.onmessage?.({ data: JSON.stringify({ Application: { BytesReceived: bytes }, ElapsedTime: time }) });
  }
}
describe('M-Lab lane evidence without live traffic', () => {
  function start() {
    Socket.all = [];
    vi.stubGlobal('WebSocket', Socket);
    const pending = collect(
      { ...job, provider: 'msak' },
      { ...target, upload: 'wss://example.test/send?token=sensitive' },
      new Allowance(run, 1e8),
      () => {},
      0,
      new Uint8Array(1048576),
    );
    Socket.all.forEach((s) => s.onopen?.());
    return pending;
  }
  it('requires receiver reports for every stream', async () => {
    const pending = start();
    Socket.all[0].message(100, 10);
    await vi.advanceTimersByTimeAsync(10000);
    const t = await pending;
    expect(t.endpoint).toBe('wss://example.test');
    expect(t.confirmedLanes).toBe(1);
    expect(measure(t).mbps).toBeNull();
    expect(run.sockets.size).toBe(0);
  });
  it('ignores duplicate timestamps and rejects stale reports', async () => {
    const pending = start();
    Socket.all.forEach((s) => s.message(100, 1));
    await vi.advanceTimersByTimeAsync(9800);
    Socket.all.forEach((s) => s.message(100, 1));
    await vi.advanceTimersByTimeAsync(200);
    const t = await pending;
    expect(t.reportAgeMs).toBe(10000);
    expect(measure(t).mbps).toBeNull();
  });
  it('does not bridge a reporting gap even when transfers recover', async () => {
    const pending = start();
    for (const time of [1, 8, 9, 10]) {
      await vi.advanceTimersByTimeAsync(time * 1000 - performance.now() - 1);
      Socket.all.forEach((s) => s.message(100 * time, time));
    }
    await vi.advanceTimersByTimeAsync(1);
    expect(measure(await pending).mbps).toBeNull();
  });
  it('attributes a confirmed stall to the connection', async () => {
    const pending = start();
    for (let i = 1; i <= 10; i++) {
      Socket.all.forEach((s) => s.message(100, i));
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(measure(await pending).mbps).toBe(0);
  });
  it.each([
    [50, 2],
    [120, 0],
    [3e6, 2],
  ])('rejects a reset, reversed clock or impossible server total', async (bytes, time) => {
    const pending = start();
    Socket.all[0].message(100, 1);
    Socket.all[0].message(bytes, time);
    expect((await pending).reason).toBe('Invalid server counters');
    expect(run.sockets.size).toBe(0);
  });
});
