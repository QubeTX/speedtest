// Run from the repository root. Never modify a user's installed toolchain.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  renameSync,
  copyFileSync,
} from 'node:fs';
import { cpus, release, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

const dir = 'scripts/blood-benchmark',
  cache = resolve('.bench.local/downloads');
const manifest = readFileSync(dir + '/package.blood', 'utf8');
const baseline = 'v' + manifest.match(/toolchain: "([0-9.]+)"/)[1];
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const arch = { arm64: 'arm64', x64: 'x86_64' }[process.arch],
  os = { darwin: 'macos', linux: 'linux' }[process.platform];
if (!os || !arch) throw Error('Use a supported macOS or Linux host. See the benchmark README.');
const env = {
  ...process.env,
  PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH || resolve('.bench.local/pw'),
};
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', env, timeout: 600000, ...opts });
const hash = (value) => createHash('sha256').update(value).digest('hex');
const fileHash = (path) => hash(readFileSync(path));
const gh = (path) => {
  try {
    return JSON.parse(run('gh', ['api', 'repos/' + path], { stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch {
    return JSON.parse(run('curl', ['-fsSL', '--retry', '3', 'https://api.github.com/repos/' + path]));
  }
};
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--version' || !/^v\d+\.\d+\.\d+$/.test(args[1])))
  throw Error('Expected no arguments or --version vX.Y.Z');
const selected = gh('anomalyco/blood/releases/' + (args.length ? 'tags/' + args[1] : 'latest'));
if (!/^v\d+\.\d+\.\d+$/.test(selected.tag_name) || selected.draft || selected.prerelease)
  throw Error('Expected a stable release');
const tags = [...new Set([baseline, selected.tag_name])];
const output = resolve('evidence/v6/blood/' + stamp + '-' + selected.tag_name);
mkdirSync(cache, { recursive: true });
mkdirSync(output, { recursive: true });
console.log('Reports in', output);
const tmp = mkdtempSync(join(tmpdir(), 'sqxblood-'));
const sources = [
  ...['benchmark.mjs', 'run.mjs', 'worker.mjs', 'bench.blood', 'package.blood', 'kernel.ts'].map(
    (n) => dir + '/' + n,
  ),
  'package-lock.json',
  'src/services/v6/score.ts',
  'src/services/v6/contract.json',
  'src/services/measurement-v5.ts',
  ...['chromium', 'firefox', 'webkit'].map(
    (b) => 'evidence/v5/transport-' + b + '-release-candidate.json.gz',
  ),
];
const metadata = {
  schema: 2,
  stamp,
  baseline,
  candidate: selected.tag_name,
  selection: args.length ? 'explicit' : 'latest',
  platform: os,
  arch,
  release: release(),
  cpu: cpus()[0].model,
  node: process.version,
  playwright: JSON.parse(readFileSync('node_modules/@playwright/test/package.json')).version,
  inputs: Object.fromEntries(sources.map((p) => [p, fileHash(p)])),
  assets: [],
  builds: [],
  status: 'started',
};
const save = () => writeFileSync(output + '/metadata.json', JSON.stringify(metadata, null, 2) + '\n');
const notes = [
  '# Upstream changes',
  '',
  'Review compiler, browser target, optimizer, ABI and migration changes before recommending adoption. Full text is cached locally in .bench.local/downloads.',
  '',
];
function extract(release, name, subdir, strip = false) {
  const asset = release.assets.find((a) => a.name === name);
  if (
    !asset ||
    !/^sha256:[a-f0-9]{64}$/.test(asset.digest) ||
    !asset.browser_download_url.startsWith('https://github.com/')
  )
    throw Error('Missing verifiable asset ' + name);
  const archive = join(cache, name),
    dest = join(tmp, subdir);
  if (!existsSync(archive)) {
    const part = archive + '.' + process.pid + '.part';
    try {
      run('curl', ['-fLsS', '--retry', '3', '--proto', '=https', '-o', part, asset.browser_download_url]);
      if ('sha256:' + fileHash(part) !== asset.digest) throw Error('Checksum mismatch for ' + name);
      renameSync(part, archive);
    } finally {
      rmSync(part, { force: true });
    }
  }
  if ('sha256:' + fileHash(archive) !== asset.digest) throw Error('Cached checksum mismatch for ' + name);
  metadata.assets.push({ name, digest: asset.digest, url: asset.browser_download_url });
  mkdirSync(dest);
  run('tar', ['-xzf', archive, '-C', dest, ...(strip ? ['--strip-components', '1'] : [])]);
  return dest;
}
function note(name, body, url) {
  const digest = hash(body);
  writeFileSync(join(cache, name), body);
  const topics = [
    'wasm',
    'webassembly',
    'wasm-ld',
    'ffi',
    'optimizer',
    'codegen',
    'simd',
    'f64',
    'allocator',
    'breaking changes',
    'browser',
    'performance',
  ];
  const found = topics.filter((t) => body.toLowerCase().includes(t));
  notes.push(
    '- [' + name + '](' + url + ') · SHA256 ' + digest + ' · ' + (found.join(', ') || 'no keyword matches'),
  );
  writeFileSync(output + '/release-notes.md', notes.join('\n') + '\n');
}
try {
  save();
  run(
    process.execPath,
    ['node_modules/vitest/vitest.mjs', 'run', 'measurement-v6', 'acquisition-v6', 'engine-v6'],
    { stdio: 'inherit' },
  );
  metadata.contractTests = 'passed';
  const sdk = extract(
    gh('WebAssembly/wasi-sdk/releases/tags/wasi-sdk-35'),
    'wasi-sdk-35.0-' + arch + '-' + os + '.tar.gz',
    'sdk',
    true,
  );
  const modules = {};
  for (const tag of tags) {
    const rel = tag === selected.tag_name ? selected : gh('anomalyco/blood/releases/tags/' + tag);
    const version = tag.slice(1);
    notes.push('', '## ' + tag + ' published ' + rel.published_at, '');
    note(tag + '-release.md', rel.body || '', rel.html_url);
    const path = 'anomalyco/blood/contents/releases/' + tag + '.md';
    try {
      const doc = gh(path);
      note(tag + '-changelog.md', Buffer.from(doc.content, 'base64').toString(), doc.html_url);
    } catch {
      notes.push('- Changelog unavailable. Review the release manually.');
      metadata.changelogMissing = true;
    }
    const compiler = extract(rel, 'blood-' + version + '-' + os + '-' + arch + '.tar.gz', tag);
    const guide = join(compiler, 'share/migrations/UPGRADE.md');
    if (existsSync(guide))
      note(
        tag + '-upgrade.md',
        readFileSync(guide, 'utf8'),
        'https://github.com/anomalyco/blood/releases/download/' + tag + '/UPGRADE.md',
      );
    const pkg = join(tmp, 'src-' + tag);
    mkdirSync(pkg);
    writeFileSync(pkg + '/package.blood', manifest.replace(baseline.slice(1), version));
    copyFileSync(dir + '/bench.blood', pkg + '/bench.blood');
    const flags = [
      'build',
      'sqbench.compute',
      '--offline',
      '--target',
      'wasm32-unknown-unknown',
      '--emit',
      'cdylib',
      '--opt',
      '3',
    ];
    const opts = {
      cwd: pkg,
      env: {
        PATH: compiler + ':' + env.PATH,
        HOME: tmp,
        TMPDIR: tmp,
        BLOOD_TOOLCHAIN: 'local',
        BLOOD_WASM_LD: join(sdk, 'bin/wasm-ld'),
        BLOOD_CACHE_DIR: join(tmp, 'cache-' + tag),
      },
    };
    const bin = join(compiler, 'blood'),
      wasm = join(tmp, tag + '.wasm');
    const reported = run(bin, ['--version'], opts).trim();
    if (reported.split(/\s+/)[1] !== version) throw Error('Unexpected compiler version ' + reported);
    run(bin, [...flags, '-o', wasm], { ...opts, stdio: 'inherit' });
    metadata.builds.push({ tag, reported, flags, sha256: fileHash(wasm) });
    modules[tag] = wasm;
    save();
  }
  run(
    process.execPath,
    ['node_modules/@playwright/test/cli.js', 'install', 'chromium', 'firefox', 'webkit'],
    { stdio: 'inherit' },
  );
  run(process.execPath, [dir + '/run.mjs'], {
    stdio: 'inherit',
    env: { ...env, SQX_OUTPUT: output, SQX_BINARIES: JSON.stringify(modules) },
  });
  const raw = output + '/raw.json.gz';
  const data = JSON.parse(gunzipSync(readFileSync(raw)));
  if (data.rows.length !== (tags.length + 2) * 9 || data.rows.some((r) => r.timings.length !== 40))
    throw Error('Incomplete benchmark');
  const fmt = (x) => x.toFixed(5);
  const lines = [
    '# SpeedQX Blood benchmark',
    '',
    stamp + ' · ' + os + ' ' + arch + ' · ' + metadata.cpu,
    '',
    data.traces +
      ' archived browser traces with synthetic latency. All outputs passed numerical parity. Each row has 10 cold trials, 30 warm calls and 10 batched kernel averages. Times in ms. A zero means below timer resolution.',
    '',
    ...data.modules.map((m) => m.name.slice(1) + ' · ' + m.size + ' B · ' + m.gzip + ' B gzip'),
    '',
    '| Browser | Work | Runtime | Cold p50 / p95 | Warm p50 / p95 | Kernel p50 / p95 | Memory bytes¹ |',
    '|---|---|---|---:|---:|---:|---:|',
  ];
  for (const r of data.rows)
    lines.push(
      '| ' +
        [
          r.browserName + ' ' + r.version,
          r.kind,
          r.mode,
          ...[r.cold, r.warm, r.kernel].map((s) => fmt(s.median) + ' / ' + fmt(s.p95)),
          r.wasmMemory ?? '—',
        ].join(' | ') +
        ' |',
    );
  lines.push(
    '',
    '¹ WebAssembly linear memory only. JavaScript heap and browser process memory are outside this measure.',
    '',
    'Compare worker against worker for the language effect. Compare against main for total adoption cost. The resampling case is experimental. This benchmark cannot establish network accuracy or an end-user improvement.',
  );
  lines.push(
    '',
    '## Matched trials',
    '',
    'Median candidate minus reference in milliseconds. Negative values mean less time for Blood. Each difference uses the same browser context, inputs and repetition. Below-resolution warm measurements may tie.',
    '',
    '| Browser | Work | Reference | Cold | Warm | Kernel |',
    '|---|---|---|---:|---:|---:|',
  );
  for (const current of data.rows.filter((r) => r.mode === selected.tag_name)) {
    for (const ref of data.rows.filter(
      (r) => r.browserName === current.browserName && r.kind === current.kind && r.mode !== current.mode,
    )) {
      const diff = (cold, field = 'ms') => {
        const matched = current.timings
          .flatMap((t, i) => {
            const other = ref.timings[i];
            if (t.trial !== other.trial || t.cold !== other.cold) throw Error('Mismatched trials');
            return t.cold === cold ? [t[field] - other[field]] : [];
          })
          .sort((a, b) => a - b);
        const n = matched.length / 2;
        return fmt((matched[n - 1] + matched[n]) / 2);
      };
      lines.push(
        '| ' +
          [ref.browserName, ref.kind, ref.mode, diff(true), diff(false), diff(true, 'batchMs')].join(' | ') +
          ' |',
      );
    }
  }
  writeFileSync(output + '/summary.md', lines.join('\n') + '\n');
  metadata.rawSha256 = fileHash(raw);
  metadata.status = 'passed';
} catch (error) {
  metadata.status = 'failed';
  metadata.failure = error.message.split('\n')[0].replaceAll(tmp, '<temporary>');
  throw error;
} finally {
  save();
  rmSync(tmp, { recursive: true, force: true });
}
