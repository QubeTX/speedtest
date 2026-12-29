// Drive the real scheduler with repeatable receiver outcomes. Blood checks
// the observed decisions independently when invoked by npm run test:blood.
import { writeFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import type { Allowance } from '../v6/collect';
import { measure, type Job, type Trace } from '../v6/score';
import { V6Provider } from '../v6/engine';

const receiver = vi.hoisted(() => ({ collect: vi.fn(), alternate: true }));
vi.mock('../v6/collect', async (load) => ({
  ...(await load<typeof import('../v6/collect')>()),
  makePayload: () => new Uint8Array(1),
  collect: receiver.collect,
}));
vi.mock('../v6/probes', async (load) => ({
  ...(await load<typeof import('../v6/probes')>()),
  idleProbes: async () => {},
  loadProbes: async () => {},
  delay: async () => {},
}));
vi.mock('../acquisition-v5', async (load) => {
  const target = (machine: string) => ({
    machine,
    download: 'https://example.test/d',
    upload: ['msak', 'librespeed', 'ndt7'].includes(machine) ? 'https://example.test/u' : undefined,
  });
  return {
    ...(await load<typeof import('../acquisition-v5')>()),
    locateMlab: target,
    locateSupplementary: (key: string) => {
      if (key === 'librespeed' && !receiver.alternate) throw Error('Unavailable');
      return target(key);
    },
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  receiver.collect.mockReset();
});

const steady = 4096;
enum Reply {
  Steady,
  Fast,
  RateLimited,
}
type Decision = { label: string; upload: boolean; remaining: number; grant: number; next: number[] };

function reply(job: Job, quota: Allowance, outcome: Reply): Trace {
  const fast = outcome === Reply.Fast;
  const refused = outcome === Reply.RateLimited;
  const n = refused ? 0 : fast ? quota.left : steady;
  if (quota.take(n) !== n) throw Error('Fixture exceeds the available allowance');
  quota.charge(n);
  const socket = job.provider === 'msak' || job.provider === 'ndt7';
  const trace: Trace = {
    ...job,
    route: job.provider,
    endpoint: 'https://example.test',
    transport: socket ? 'websocket' : 'https',
    streams: 2,
    confirmedLanes: refused ? 0 : 2,
    accounting: job.direction === 'download' ? 'received' : socket ? 'server-received' : 'completed-request',
    stopReason: refused ? 'failed' : fast ? 'byte-limit' : 'complete',
    reason: refused ? 'HTTP 429' : undefined,
    warmupMs: 2000,
    offeredBytes: job.direction === 'upload' ? n : 0,
    maxGapMs: 500,
    points: Array.from({ length: 21 }, (_, i) => ({
      t: (fast ? 5 : 500) * i,
      bytes: Math.floor((n * i) / 20),
    })),
  };
  if ((measure(trace).mbps !== null) !== (outcome === Reply.Steady)) throw Error('Fixture score changed');
  return trace;
}

async function observe(limit: number) {
  const rows: Decision[] = [];
  const roots: number[] = [];
  function create() {
    return rows.push({ label: 'end', upload: false, remaining: 0, grant: 0, next: [] }) - 1;
  }
  async function replay(profile: 'fast' | 'full', consent: boolean, alternate: boolean, reverse: boolean) {
    receiver.alternate = alternate;
    vi.spyOn(Math, 'random').mockReturnValue(reverse ? 0.25 : 0.75);
    const name = [
      profile,
      consent ? 'opt-in' : 'no-mlab',
      alternate ? 'alternate' : 'no-alternate',
      reverse ? 'reverse' : 'forward',
    ].join('/');
    const root = create();
    roots.push(root);
    // Each new decision continues with a small transfer. Queue the same
    // prefix with each other reply, limiting Deep to two disruptions.
    const pending: Reply[][] = [[]];
    while (pending.length) {
      const script = pending.pop()!;
      let index = root;
      const prefix: Reply[] = [];
      receiver.collect.mockImplementation((job: Job, _: unknown, quota: Allowance) => {
        if (job.purpose !== 'base') return reply(job, quota, Reply.RateLimited);
        const row = rows[index];
        const choice = script[prefix.length] ?? Reply.Steady;
        const label = name + ' ' + job.provider + ' ' + job.direction + ' pass ' + job.pass;
        if (!row.next.length) {
          row.label = label;
          row.upload = job.direction === 'upload';
          row.remaining = limit - quota.run.used;
          row.grant = quota.left;
          row.next.push(create());
          if (profile === 'fast' || prefix.filter((x) => x !== Reply.Steady).length < 2) {
            row.next.push(create(), create());
            pending.push([...prefix, Reply.Fast], [...prefix, Reply.RateLimited]);
          }
        } else if (
          row.grant !== quota.left ||
          row.remaining !== limit - quota.run.used ||
          row.label !== label
        ) {
          throw Error('Inconsistent replay at ' + row.label);
        }
        index = row.next[choice];
        prefix.push(choice);
        return reply(job, quota, choice);
      });
      const { v6 } = await new V6Provider({ profile, consent, maxBytes: limit }).start(() => {});
      if (
        !v6 ||
        rows[index].next.length ||
        prefix.length < script.length ||
        !prefix.length ||
        v6.budgetBytes !== v6.bytesTransferred ||
        v6.budgetBytes > limit
      )
        throw Error('Invalid budget in ' + name);
      rows[index].remaining = limit - v6.budgetBytes;
      receiver.collect.mockClear();
    }
  }
  for (const profile of ['fast', 'full'] as const)
    for (const consent of [false, true])
      for (const alternate of [false, true])
        for (const reverse of [false, true]) await replay(profile, consent, alternate, reverse);
  return { limit, steady, roots, rows };
}

it('replays base pass decisions with only synthetic receivers', async () => {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('fetch', undefined);
  vi.stubGlobal('WebSocket', undefined);
  const graphs = [];
  for (const limit of [250_000_000, 250_000_003]) {
    const graph = await observe(limit);
    expect(graph.roots).toHaveLength(16);
    expect(
      graph.rows.some(
        (row) => row.label.startsWith('fast/opt-in/alternate') && row.label.includes('librespeed'),
      ),
    ).toBe(true);
    expect(graph.rows.some((row) => row.label.includes('pass 2'))).toBe(true);
    graphs.push(graph);
  }
  if (process.env.SQX_BLOOD_GRAPH) writeFileSync(process.env.SQX_BLOOD_GRAPH, JSON.stringify(graphs));
}, 30000);
