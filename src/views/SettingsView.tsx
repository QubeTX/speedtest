import { useNetworkInfo } from '../hooks/useNetworkInfo';
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useSpeedTestContext } from '../store/SpeedTestContext';
import { useAppearance } from '../presentation/Appearance';
import { Icon, Toggle, Options, policy } from '../presentation/Controls';
import type { icons } from '../presentation/icons';
import { profiles } from '../presentation/method';
import { bytes } from '../presentation/readings';
import { usePanel } from '../components/mechanism/usePanel';
import AppStoreBadge from '../components/layout/AppStoreBadge';
import { Panel } from '../components/mechanism/TapeMechanism';
import { clamp } from '../components/mechanism/transport';
import silver from '../components/mechanism/dial-silver.svg?raw';
import graphite from '../components/mechanism/dial-graphite.svg?raw';

const limits = [undefined, 1e9, 5e9, 20e9];
const names = limits.map((limit) => (limit ? bytes(limit) : 'Default'));
const units = ['auto', 'Mbps', 'Kbps', 'Gbps'] as const;
const finishes = ['System', 'Light', 'Dark'] as const;
const last = limits.length - 1;
const degreesPerStep = 240 / last;
const pixelsPerStep = (370 - 82) / last;
const position = (index: number) => Math.max(0, Math.min(last, index));
const bounded = (index: number) => Math.round(position(index));
function dialAt(e: PointerEvent<HTMLDivElement>) {
  const r = e.currentTarget.getBoundingClientRect(),
    dx = e.clientX - r.left - r.width / 2,
    dy = e.clientY - r.top - r.height / 2;
  return { a: (Math.atan2(dx, -dy) * 180) / Math.PI, edge: Math.hypot(dx, dy) / r.width };
}
function Dial({
  index,
  change,
  defaultName,
}: {
  index: number;
  change: (i: number) => void;
  defaultName: string;
}) {
  const { ref, dark, steady } = usePanel();
  const tune = useRef(index),
    anim = useRef(0);
  const drag = useRef<{
    x: number;
    y: number;
    at: number;
    radial: boolean;
    angle: number;
    turn: number;
    moved: boolean;
  } | null>(null);
  const [revision, bump] = useState(0);
  function turn(angle: number, carriage = angle) {
    const node = ref.current!,
      a = -120 + degreesPerStep * angle;
    tune.current = angle;
    for (const id of ['#lug', '#grip']) node.querySelector(id)!.setAttribute('transform', 'rotate(' + a + ')');
    const x = 82 + pixelsPerStep * carriage;
    node.querySelector('#carriage')!.setAttribute('transform', 'translate(' + x + ' 0)');
  }
  useLayoutEffect(() => {
    const from = tune.current,
      t0 = performance.now(),
      distance = Math.abs(index - from),
      duration = 310 + 60 * distance;
    if (drag.current) return;
    if (steady || distance < 0.01) {
      turn(index);
      return;
    }
    function step(now: number) {
      const t = clamp((now - t0) / duration);
      const p = 1 - Math.exp(-7 * t) * (1 + 7 * t),
        v = clamp((t - 0.038) / 0.962);
      const detent = Math.exp(-((1 - t) * 8)) * Math.sin(14 * (1 - t)) * 0.031;
      const dial = from + (index - from) * p + Math.sign(index - from) * detent;
      const carriage =
        from +
        (index - from) * (1 - Math.exp(-7.7 * v) * (1 + 7.7 * v)) +
        0.021 * Math.sin(15 * v) * Math.pow(v, 3);
      if (t < 1) {
        turn(dial, carriage);
        anim.current = requestAnimationFrame(step);
      } else turn(index);
    }
    anim.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(anim.current);
  }, [index, revision, dark, steady]);
  return (
    <div
      className="instrument"
      id="radio"
      ref={ref}
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect(),
          x = ((e.clientX - rect.left) / rect.width) * 620,
          y = ((e.clientY - rect.top) / rect.height) * 216;
        if (x > 35 && x < 406 && y > 59 && y < 165) change(bounded((x - 82) / pixelsPerStep));
      }}
    >
      <Panel art={dark ? graphite : silver} />
      <div
        role="slider"
        className="tuner"
        tabIndex={0}
        aria-label="Data limit dial"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index}
        aria-valuetext={index ? names[index] : defaultName}
        onKeyDown={(e) => {
          const keys: Record<string, number> = {
            Home: 0,
            End: last,
            ArrowDown: index - 1,
            ArrowLeft: index - 1,
            ArrowUp: index + 1,
            ArrowRight: index + 1,
          };
          if (Object.prototype.hasOwnProperty.call(keys, e.key)) {
            e.preventDefault();
            change(bounded(keys[e.key]));
          }
        }}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.focus({ preventScroll: true });
          const q = dialAt(e);
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            at: tune.current,
            radial: q.edge > 0.24,
            angle: q.a,
            turn: tune.current,
            moved: false,
          };
          cancelAnimationFrame(anim.current);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const dx = e.clientX - d.x,
            dy = e.clientY - d.y;
          if (Math.hypot(dx, dy) > 3) d.moved = true;
          if (!d.moved) return;
          const q = dialAt(e);
          if (d.radial && q.edge > 0.08) {
            const delta = ((q.a - d.angle + 540) % 360) - 180;
            d.turn = position(d.turn + delta / degreesPerStep);
            d.angle = q.a;
          }
          const next = d.radial ? d.turn : position(d.at + (dx - dy) / (e.currentTarget.clientWidth * 0.52));
          turn(steady ? Math.round(next) : next);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const q = dialAt(e);
          const next = d.moved
            ? bounded(tune.current)
            : q.edge < 0.14
              ? index
              : bounded((q.a + 120) / degreesPerStep);
          drag.current = null;
          change(next);
          bump((n) => n + 1);
        }}
        onLostPointerCapture={() => {
          if (drag.current) {
            drag.current = null;
            bump((n) => n + 1);
          }
        }}
      />
    </div>
  );
}
function Row({
  icon,
  title,
  description,
  children,
  choices = false,
}: {
  icon: keyof typeof icons;
  title: string;
  description: ReactNode;
  children: ReactNode;
  choices?: boolean;
}) {
  return (
    <div className={'setting line' + (choices ? ' units' : '')}>
      <div className="rtitle">
        <Icon name={icon} />
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
      </div>
      {children}
    </div>
  );
}
export default function SettingsView() {
  const network = useNetworkInfo();
  const { settings, updateSettings } = useSpeedTestContext();
  const { finish, change } = useAppearance();
  const index = Math.max(0, limits.indexOf(settings.maxBytes));
  const set = (i: number) => updateSettings({ maxBytes: limits[i] });
  const profile = settings.testProfile,
    cap = bytes(settings.maxBytes ?? profiles[profile].defaultMaxBytes);
  return (
    <article id="settings" className="arrive">
      <h1>Settings</h1>
      <section className="feature">
        <div className="copy">
          <h2>Data limit per test</h2>
          <p aria-live="polite">
            {index
              ? 'The next test can use up to ' + cap
              : (profile === 'fast' ? 'Quick' : 'Deep') + ' allows up to ' + cap + ' by default'}
            . Network overhead is extra.
          </p>
          <Options options={names} index={index} label="Data limit for next test" choose={set} />
        </div>
        <Dial index={index} change={set} defaultName={'Profile default, ' + cap} />
      </section>
      <Row
        title="Speed units"
        icon="units"
        description="Auto uses Mbps during the test and picks a unit for each result."
        choices
      >
        <Options
          label="Speed units"
          options={['Auto', ...units.slice(1)]}
          index={Math.max(0, units.indexOf(settings.speedUnit))}
          choose={(i) => updateSettings({ speedUnit: units[i] })}
        />
      </Row>
      <Row title="Appearance" icon="sun" description="System follows your device’s theme." choices>
        <Options
          label="Appearance"
          options={[...finishes]}
          index={finishes.indexOf(finish)}
          choose={(i) => change(finishes[i])}
        />
      </Row>
      <Row
        title="M-Lab data sharing"
        icon="shield"
        description={<>Allow M-Lab to publish your IP address and results. {policy}</>}
      >
        <Toggle
          label="M-Lab data sharing"
          checked={settings.dataPolicyAccepted === true}
          change={(dataPolicyAccepted) => updateSettings({ dataPolicyAccepted })}
        />
      </Row>
      <Row
        title="Copy results automatically"
        icon="clipboard"
        description="Copy the report, including network details, after a test."
      >
        <Toggle
          label="Copy results automatically"
          checked={settings.autoCopyResults}
          change={(autoCopyResults) => updateSettings({ autoCopyResults })}
        />
      </Row>
      <Row title="Sound effects" icon="sound" description="Play a click when you use the test controls.">
        <Toggle
          label="Sound effects"
          checked={settings.soundEffects}
          change={(soundEffects) => updateSettings({ soundEffects })}
        />
      </Row>
      {network.available && network.type && (
        <div className="setting line">
          <h3>Connection</h3>
          <p>{network.type}</p>
        </div>
      )}
      <AppStoreBadge />
    </article>
  );
}
