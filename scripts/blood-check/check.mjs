// Build an isolated test tool. The site, ordinary tests and system Blood
// installation have no dependency on its compiler, cache or executable.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const version = '0.0.26';
const host = process.platform + '-' + process.arch;
const builds = {
  'darwin-arm64': ['macos-arm64', 'd057a989731a975d68da322a5cee546b72dff5a0553ae9a7df0bf3cdbe2bf028'],
  'linux-x64': ['linux-x86_64', '48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6'],
  'linux-arm64': ['linux-arm64', '5dfb7513c951b806aa32caf6c2bfedefd07e509571634624f5f27062ad219870'],
};
if (!builds[host]) throw Error('Use Apple Silicon macOS or Linux x64/arm64 for the Blood check.');
const [platform, digest] = builds[host];
const name = 'blood-' + version + '-' + platform + '.tar.gz';
const cache = resolve('.bench.local/downloads');
const archive = join(cache, name);
const temp = mkdtempSync(join(tmpdir(), 'sqx-check-'));
const checker = join(temp, 'check');
const graphFile = join(temp, 'graph.json');
const run = (file, args, options = {}) =>
  execFileSync(file, args, { stdio: 'inherit', timeout: 180000, ...options });

function build() {
  mkdirSync(cache, { recursive: true });
  const part = archive + '.' + process.pid + '.part';
  try {
    const cached = existsSync(archive);
    if (!cached) {
      const url = 'https://github.com/anomalyco/blood/releases/download/v' + version + '/' + name;
      run('curl', ['--proto', '=https', '--retry', '3', '-fsSL', '-o', part, url]);
    }
    const sha = createHash('sha256')
      .update(readFileSync(cached ? archive : part))
      .digest('hex');
    assert.equal(sha, digest, 'Checksum mismatch for ' + name);
    if (!cached) renameSync(part, archive);
  } finally {
    rmSync(part, { force: true });
  }
  const bin = join(temp, 'bin');
  const cwd = join(temp, 'src');
  mkdirSync(bin);
  mkdirSync(cwd);
  run('tar', ['-xzf', archive, '-C', bin]);
  for (const file of ['package.blood', 'package.lock', 'budget.blood'])
    copyFileSync(join('scripts/blood-check', file), join(cwd, file));
  const env = {
    HOME: temp,
    TMPDIR: temp,
    PATH: bin + ':' + process.env.PATH,
    BLOOD_TOOLCHAIN: 'local',
    BLOOD_CACHE_DIR: resolve('.bench.local/check-cache'),
  };
  const blood = (...args) => run(join(bin, 'blood'), args, { cwd, env });
  blood('--version');
  // Blood's --frozen also forbids filling an empty cache. Fetch first,
  // require the committed lock to be unchanged, then build offline.
  blood('pkg', 'fetch');
  assert.deepEqual(readFileSync(join(cwd, 'package.lock')), readFileSync('scripts/blood-check/package.lock'));
  blood('build', 'budget.main', '--offline', '--frozen', '-o', checker);
}

function check(graph) {
  return run(checker, [], {
    input: JSON.stringify(graph),
    stdio: ['pipe', 'pipe', 'inherit'],
    encoding: 'utf8',
    timeout: 15000,
  }).trim();
}

try {
  run(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'budget-v6'], {
    env: { ...process.env, SQX_BLOOD_GRAPH: graphFile },
  });
  const graphs = JSON.parse(readFileSync(graphFile, 'utf8'));
  assert.deepEqual(
    graphs.map((g) => g.limit),
    [250000000, 250000003],
  );
  build();
  for (const graph of graphs) {
    const { limit, rows, roots } = graph;
    const verdict = check(graph);
    const [status, states, edges, depth] = verdict.split(' ');
    assert.equal(status, 'Proved', verdict + ' (0 qualifying, 1 fast, 2 rate limited)');
    assert.equal(Number(states), rows.length);
    assert.equal(Number(edges), rows.length - roots.length);
    assert.ok(Number(depth) > 0);
    console.log(`${limit} bytes passed across ${states} states and ${edges} transitions, depth ${depth}.`);
    // Keep the original fault as a negative control. Reject unrelated
    // failures, including partial exploration or a broken verifier.
    const root = roots.find((i) => rows[i].label.startsWith('fast/no-mlab/no-alternate/forward '));
    const last = rows[rows[root].next[1]];
    assert.ok(last.upload && last.next.length);
    last.grant = Math.floor(last.remaining / 2);
    const control = check(graph);
    assert.match(control, /^Violated .*unused reservation.*via \[1\]$/);
    console.log('Reintroduced final upload error was detected.');
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
