import { useLayoutEffect, useRef, useState } from 'react';
import { Icon, Options } from '../presentation/Controls';
import { estimate, guide, profiles } from '../presentation/method';
import { bytes, timer } from '../presentation/readings';
import { usePanel } from '../components/mechanism/usePanel';
import { Panel } from '../components/mechanism/TapeMechanism';
import { clamp, ease } from '../components/mechanism/transport';
import silver from '../components/mechanism/scope-silver.svg?raw';
import graphite from '../components/mechanism/scope-graphite.svg?raw';

// Fixed educational example, independent of collection or saved settings.
const samples = [
  [18, 17, 19, 18, 18, 17, 19, 21, 18, 19, 17, 17, 18, 20, 18, 17, 19, 21, 18, 17, 17, 18, 19, 18, 18],
  [31, 37, 41, 44, 39, 36, 42, 59, 50, 43, 37, 41, 45, 47, 38, 42, 52, 49, 40, 43, 36, 39, 47, 44, 42],
  [62, 49, 55, 63, 58, 66, 69, 62, 51, 69, 63, 59, 61, 72, 63, 58, 66, 70, 50, 59, 69, 67, 61, 55, 62],
];
const med = samples.map((s) => [...s].sort((a, b) => a - b)[12]);

const states = ['Idle', 'Downloading', 'Uploading'];
const line = (xs: number[]) =>
  xs.map((v, i) => (i ? 'L' : 'M') + (83 + i * 12) + ' ' + (151 - 1.3 * v)).join('');
function Scope({ index, replay }: { index: number; replay: number }) {
  const { ref, dark, steady } = usePanel();
  const needle = useRef(med[0]);
  useLayoutEffect(() => {
    const node = ref.current!,
      previous = needle.current,
      data = samples[index],
      final = med[index];
    const trace = node.querySelector('#trace')!,
      aura = node.querySelector('#aura')!,
      tip = node.querySelector('#tip')!,
      old = node.querySelector('#old')!,
      arm = node.querySelector('#needle')!;
    old.setAttribute('d', trace.getAttribute('d') ?? '');
    const t0 = performance.now();
    let job = 0;
    function sweep(now: number) {
      const t = steady ? 1 : clamp((now - t0) / 1450);
      const u = clamp(t * 1.23),
        f = 24 * u,
        n = Math.min(23, Math.floor(f)),
        v = data[n] + (data[n + 1] - data[n]) * (f - n);
      const x = 83 + 12 * f,
        y = 151 - 1.3 * v;
      const live = u === 1 ? line(data) : line(data.slice(0, n + 1)) + 'L' + x + ' ' + y;
      trace.setAttribute('d', live);
      aura.setAttribute('d', live);
      old.setAttribute('opacity', String(0.29 * (1 - ease(t * 2.35))));
      tip.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
      tip.setAttribute('opacity', String(1 - ease((t - 0.77) / 0.19)));
      const k = t * 12,
        dwell = 1 - Math.exp(-k * 0.76) * (Math.cos(k) + 0.69 * Math.sin(k));
      needle.current = t >= 1 ? final : previous + (final - previous) * dwell;
      arm.setAttribute('transform', 'rotate(' + ((needle.current - 40) * 0.0157 * 180) / Math.PI + ' 494 159)');
      if (t < 1) job = requestAnimationFrame(sweep);
    }
    sweep(t0);
    return () => cancelAnimationFrame(job);
  }, [index, dark, steady, replay]);
  return (
    <div
      ref={ref}
      className="instrument"
      id="scope"
      role="img"
      aria-label={
        states[index] +
        ' example. Median response ' +
        med[index] +
        ' milliseconds. Idle reference ' +
        med[0] +
        ' milliseconds.'
      }
    >
      <Panel art={dark ? graphite : silver} />
    </div>
  );
}
export default function TechnicalReportView() {
  const [index, choose] = useState(2),
    [replay, setReplay] = useState(0);
  return (
    <article className="arrive" id="method">
      <h1>How SpeedQX works</h1>
      <section className="feature">
        <div className="copy">
          <span className="note">Simulated example</span>
          <h2>Why a video call can lag</h2>
          <p id="inspect" role="status">
            {index === 0 ? (
              <>
                With no transfers, a reply takes <strong>{med[0]} ms</strong>.
              </>
            ) : (
              <>
                {index === 1 ? 'Downloading an update' : 'A cloud backup'} adds{' '}
                <strong>{med[index] - med[0]} ms</strong> of delay.
              </>
            )}
          </p>
          <div className="rowLabel">
            <Options
              options={states.map((state, i) => (
                <span key={state}>
                  {state}
                  <strong>{med[i]} ms</strong>
                </span>
              ))}
              label="Example network load"
              index={index}
              choose={choose}
              style="conditions"
            />
            <button className="replay" onClick={() => setReplay((n) => n + 1)}>
              <Icon name="replay" />
              Replay
            </button>
          </div>
        </div>
        <Scope index={index} replay={replay} />
      </section>
      <div className="articles line">
        {guide.sections.map((s) => (
          <section key={s.title}>
            <h3>{s.title}</h3>
            {s.paragraphs.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </section>
        ))}
        <section>
          <h3>Test limits</h3>
          {(['fast', 'full'] as const).map((mode) => (
            <p key={mode}>
              {mode === 'fast' ? 'Quick' : 'Deep'} · {estimate(mode)} · {bytes(profiles[mode].defaultMaxBytes)}{' '}
              by default. Time limit {timer(profiles[mode].capMs)} (min:sec).
            </p>
          ))}
        </section>
        <section>
          <h3>{guide.version}</h3>
          <p>{guide.lead}</p>
          {guide.links.map((link) => (
            <p key={link.url}>
              <a href={link.url} rel="noreferrer" target="_blank">
                {link.title}
              </a>
            </p>
          ))}
        </section>
      </div>
    </article>
  );
}
