import { useState } from 'react';
import { formatValue, labels, rate, timing } from '../../presentation/readings';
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
function Digits({ text }: { text: string }) {
  if (!/^[0-9.\-]+$/.test(text)) return <span className="missing">{text}</span>;
  let x = 0;
  const pieces = [...text].map((digit, i) => {
    const at = x;
    x += digit === '.' ? 8 : 34;
    return digit === '.' ? (
      <circle key={i} cx={at + 1} cy="50.5" r="2.8" />
    ) : (
      <g key={i} transform={'translate(' + at + ' 0)'}>
        {strokes.map((path, j) => (
          <path key={path} d={path} opacity={(pins[+digit] ?? 'g').includes('abcdefg'[j]) ? 1 : 0.047} />
        ))}
      </g>
    );
  });
  return (
    <svg aria-hidden="true" className="digits" viewBox={'0 0 ' + (x - 4) + ' 54'} fill="currentColor">
      {pieces}
    </svg>
  );
}
export default function Readouts({ values, unit }: { values?: (number | null)[]; unit: SpeedUnit }) {
  const [explain, set] = useState<number | null>(null);
  return (
    <>
      <div className="readings" role="group" aria-label="Composite results">
        {labels.map((label, i) => {
          const value = values?.[i] ?? null;
          const reading = i < 2 ? rate(value, unit) : timing(value);
          const word = values ? reading.text + (value === null ? '' : ' ' + reading.unit) : 'Pending';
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
                <span aria-hidden="true">i</span>
              </span>
              <span className="glass">
                <Digits text={values ? reading.text : '---'} />
                {(!values || value !== null) && <small>{reading.unit}</small>}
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
