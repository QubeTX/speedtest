import { memo, useLayoutEffect, useRef, useState } from 'react';
import silver from './deck-silver.svg?raw';
import graphite from './deck-graphite.svg?raw';
import { useAppearance } from '../../presentation/Appearance';
import { currentStep, instrumentText, liveRate, timing, timer, type Live } from '../../presentation/readings';
import type { SpeedUnit, TestPhase } from '../../types/speedtest';
import { drive, type Signal } from './drive';

export const Panel = memo(function Panel({ art }: { art: string }) {
  // Local, immutable artwork. Keep the same SVG nodes throughout a run.
  return <div className="front" aria-hidden="true" dangerouslySetInnerHTML={{ __html: art }} />;
});

type Screen = TestPhase | 'rewind' | 'stopped' | 'finishing';
const captions: Record<Screen, string> = {
  idle: 'READY',
  discovering: 'CONNECT',
  latency: 'LATENCY',
  download: 'DATA FLOW',
  upload: 'DATA FLOW',
  complete: 'COMPLETE',
  error: 'ERROR',
  rewind: 'REWIND',
  stopped: 'STOPPED',
  finishing: 'SAVING',
};
function Face({ screen, instant }: { screen: Screen; instant: boolean }) {
  const [old, setOld] = useState(screen),
    [current, setCurrent] = useState(screen);
  if (screen !== current) {
    setOld(current);
    setCurrent(screen);
  }
  function mark(state: Screen, leave: boolean) {
    const reverse = state === 'upload' || state === 'rewind';
    return (
      <g key={state} className={leave ? 'decay' : 'strike'}>
        <text
          x="78"
          y="30"
          fill="#ebf4ea"
          fontSize="13"
          letterSpacing="1.3"
          textAnchor="middle"
          fontFamily="monospace"
        >
          {captions[state]}
        </text>
        <g transform={reverse ? 'translate(156 0) scale(-1 1)' : undefined} fill="currentColor">
          {reverse || state === 'download' ? (
            [0, 1, 2].map((i) => (
              <path
                key={i}
                className={'arrow a' + i}
                transform={'translate(' + (44 + 34 * i) + ' 75)'}
                d="M-10 -20L10 0L-10 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="8.4"
                strokeLinejoin="bevel"
              />
            ))
          ) : state === 'latency' ? (
            <>
              <path
                id={leave ? undefined : 'pulse'}
                d="M19 75H56L65 68L71 86L78 52L84 91L93 75H137"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinejoin="round"
              />
              <circle className="echo" r="5" cx="19" cy="75" />
            </>
          ) : state === 'complete' ? (
            <path d="M53 73l17 17 34-36" fill="none" stroke="currentColor" strokeWidth="8" />
          ) : state === 'idle' ? (
            <path d="M63 51L103 75 63 99Z" />
          ) : state === 'discovering' || state === 'finishing' ? (
            [0, 1, 2].map((i) => (
              <circle
                key={i}
                className="search"
                cx={50 + i * 28}
                cy="75"
                r="6"
                style={{ animationDelay: i * 130 + 'ms' }}
              />
            ))
          ) : (
            <rect x="60" y="57" width="36" height="36" fill="#ff915c" />
          )}
        </g>
      </g>
    );
  }
  return (
    <svg className="crt" viewBox="0 0 156 165" aria-hidden="true">
      {!instant && old !== current && mark(old, true)}
      {mark(screen, false)}
      {!instant && old !== current && (
        <path
          key={'line' + screen}
          className="handoff"
          d="M24 75H132"
          stroke="currentColor"
          strokeWidth="2"
        />
      )}
    </svg>
  );
}
function Clock({ elapsed, ticking }: { elapsed: number; ticking: boolean }) {
  const [at, set] = useState(elapsed);
  useLayoutEffect(() => {
    set(elapsed);
    if (!ticking) return;
    const start = performance.now();
    const id = setInterval(() => set(elapsed + performance.now() - start), 250);
    return () => clearInterval(id);
  }, [elapsed, ticking]);
  return (
    <span className="clock">
      <small>Time</small>
      <b>{timer(ticking ? at : elapsed)}</b>
    </span>
  );
}
type Props = {
  phase: TestPhase;
  progress: Live;
  status?: string;
  elapsed?: number;
  unit: SpeedUnit;
  rewind: boolean;
  stopped: boolean;
  stopping: boolean;
};
export default function TapeMechanism({
  phase,
  progress: p,
  status,
  elapsed,
  unit,
  rewind,
  stopped,
  stopping,
}: Props) {
  const { dark, steady, seed, position } = useAppearance();
  const ref = useRef<HTMLDivElement>(null);
  const screen: Screen = rewind
    ? 'rewind'
    : status === 'Test failed'
      ? 'error'
      : stopped || stopping
        ? 'stopped'
        : phase === 'complete' && !status
          ? 'finishing'
          : phase;
  const { key, value, progress, title, source } = currentStep(p);
  const channel = screen === 'latency' ? 0 : screen === 'download' ? 1 : screen === 'upload' ? 2 : -1;
  const info =
    screen === 'idle'
      ? 'Ready to test'
      : screen === 'rewind'
        ? 'Rewinding'
        : stopping
          ? 'Stopping…'
          : (status ??
            (screen === 'error'
              ? 'Test failed'
              : screen === 'latency'
                ? 'Measuring ping'
                : screen === 'discovering'
                  ? 'Connecting'
                  : screen === 'finishing'
                    ? 'Finishing…'
                    : title));
  const live = channel === 0 ? timing(p.ping) : channel > 0 ? liveRate(value, unit) : null;
  const [whole, fraction] = live ? instrumentText(live.text).split('.') : [];
  const detail = channel > 0 || (screen === 'discovering' && p.step) ? source : '';
  const signal = useRef<Signal>({
    channel,
    key,
    value,
    progress,
    rewind,
    ready: phase === 'idle',
    received: 0,
  });
  useLayoutEffect(() => {
    signal.current = {
      channel,
      key,
      value,
      progress,
      rewind,
      ready: phase === 'idle',
      received: performance.now(),
    };
  }, [p, channel, phase, rewind, key, value, progress]);
  useLayoutEffect(
    () => drive(ref.current!, signal, position, seed, steady),
    [dark, steady, position, seed, rewind, steady ? p : null, steady ? channel : null, steady ? phase : null],
  );
  return (
    <div ref={ref} className={'deck ' + screen}>
      <Panel art={dark ? graphite : silver} />
      <Face screen={screen} instant={steady} />
      <div className="strip">
        <span className="stage" role="status">
          {info}
          {detail && <small title={detail}>{detail}</small>}
        </span>
        {live && (
          <span className="live" key={key}>
            {live.text === 'Unavailable' ? (
              <small>Waiting for data</small>
            ) : (
              <>
                <b className={unit === 'Kbps' && channel > 0 ? 'wide-rate' : undefined}>
                  {whole}
                  {fraction && (
                    <span
                      className="fraction"
                      style={
                        fraction.length > 2
                          ? { transform: `scaleX(${3 / (fraction.length + 1)})` }
                          : undefined
                      }
                    >
                      .{fraction}
                    </span>
                  )}
                </b>
                <span>{live.unit}</span>
              </>
            )}
          </span>
        )}
        <Clock
          elapsed={elapsed ?? p.runData?.elapsedMs ?? 0}
          ticking={channel >= 0 || screen === 'discovering'}
        />
      </div>
    </div>
  );
}
