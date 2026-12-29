// Copyright (c) 2026 QubeTX - ES Development LLC. All rights reserved.
import { newProbes, type Phase } from './score';

export function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
  });
}

/** Measure elapsed HTTP time on a single reference. Never pool raw RTTs across hosts. */
export class Reference {
  readonly record;
  rateLimited = false;
  constructor(readonly url: string) {
    this.record = newProbes(new URL(url).hostname);
  }

  async sample(kind: Phase, signal: AbortSignal, warmup = false) {
    if (signal.aborted || this.rateLimited) return;
    const url = new URL(this.url);
    url.searchParams.set('sqx', Math.random().toString(36).slice(2));
    const request = new AbortController();
    const stop = () => request.abort();
    const timer = setTimeout(stop, 1500);
    signal.addEventListener('abort', stop, { once: true });
    try {
      const start = performance.now();
      const response = await fetch(url, {
        signal: request.signal,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
      });
      if (response.status === 429) this.rateLimited = true;
      if (!response.ok || Number(response.headers.get('content-length')) > 1024) throw new Error('Bad probe');
      const body = await response.arrayBuffer();
      const ms = performance.now() - start;
      if (body.byteLength > 1024) throw new Error('Bad probe');
      if (!signal.aborted && !warmup) this.record.samples[kind].push(ms);
    } catch {
      if (!signal.aborted && !warmup) this.record.failures[kind]++;
      stop();
    } finally {
      if (!signal.aborted && !warmup) this.record.attempts[kind]++;
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
    }
  }
}

export async function idleProbes(refs: Reference[], n: number, signal: AbortSignal, update: () => void) {
  const owner = new AbortController(),
    stop = () => owner.abort();
  const timer = setTimeout(stop, n === 20 ? 7500 : 15000);
  signal.addEventListener('abort', stop, { once: true });
  try {
    if (signal.aborted) return;
    await Promise.all(
      refs.map(async (ref, i) => {
        await delay(i * 40, owner.signal);
        await ref.sample('idle', owner.signal, true);
        for (let k = 0; k < n && !ref.rateLimited && !owner.signal.aborted; k++) {
          await ref.sample('idle', owner.signal);
          if (!owner.signal.aborted) update();
          if (ref.record.failures.idle >= 3 && !ref.record.samples.idle.length) break;
          if (k + 1 < n) await delay(65, owner.signal);
        }
      }),
    );
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    stop();
  }
}
export async function loadProbes(refs: Reference[], kind: 'download' | 'upload', signal: AbortSignal) {
  // Let the transfer ramp up. Each reference has at most one request in flight.
  await Promise.all(
    refs
      .filter((r) => r.record.samples.idle.length >= 5)
      .map(async (ref, i) => {
        await delay(2000 + i * 250, signal);
        while (!ref.rateLimited && !signal.aborted) {
          await ref.sample(kind, signal);
          await delay(500, signal);
        }
      }),
  );
}
