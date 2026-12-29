import { memo, useState } from 'react';
import {
  formatValue,
  instrumentText,
  labels,
  liveRate,
  rate,
  timing,
  type Live,
} from '../../presentation/readings';
import { comparison, usBenchmark } from '../../presentation/benchmarks';
import type { SpeedUnit } from '../../types/speedtest';
import { Dialog } from '../../presentation/Controls';

const snippets = {
  Download: 'How fast you receive data. Higher speeds help with streaming and large downloads.',
  Upload: 'How fast you send data. Higher speeds help with video calls and backups.',
  Ping: 'How long a web request takes on an idle connection. Lower ping means quicker responses in games.',
  Jitter: 'How much slower some replies are than usual. Lower jitter helps keep calls and games smooth.',
};

function MetricHelp({
  metric,
  value,
  unit,
}: {
  metric: (typeof labels)[number];
  value?: number | null;
  unit: SpeedUnit;
}) {
  const reference = usBenchmark.values[metric];
  const displayUnit = metric === 'Ping' || metric === 'Jitter' ? 'ms' : unit;
  const summary = comparison(metric, value);
  const result = summary && value != null ? value : null;
  const max = Math.max(reference, result ?? 0);
  const row = (label: string, amount: number) => (
    <div className="comparison-row">
      <span>{label}</span>
      <strong>{formatValue(amount, displayUnit)}</strong>
      {result !== null && (
        <div aria-hidden="true">
          <i style={{ width: (100 * amount) / max + '%' }} />
        </div>
      )}
    </div>
  );
  return (
    <div className="metric-help">
      <p>{snippets[metric]}</p>
      {result !== null && row('Your result', result)}
      {row('U.S. benchmark', reference)}
      {summary && <p className="comparison-summary">{summary}</p>}
      {value === null && <p>There weren’t enough samples to compare your result.</p>}
      <small>
        {metric === 'Jitter' &&
          'Approximate only. Cloudflare compares consecutive replies. SpeedQX compares slower replies with the median. '}
        <a href={usBenchmark.source} target="_blank" rel="noreferrer">
          Cloudflare Radar
        </a>
        {' · 90-day U.S. benchmark · '}
        {usBenchmark.date}
      </small>
    </div>
  );
}
const pins = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgcde', 'abc', 'abcdefg', 'abcdfg'];
const strokes = [
  'M4 1H26L23 5H7Z',
  'M27 2L29 4V24L27 26L24 23V7Z',
  'M27 28L29 30V50L27 52L24 48V31Z',
  'M4 53L7 49H23L26 53Z',
  'M3 28L6 31V48L3 52L1 50V30Z',
  'M3 2L6 7V23L3 26L1 24V4Z',
  'M3 27L6 24.7H24L27 27L24 29.3H6Z',
];
// Equal-width seven-segment cells. Empty positions stay in the glass so
// changes to the integer length never move the point or the unit.
const Digits = memo(function Digits({ text, places }: { text: string; places: number }) {
  if (!/^[0-9.\-]+$/.test(text)) return <span className="missing">{text}</span>;
  const [whole, fraction = ''] = instrumentText(text).split('.');
  const width = places * 34 + 8 + 2 * 34;
  const cells = (part: string, litOpacity = 1) =>
    [...part].map((digit, i) => (
      <g key={i} transform={`translate(${i * 34} 0)`}>
        {strokes.map((path, j) => (
          <path
            key={path}
            d={path}
            opacity={(digit === ' ' ? '' : (pins[+digit] ?? 'g')).includes('abcdefg'[j]) ? litOpacity : 0.047}
          />
        ))}
      </g>
    ));
  // Unusually long values fit their own side of the decimal independently.
  const left = Math.min(1, places / whole.length);
  const right = Math.min(1, 2 / fraction.length);
  return (
    <svg aria-hidden="true" className="digits" viewBox={`0 0 ${width} 54`} fill="currentColor">
      <g transform={`translate(0 ${27 * (1 - left)}) scale(${left})`}>{cells(whole.padStart(places))}</g>
      <circle cx={places * 34 + 1} cy="50.5" r="2.8" opacity={fraction ? 1 : 0.047} />
      <g transform={`translate(${places * 34 + 8} ${27 * (1 - right)}) scale(${right})`}>
        {/* Reduce only the lit segments so the unlit glass stays uniform. */}
        {cells(fraction.padEnd(2), 0.5)}
      </g>
    </svg>
  );
});

export default function Readouts({
  values,
  unit,
  live,
}: {
  values?: (number | null)[];
  unit: SpeedUnit;
  live?: Live;
}) {
  const preview = live && [live.downloadSpeed, live.uploadSpeed, live.ping, live.jitter];
  const [explain, set] = useState<number | null>(null);
  return (
    <>
      <div className="readings" role="group" aria-label={live ? 'Live readings' : 'Composite results'}>
        {labels.map((label, i) => {
          const value = values?.[i] ?? preview?.[i] ?? null;
          const reading = i < 2 ? (live ? liveRate : rate)(value, unit) : timing(value);
          const updating = live?.phase === (i === 0 ? 'download' : i === 1 ? 'upload' : 'latency');
          const state = updating ? 'Live' : i < 2 ? 'Avg' : 'Idle';
          const word =
            value !== null
              ? (live ? state + ' ' : '') + reading.text + ' ' + reading.unit
              : values
                ? 'Unavailable'
                : 'Pending';
          const places = i >= 2 ? 3 : unit === 'Kbps' ? 7 : unit === 'Mbps' ? 4 : 3;
          return (
            <button
              key={label}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                set(i);
              }}
              aria-haspopup="dialog"
              aria-label={label.toLowerCase() + ', ' + word + '. Show metric explanation'}
            >
              <span className="legend">
                {label}
                {values && value === null && <em>No reading</em>}
                {live && value !== null && <em>{state}</em>}
                <span aria-hidden="true">i</span>
              </span>
              <span className="glass">
                <Digits places={places} text={value !== null ? reading.text : '---'} />
                <small>{reading.unit}</small>
              </span>
              <span className="sr">{word}</span>
            </button>
          );
        })}
      </div>
      {explain !== null && (
        <Dialog name={labels[explain]} close={() => set(null)}>
          <MetricHelp metric={labels[explain]} value={values?.[explain]} unit={unit} />
        </Dialog>
      )}
    </>
  );
}
