import { useMemo, useState, type PointerEvent } from 'react';
import { Dialog, Options } from '../../presentation/Controls';
import {
  bytes,
  formatValue,
  intervals,
  numberText,
  passReading,
  repeatNote,
  stopLabels,
  timer,
  type RecordView,
  type PassTrace,
} from '../../presentation/readings';
import { report } from '../../presentation/method';
import contract from '../../services/v6/contract.json';
import type { SpeedTestResult, SpeedUnit } from '../../types/speedtest';
import type { Direction } from '../../services/measurement-v5';
import { diagnosticJson } from '../../services/result-v5-text';

const directions = ['download', 'upload'] as const;
const source = (id: string) =>
  (
    ({
      msak: 'M-Lab',
      ndt7: 'M-Lab NDT7',
      cloudflare: 'Cloudflare',
      librespeed: 'Clouvider',
      cachefly: 'CacheFly',
      vultr: 'Vultr',
      fastcom: 'Netflix',
    }) as Record<string, string>
  )[id] ?? id;
const ms = (n: number | null) => formatValue(n, 'ms');
function Chart({ trace, unit }: { trace: PassTrace; unit: SpeedUnit }) {
  const samples = useMemo(() => intervals(trace).filter((s) => s !== null), [trace]);
  const [index, set] = useState(0);
  const sample = samples[index];
  if (!sample) return <p>No recorded intervals for this pass.</p>;
  const max = Math.max(1, ...samples.map((s) => s.mbps)),
    duration = Math.max(1, ...samples.map((s) => s.t));
  const x = (s: typeof sample) => (s.t / duration) * 600,
    y = (s: typeof sample) => 144 - (136 * s.mbps) / max;
  // The chart uses elapsed time. Scrubbing picks a real observation even across a gap.
  function inspect(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const time = (duration * (((event.clientX - box.left) / box.width) * 610 - 5)) / 600;
    set(
      samples.reduce((best, s, i) => (Math.abs(s.t - time) < Math.abs(samples[best].t - time) ? i : best), 0),
    );
  }
  const point = (s: typeof sample) => x(s) + ' ' + y(s);
  const path = samples
    .map((s, i) => (i && s.index === samples[i - 1].index + 1 ? 'L' : 'M') + point(s))
    .join(' ');
  const label =
    numberText(sample.t / 1000) +
    ' s · ' +
    formatValue(sample.mbps, unit) +
    (sample.warmup ? ' · Warm-up' : '');
  return (
    <div className="chart">
      <div className="trace-title">
        <span>Transfer speed</span>
        <strong>{label}</strong>
      </div>
      <svg
        viewBox="-5 0 610 154"
        aria-hidden="true"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          inspect(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) inspect(e);
        }}
      >
        <rect
          x="0"
          y="0"
          width={600 * Math.min(trace.warmupMs / duration, 1)}
          height="144"
          fill="currentColor"
          opacity=".09"
        />
        <path d={path} stroke="currentColor" fill="none" strokeWidth="2.4" strokeLinejoin="round" />
        {samples.map((s, i) => (
          <circle key={i} cx={x(s)} cy={y(s)} r="2.9" fill="currentColor" />
        ))}
        <path d={'M' + x(sample) + ' 0V144'} stroke="currentColor" opacity=".58" strokeDasharray="5 4" />
        {index > 0 && sample.index === samples[index - 1].index + 1 && (
          <path
            className="tail"
            key={index}
            d={'M' + point(samples[index - 1]) + 'L' + point(sample)}
            stroke="currentColor"
            strokeWidth="6"
            opacity="0"
          />
        )}
        <circle cx={x(sample)} cy={y(sample)} r="5" fill="#fdfbf5" stroke="currentColor" strokeWidth="2" />
      </svg>
      <input
        type="range"
        min="0"
        max={samples.length - 1}
        step="1"
        aria-label="Inspect recorded throughput sample"
        aria-valuetext={label}
        value={index}
        onChange={(e) => set(+e.target.value)}
      />
      <div className="trace-title">
        <small>
          {samples.length} intervals · {numberText(trace.warmupMs / 1000)} s warm-up
        </small>
        <small>{numberText(duration / 1000)} s</small>
      </div>
    </div>
  );
}
function DirectionView({ run, direction, unit }: { run: RecordView; direction: Direction; unit: SpeedUnit }) {
  const m = run[direction],
    traces = run.traces.filter((t) => t.direction === direction);
  const [provider, select] = useState(
    m.fastest?.provider ??
      traces.find((t) => t.purpose === 'confirm')?.provider ??
      m.contributors?.[0]?.provider ??
      traces[0]?.provider,
  );
  const selected = m.contributors?.find((c) => c.provider === provider);
  const passes = traces.filter((t) => t.provider === provider);
  const [pass, choose] = useState(0),
    trace = passes[pass];
  const networks = [
    ...new Set([...(m.contributors ?? []).map((c) => c.provider), ...traces.map((t) => t.provider)]),
  ];
  const rate = (n: number | null) => formatValue(n, unit);
  return (
    <>
      <div className="pair">
        <div>
          <span>
            {m.qualification === 'provisional' ? 'Provisional' : 'Composite'} {direction}
          </span>
          <strong>{rate(m.sustainedMbps)}</strong>
          <small>
            {m.samples} base intervals · {numberText(m.measuredMs / 1000)}&#160;s
          </small>
        </div>
        <div>
          <span>Fastest repeatable</span>
          <strong>{m.ceilingMbps === null ? 'Unconfirmed' : rate(m.ceilingMbps)}</strong>
          <small>
            {m.ceilingMbps === null ? (
              repeatNote(run, direction)
            ) : (
              <>
                {m.tied && m.tied.length > 1 ? m.tied.map(source).join(' · ') : m.fastest?.network}{' '}
                {m.fastest?.runs.map(rate).join(' / ')}
              </>
            )}
          </small>
        </div>
      </div>
      {m.qualification === 'provisional' && (
        <p>
          SpeedQX couldn’t verify{' '}
          {m.contributors
            ?.filter((c) => !c.verified)
            .map((c) => c.network)
            .join(' or ')}{' '}
          within 20% on the same route. The average still includes the original reading.
        </p>
      )}
      {m.contributors?.map(
        (c) =>
          c.medianOf && (
            <p key={c.network}>
              For {c.network}, SpeedQX used the median of {c.medianOf.map(rate).join(' / ')}. Both rechecks
              differed from the first pass by over 20% and agreed within 20%.
            </p>
          ),
      )}
      {networks.length > 0 && (
        <table className="sources">
          <thead>
            <tr>
              <th>Network</th>
              <th>Rate</th>
              <th>Weight</th>
              <th>Base passes</th>
            </tr>
          </thead>
          <tbody>
            {networks.map((id) => {
              const c = m.contributors?.find((c) => c.provider === id);
              return (
                <tr key={id} className={id === provider ? 'selected' : ''}>
                  <td>
                    <button
                      aria-pressed={provider === id}
                      onClick={() => {
                        select(id);
                        choose(0);
                      }}
                    >
                      {source(id)}
                    </button>
                  </td>
                  <td>
                    {c
                      ? rate(c.mbps)
                      : run.primaryProviders[direction].includes(id)
                        ? 'Included'
                        : 'Excluded'}
                  </td>
                  <td>{c ? numberText(c.weight * 100) + '%' : '—'}</td>
                  <td>{c?.passes.map(rate).join(' / ') || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {provider && (
        <div className="sq-passes" role="group" aria-label={source(provider) + ' passes'}>
          {passes.map((t, i) => {
            const reading = passReading(t);
            return (
              <button aria-pressed={i === pass} key={i} onClick={() => choose(i)}>
                Pass {t.pass ?? i + 1} ·{' '}
                {t.purpose === 'confirm'
                  ? 'Confirmation'
                  : t.purpose === 'diagnostic'
                    ? 'Diagnostic'
                    : 'Base'}
                {reading && <b>{rate(reading.mbps)}</b>}
              </button>
            );
          })}
        </div>
      )}
      {trace && (
        <>
          <Chart key={provider + '-' + pass} trace={trace} unit={unit} />
          <p>
            {source(provider)} · {trace.streams} {trace.streams === 1 ? 'stream' : 'streams'} ·{' '}
            {trace.transport.toUpperCase()} ·{' '}
            {trace.stopReason === 'complete'
              ? 'Pass complete'
              : trace.stopReason === 'byte-limit'
                ? 'Pass allowance used'
                : stopLabels[trace.stopReason]}{' '}
            {trace.integrityError || trace.reason}
            {trace.route && <> · {trace.route}</>}
            {trace.maxGapMs != null && <> · Longest interval {ms(trace.maxGapMs)}</>}
          </p>
        </>
      )}
      {selected?.variation && (
        <p>
          Base passes · {rate(selected.variation.lower)} to {rate(selected.variation.upper)}
        </p>
      )}
      {m.repeatability && (
        <p>
          Network range · {rate(m.repeatability.lower)} to {rate(m.repeatability.upper)}
        </p>
      )}
      {m.warnings.map((warning, i) => (
        <p key={i}>{warning}</p>
      ))}
      {run.jobs
        ?.filter((job) => job.direction === direction && job.reason)
        .map((job, i) => (
          <p key={i}>
            {source(job.provider)} · Pass {job.pass} · {job.reason}
          </p>
        ))}
    </>
  );
}
function LatencyView({ run }: { run: RecordView }) {
  const r = run.latency;
  if (!r) return <p>See the report for recorded latency samples.</p>;
  return (
    <>
      <div className="pair">
        <div>
          <span>Idle ping</span>
          <strong>{ms(r.ping)}</strong>
        </div>
        <div>
          <span>Jitter</span>
          <strong>{ms(r.jitter)}</strong>
        </div>
      </div>
      <h3>Response time under load</h3>
      {directions.map((d) => {
        const row = r[d];
        return (
          <p key={d}>
            {d === 'download' ? 'Downloading' : 'Uploading'} · <b>{ms(row.ms)}</b> ·{' '}
            {row.delta === null
              ? 'No matched idle reading'
              : (row.delta > 0 ? '+' : '') + ms(row.delta) + ' vs idle'}{' '}
            {row.references.join(', ')}
          </p>
        );
      })}
      <p>
        {r.failures} of {r.attempts} HTTP requests failed.
      </p>
      <p>
        Each server needs {contract.minimumPingSamples} replies for a median and{' '}
        {contract.minimumJitterSamples} for jitter. A dash means too few replies during that stage.
      </p>
      {r.references.map((ref, i) => (
        <table key={i}>
          <caption>{ref.reference}</caption>
          <thead>
            <tr>
              <th>State</th>
              <th>Median</th>
              <th>Jitter</th>
              <th>Samples</th>
              <th>Failed / sent</th>
            </tr>
          </thead>
          <tbody>
            {(['idle', ...directions] as const).map((k) => (
              <tr key={k}>
                <td>{k}</td>
                <td>{ref[k].median === null ? '—' : ms(ref[k].median)}</td>
                <td>{ref[k].jitter === null ? '—' : ms(ref[k].jitter)}</td>
                <td>{ref[k].count}</td>
                <td>
                  {ref[k].failed} / {ref[k].attempted}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </>
  );
}
export default function Advanced({
  result,
  run,
  unit,
  close,
}: {
  result: SpeedTestResult;
  run: RecordView;
  unit: SpeedUnit;
  close: () => void;
}) {
  const [index, set] = useState(0),
    [message, notify] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(report(result));
      notify('Copied');
    } catch {
      notify('Clipboard unavailable. Download the report instead.');
    }
  };
  const download = () => {
    const blob = new Blob([report(result)], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'SpeedQX-' + result.timestamp + '.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <Dialog name="Advanced" close={close} wide>
      <div className="report-top">
        <Options options={['Download', 'Upload', 'Latency']} label="Measurement" index={index} choose={set} />
        <span>
          {result.providerSet === 'full' ? 'Deep' : 'Quick'} · {timer(run.elapsedMs)} ·{' '}
          {stopLabels[run.stopReason]}
        </span>
      </div>
      {index === 2 ? (
        <LatencyView run={run} />
      ) : (
        <DirectionView key={index} direction={directions[index]} unit={unit} run={run} />
      )}
      <div className="run-info">
        <h3>Test data</h3>
        <p>
          {bytes(run.bytesTransferred)} confirmed · {bytes(run.budgetBytes)} of {bytes(run.byteLimit)} used or
          reserved. Network overhead is extra.
        </p>
        {result.warnings
          ?.filter((w) => !directions.some((d) => run[d].warnings.some((reason) => w === d + ': ' + reason)))
          .map((w, i) => (
            <p key={i}>{JSON.parse(diagnosticJson(w))}</p>
          ))}
        <div className="export">
          <button onClick={copy}>Copy report</button>
          <button onClick={download}>Download report</button>
          <small role="status">{message}</small>
        </div>
        <small>Reports include network details and recorded samples. Review before sharing.</small>
      </div>
    </Dialog>
  );
}
