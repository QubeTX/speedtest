import { useState } from 'react';
import { labels, rate, timing } from '../../presentation/readings';
import type { SpeedUnit } from '../../types/speedtest';
import { Dialog } from '../../presentation/Controls';

const snippets = [
  'How fast this device receives data. The result combines eligible download measurements after warm-up, including pauses.',
  'How fast this device sends data. The test counts data confirmed by the receiving service.',
  'The time a web request usually takes when the connection is idle. A lower number means a faster response.',
  'How much slower replies vary from typical ones. Larger differences can make a call or online game feel uneven.',
];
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
          <p>{snippets[explain]}</p>
          {values?.[explain] === null && (
            <p>This test didn’t collect enough usable samples for this reading.</p>
          )}
        </Dialog>
      )}
    </>
  );
}
