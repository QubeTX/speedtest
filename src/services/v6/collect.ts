// Copyright (c) 2026 QubeTX - ES Development LLC. All rights reserved.
import { RunBudget } from '../acquisition-v5';
import type { StopReason } from '../measurement-v5';
import contract from './contract.json';
import type { Job, Trace } from './score';

export interface Target {
  machine: string;
  download: string;
  upload?: string;
  probe?: string;
}

/** One transfer owns both lanes. Upload reservations are charged at dispatch,
 * but reaching a quota never aborts the response to a POST already sent. */
export class Allowance {
  private pending = 0;
  private readonly end: number;
  constructor(
    readonly run: RunBudget,
    limit: number,
  ) {
    this.end = Math.min(run.limit, run.used + Math.floor(limit));
  }
  get left() {
    return Math.max(0, this.end - this.pending - this.run.used);
  }
  get spent() {
    return this.run.used >= this.end;
  }
  take(desired: number) {
    const n = this.run.signal.aborted ? 0 : Math.min(desired, this.left);
    this.pending += n;
    return n;
  }
  release(n: number) {
    this.pending -= n;
  }
  charge(n: number, reserved = n) {
    this.pending -= reserved;
    this.run.used += n;
  }
}

// The wait for an acknowledgement sets a floor on request time. This estimate
// is only for sizing the next body. It never changes the elapsed time in a score.
export function nextUpload(bytes: number, elapsed: number, floorMs: number, lanes = 2) {
  const latency = Math.min(floorMs, 600);
  const target = Math.max(250, Math.min(1000, latency * (lanes >= 4 ? 1.35 : 3)));
  return Math.max(
    1024,
    Math.round(
      Math.min(contract.maxRequestBytes, bytes * 2, (bytes * target) / Math.max(1, elapsed - latency)),
    ),
  );
}

export function validRange(response: Response, n: number) {
  if (response.status !== 206) return false;
  const header = response.headers.get('content-range');
  // Some cross-origin servers do not expose Content-Range. Require the
  // exact contracted length in that case, plus the final byte count.
  if (!header) return response.headers.get('content-length') === String(n);
  const parsed = /^bytes 0-(\d+)\/(\d+|\*)$/i.exec(header);
  return !!parsed && Number(parsed[1]) + 1 === n && (parsed[2] === '*' || Number(parsed[2]) >= n);
}

export function makePayload(size: number) {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 65536) crypto.getRandomValues(bytes.subarray(i, i + 65536));
  return bytes;
}

// Presentation only. Weight by elapsed time, including stalls, and prorate
// the oldest interval when the window cuts through it. Never bridge a gap.
export function previewMbps(points: Trace['points']) {
  let ms = 0,
    bytes = 0;
  const windowMs = 2000;
  for (let i = points.length - 1; i > 0 && ms < windowMs; i--) {
    const end = points[i],
      start = points[i - 1];
    const duration = end.t - start.t;
    if (end.valid === false || start.valid === false || duration <= 0 || end.bytes < start.bytes) break;
    const overlap = Math.min(duration, windowMs - ms);
    bytes += (end.bytes - start.bytes) * (overlap / duration);
    ms += overlap;
  }
  // A final timer flush can be just a few milliseconds after the last tick.
  return ms >= contract.sampleMs / 2 ? (bytes * 0.008) / ms : null;
}

export async function collect(
  job: Job,
  target: Target,
  quota: Allowance,
  live: (rate: number | null, progress: number, bytes: number) => void,
  baselineMs: number,
  payload?: Uint8Array,
  lanes?: number,
): Promise<Trace> {
  const { provider, direction, pass, purpose, durationMs } = job;
  const isUpload = direction === 'upload',
    ws = provider === 'msak' || provider === 'ndt7';
  const endpoint = target[direction];
  if (!endpoint) throw new Error('Unsupported direction');
  const streams =
    provider === 'ndt7'
      ? 1
      : (lanes ??
        (isUpload && !ws && baselineMs >= contract.parallelUploadThresholdMs && quota.left >= 131072
          ? 4
          : 2));
  const data = isUpload ? (payload ?? makePayload(contract.maxRequestBytes)) : undefined;
  const trace: Trace = {
    provider,
    direction,
    pass,
    purpose,
    route: target.machine,
    endpoint: new URL(endpoint).origin,
    transport: ws ? 'websocket' : 'https',
    streams,
    warmupMs: contract.warmupMs,
    accounting: !isUpload ? 'received' : ws ? 'server-received' : 'completed-request',
    stopReason: 'complete',
    points: [{ t: 0, bytes: 0 }],
    confirmedLanes: 0,
    offeredBytes: 0,
    maxGapMs: 0,
  };
  const controller = new AbortController(),
    { signal } = controller;
  const start = performance.now(),
    run = quota.run;
  const confirmed = Array<number>(streams).fill(0),
    reports = Array<number>(streams).fill(-1);
  const report = (i: number, total: number) => {
    if (reports[i] < 0) trace.confirmedLanes++;
    reports[i] = performance.now();
    confirmed[i] = total;
  };
  let failure: string | undefined;
  const stop = () => controller.abort();
  const fail = (message: string) => {
    if (signal.aborted) return;
    failure = message;
    stop();
  };
  const tick = () => {
    const t = performance.now() - start,
      prev = trace.points[trace.points.length - 1];
    const dt = t - prev.t;
    if (dt <= 0) return;
    const bytes = confirmed.reduce((a, b) => a + b, 0);
    trace.maxGapMs = Math.max(trace.maxGapMs, dt);
    const stale =
      ws && isUpload && reports.some((at) => at < 0 || performance.now() - at > contract.maxReportAgeMs);
    trace.points.push(stale ? { t, bytes, valid: false } : { t, bytes });
    live(
      trace.confirmedLanes ? previewMbps(trace.points) : null,
      Math.min(100, (t / durationMs) * 100),
      bytes,
    );
  };
  const deadline = setTimeout(stop, durationMs),
    sampler = setInterval(tick, contract.sampleMs);
  run.signal.addEventListener('abort', stop, { once: true });
  if (run.signal.aborted) stop();

  async function httpLane(i: number) {
    let size = isUpload ? (streams >= 4 ? 32768 : 8192) : 1_000_000;
    if (isUpload && streams >= 4 && i) {
      // Spread the response boundaries across time. A synchronized group of
      // large acknowledgements can otherwise land just outside a sample window.
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', done);
          resolve();
        };
        const timer = setTimeout(done, i * Math.min(100, baselineMs / streams));
        signal.addEventListener('abort', done, { once: true });
        if (signal.aborted) done();
      });
    }
    let minElapsed = Infinity;
    const ranged = provider === 'cachefly' || provider === 'vultr';
    while (!signal.aborted) {
      const libre = provider === 'librespeed' && !isUpload;
      // A successful CORS probe does not establish the server's POST body limit.
      const desired = libre
        ? Math.max(1, Math.floor(size / 1048576)) * 1048576
        : provider === 'librespeed'
          ? Math.min(size, contract.clouviderUploadMaxBytes)
          : size;
      const n = quota.take(desired);
      if (!n) return;
      if (libre && n % 1048576 !== 0) {
        quota.release(n);
        return;
      }
      let outstanding = n;
      try {
        const url = new URL(endpoint!);
        url.searchParams.set('sqx', Math.random().toString(36).slice(2));
        if (libre) {
          url.searchParams.set('ckSize', String(n / 1048576));
          url.searchParams.set('cors', 'true');
        } else if (provider === 'fastcom')
          url.pathname = url.pathname.replace(/\/range\/\d+-\d+/, '/range/0-' + (n - 1));
        else if (!isUpload && !ranged) url.searchParams.set('bytes', String(n));
        const begin = performance.now();
        const pending = fetch(url, {
          method: isUpload ? 'POST' : 'GET',
          body: data?.subarray(0, n),
          headers: ranged ? { Range: 'bytes=0-' + (n - 1) } : undefined,
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'error',
          signal,
        });
        if (isUpload) {
          quota.charge(n);
          trace.offeredBytes += n;
          outstanding = 0;
        }
        const response = await pending;
        if (signal.aborted) return;
        if (!response.ok || response.redirected || response.type === 'opaque')
          return fail('HTTP ' + response.status);
        if (isUpload) {
          // Both supported HTTP collectors return a small response on completion.
          // Refuse unexpected large documents instead of counting a redirect or error page.
          if (response.status !== 200 && response.status !== 204) return fail('Unrecognized POST response');
          const html = response.headers.get('content-type')?.toLowerCase().includes('text/html');
          if (Number(response.headers.get('content-length')) > 4096)
            return fail('Unexpected upload response');
          const reader = response.body?.getReader();
          if (reader) {
            let count = 0;
            try {
              while (!signal.aborted) {
                const chunk = await reader.read();
                if (chunk.done) break;
                count += chunk.value.byteLength;
                if (count > 4096 || (html && count > 0)) return fail('Unexpected upload response');
              }
            } finally {
              await reader.cancel().catch(() => {});
            }
          } else if ((await response.arrayBuffer()).byteLength > 4096)
            return fail('Unexpected upload response');
          if (signal.aborted) return;
          report(i, confirmed[i] + n);
        } else {
          const length = response.headers.get('content-length'),
            encoding = response.headers.get('content-encoding');
          if (!ranged && response.status !== 200 && !(provider === 'fastcom' && validRange(response, n)))
            return fail('Unexpected download status');
          if (ranged && !validRange(response, n)) return fail('Unverified byte range');
          if (
            (length !== null && Number(length) !== n) ||
            (encoding && encoding !== 'identity') ||
            response.headers.get('content-type')?.includes('text/html')
          )
            return fail('Unexpected download response');
          const read = (count: number) => {
            quota.charge(count, Math.min(count, outstanding));
            if (count > outstanding) {
              outstanding = 0;
              fail('Oversized body');
              return;
            }
            outstanding -= count;
            if (count) report(i, confirmed[i] + count);
          };
          const reader = response.body?.getReader();
          if (reader) {
            try {
              while (!signal.aborted) {
                const chunk = await reader.read();
                if (chunk.done || signal.aborted) break;
                read(chunk.value.byteLength);
              }
            } finally {
              await reader.cancel().catch(() => {});
            }
          } else {
            if (length === null) return fail('Cannot bound download');
            const bytes = await response.arrayBuffer();
            if (!signal.aborted) read(bytes.byteLength);
          }
          if (signal.aborted) return;
          if (outstanding) return fail('Truncated response');
        }
        if (!trace.protocol) {
          const timing = performance.getEntriesByName?.(url.href, 'resource').slice(-1)[0] as
            | PerformanceResourceTiming
            | undefined;
          if (timing?.nextHopProtocol) trace.protocol = timing.nextHopProtocol;
        }
        const elapsed = Math.max(1, performance.now() - begin);
        minElapsed = Math.min(minElapsed, elapsed);
        size = isUpload
          ? nextUpload(n, elapsed, Math.min(baselineMs || minElapsed, minElapsed), streams)
          : Math.round(Math.max(64000, Math.min(contract.maxRequestBytes, n * 2, (n * 2000) / elapsed)));
      } catch {
        if (!signal.aborted) fail('Transfer failed');
      } finally {
        if (outstanding) quota.release(outstanding);
      }
    }
  }

  function socketLane(i: number) {
    return new Promise<void>((resolve) => {
      if (signal.aborted) return resolve();
      const url = new URL(endpoint!);
      url.searchParams.set('client_version', contract.version);
      if (provider === 'msak') url.searchParams.set('duration', String(Math.min(durationMs, 25000)));
      const socket = new WebSocket(
        url,
        provider === 'msak' ? 'net.measurementlab.throughput.v1' : 'net.measurementlab.ndt.v7',
      );
      socket.binaryType = 'arraybuffer';
      run.sockets.add(socket);
      let timer: ReturnType<typeof setTimeout> | undefined,
        finished = false,
        sent = 0,
        size = 8192,
        lastServerTime = -1;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        socket.onclose = socket.onmessage = socket.onerror = socket.onopen = null;
        try {
          socket.close();
        } catch {
          /* already closed */
        }
        run.sockets.delete(socket);
        resolve();
      };
      signal.addEventListener('abort', finish, { once: true });
      socket.onerror = () => fail('Socket error');
      socket.onclose = (e) => {
        if (!e.wasClean || performance.now() - start < durationMs - 1000) fail('Premature socket close');
        finish();
      };
      socket.onmessage = (e) => {
        if (signal.aborted || finished) return;
        if (typeof e.data !== 'string') {
          if (!isUpload && e.data instanceof ArrayBuffer) {
            const size = e.data.byteLength;
            if (size > 1 << 24) return fail('Oversized socket message');
            quota.charge(size, 0);
            if (size) report(i, confirmed[i] + size);
            if (quota.spent) stop();
          }
          return;
        }
        let msg;
        try {
          msg = JSON.parse(e.data);
        } catch {
          return;
        }
        const stats = provider === 'msak' ? msg?.Application : msg?.AppInfo;
        const total = provider === 'msak' ? stats?.BytesReceived : stats?.NumBytes;
        // MSAK puts time on the measurement, NDT7 on AppInfo.
        const t = provider === 'msak' ? msg?.ElapsedTime : stats?.ElapsedTime;
        if (isUpload && total !== undefined) {
          if (
            !Number.isSafeInteger(total) ||
            total < confirmed[i] ||
            total > sent ||
            (t !== undefined && (!Number.isFinite(t) || t < 0 || t < lastServerTime))
          )
            return fail('Invalid server counters');
          if (t !== undefined && t === lastServerTime) return;
          if (t !== undefined) lastServerTime = t;
          report(i, total);
          if (quota.left === 0 && confirmed[i] === sent) finish();
        }
        const rtt = msg?.TCPInfo?.MinRTT;
        if (Number.isFinite(rtt) && rtt > 0)
          trace.serverTcpMinRttMs = Math.min(trace.serverTcpMinRttMs ?? Infinity, rtt / 1000);
      };
      function send() {
        if (finished || signal.aborted || socket.readyState !== WebSocket.OPEN) return;
        for (let k = 0; k < 8 && socket.bufferedAmount < 2_000_000; k++) {
          const n = quota.take(size);
          if (!n) {
            if (sent === confirmed[i]) finish();
            return;
          }
          try {
            socket.send(data!.subarray(0, n));
          } catch {
            quota.release(n);
            return fail('Socket upload failed');
          }
          sent += n;
          trace.offeredBytes += n;
          quota.charge(n);
          if (size < 1048576 && sent >= 16 * size) size *= 2;
        }
        timer = setTimeout(send, 4);
      }
      socket.onopen = () => {
        if (isUpload) send();
      };
    });
  }

  try {
    await Promise.all(Array.from({ length: streams }, (_, i) => (ws ? socketLane(i) : httpLane(i))));
  } catch {
    fail('Could not start transfer');
  } finally {
    clearInterval(sampler);
    clearTimeout(deadline);
    run.signal.removeEventListener('abort', stop);
    tick();
    stop();
  }
  if (ws && isUpload && trace.confirmedLanes === streams)
    trace.reportAgeMs = performance.now() - Math.min(...reports);
  const reason: StopReason = failure
    ? 'failed'
    : run.signal.aborted
      ? run.reason
      : quota.spent
        ? 'byte-limit'
        : 'complete';
  trace.stopReason = reason;
  if (failure) trace.reason = failure;
  if (reason === 'background' || reason === 'network-change')
    trace.points[trace.points.length - 1].valid = false;
  return trace;
}
