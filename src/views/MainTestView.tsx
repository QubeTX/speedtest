import { useState, useLayoutEffect } from 'react';
import { Link } from 'react-router-dom';
import { useSpeedTestContext } from '../store/SpeedTestContext';
import { useInstrumentReset } from '../hooks/useInstrumentReset';
import { bytes, currentStep, instrumentText, readResult, type Live } from '../presentation/readings';
import { profiles, estimate } from '../presentation/method';
import { Dialog, Icon, policy } from '../presentation/Controls';
import TapeMechanism from '../components/mechanism/TapeMechanism';
import MorphText from '../presentation/MorphText';
import Readouts from '../components/data/Readouts';
import Advanced from '../components/data/Advanced';

function clickSound() {
  try {
    const ctx = new AudioContext();
    const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.066), ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++)
      samples[i] = (Math.random() - 0.5) * 0.35 * Math.exp(-i / (ctx.sampleRate * 0.008));
    const src = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter();
    filter.frequency.value = 1600;
    src.buffer = buffer;
    src.connect(filter).connect(ctx.destination);
    src.onended = () => void ctx.close();
    src.start();
  } catch {
    /* Optional feedback must never affect the test. */
  }
}
// Each point is one collector update. Keep gaps blank and reset on a new step.
function TransferHistory({ progress }: { progress: Live }) {
  const [series, set] = useState<{ time: number; value: number | null }[]>([]);
  const { value, direction, progress: percent } = currentStep(progress);
  const time = progress.runData?.elapsedMs;
  useLayoutEffect(() => {
    if (!direction || time == null || percent === 0) return;
    set((prev) => (prev[prev.length - 1]?.time === time ? prev : [...prev.slice(-27), { time, value }]));
  }, [direction, time, value, percent]);
  if (!direction || series.length === 0) return null;
  const peak = Math.max(1, ...series.map((p) => p.value ?? 0));
  const right = series[series.length - 1].time;
  return (
    <svg className="history" viewBox="0 0 322 42" aria-hidden="true">
      <path
        stroke="currentColor"
        strokeWidth=".6"
        opacity=".32"
        d="M0 39H322 M0 21H322 M0 3H322"
        strokeDasharray="2 4"
      />
      {series.map((p) =>
        p.value === null ? null : (
          <rect
            key={p.time}
            x={313 - (right - p.time) * 0.023}
            y={38 - (p.value / peak) * 34}
            width="8"
            height={2 + (p.value / peak) * 34}
            rx="1.6"
            fill="currentColor"
            opacity={p.time === right ? 1 : 0.6}
          />
        ),
      )}
    </svg>
  );
}

function counterBytes(n: number) {
  const [amount, unit] = bytes(n).split(' ');
  return unit === 'B' ? amount + ' B' : instrumentText(amount) + ' ' + unit;
}

function TestOptions({ limit }: { limit: number }) {
  const { settings, updateSettings } = useSpeedTestContext();
  const [review, setReview] = useState(false);
  const sharing = settings.dataPolicyAccepted === true;
  return (
    <div className="test-options">
      <Link className="limit" to="/settings">
        Data limit <b>{bytes(limit)}</b>
        <span aria-hidden="true">›</span>
      </Link>
      <button
        className="toggle"
        role="switch"
        aria-label="Include M-Lab"
        aria-checked={sharing}
        aria-haspopup={sharing ? undefined : 'dialog'}
        onClick={(event) => {
          if (sharing) return updateSettings({ dataPolicyAccepted: false });
          event.currentTarget.focus({ preventScroll: true });
          setReview(true);
        }}
      >
        M-Lab <span className="lever" />
      </button>
      {sharing && <p className="consent">Your IP address and results will be public. {policy}</p>}
      {review && (
        <Dialog name="Include M-Lab?" close={() => setReview(false)}>
          <p>M-Lab adds another test network. It publishes your IP address and test results. {policy}</p>
          <button
            className="confirm-sharing"
            onClick={() => {
              updateSettings({ dataPolicyAccepted: true });
              setReview(false);
            }}
          >
            Agree and enable M-Lab
          </button>
        </Dialog>
      )}
    </div>
  );
}

export default function MainTestView() {
  const { phase, progress, result, settings, updateSettings, startTest, stopTest, resetTest, lastProfile } =
    useSpeedTestContext();
  const reset = useInstrumentReset(resetTest);
  const [advanced, setAdvanced] = useState(false),
    [stopping, setStopping] = useState(false);
  const display = result ?? reset.retainedResult,
    summary = readResult(display),
    run = summary?.record;
  const active = !['idle', 'complete', 'error'].includes(phase);
  const profile = active || display ? lastProfile : settings.testProfile;
  const label = profile === 'fast' ? 'Quick' : 'Deep';
  const limit = settings.maxBytes ?? profiles[profile].defaultMaxBytes;
  const { step, runData } = progress as Live;
  const action = () => {
    if (settings.soundEffects) clickSound();
    if (active) {
      setStopping(true);
      stopTest();
      return;
    }
    setStopping(false);
    if (result && !summary?.failed) reset.beginReset(result);
    else void startTest(profile);
  };
  const handle =
    reset.resetStage === 'rewind'
      ? 'Rewinding'
      : active
        ? stopping
          ? 'Stopping…'
          : 'Stop'
        : summary?.failed
          ? 'Retry test'
          : display
            ? 'New test'
            : phase === 'error'
              ? 'Retry'
              : 'Start test';
  return (
    <section ref={reset.instrumentRef} className="test-page arrive" aria-label="Speed test">
      <div className="console">
        <TapeMechanism
          phase={phase}
          progress={progress}
          unit={settings.speedUnit}
          status={summary?.status}
          elapsed={run?.elapsedMs}
          rewind={reset.resetStage === 'rewind'}
          stopped={!!run && run.stopReason !== 'complete'}
          stopping={active && stopping}
        />
        <div className="actions" data-reset={reset.resetStage}>
          <h1>
            <MorphText>
              {summary?.failed
                ? 'No readings'
                : display
                  ? 'Test results'
                  : active
                    ? label + ' test'
                    : 'Internet speed test'}
            </MorphText>
          </h1>
          {display && summary && run ? (
            <div className="finished">
              {!summary.failed && (
                <p>
                  {label} test · <b>{bytes(run.bytesTransferred)}</b> confirmed
                </p>
              )}
              {summary.partial && (
                <p role="status">
                  {run.stopReason === 'byte-limit' ? (
                    <>
                      The test reached its {bytes(run.byteLimit)} data limit.{' '}
                      <Link to="/settings">Review data limit</Link>
                    </>
                  ) : run.stopReason === 'complete' && summary.limitedDirection ? (
                    <>
                      A {summary.limitedDirection} pass used its data allowance before enough samples arrived.{' '}
                      <Link to="/settings">Review data limit</Link>
                    </>
                  ) : (
                    summary.explanation
                  )}
                </p>
              )}
              {summary.variation && <p role="status">{summary.variation}</p>}
              <button
                className="advanced-key"
                disabled={reset.resetting}
                aria-haspopup="dialog"
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  setAdvanced(true);
                }}
              >
                <i />
                Advanced
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M1 12h5l3-8 5 16 3-8h6" stroke="currentColor" strokeWidth="2" fill="none" />
                </svg>
              </button>
            </div>
          ) : active ? (
            <div className="tracking">
              {step && (
                <strong className="mobile-stage">
                  {phase === 'discovering' ? 'Connecting' : currentStep(progress).title}
                </strong>
              )}
              <p>
                {step
                  ? 'Step ' + step.index + ' of ' + step.count + ' · ' + currentStep(progress).source
                  : phase === 'latency'
                    ? 'Checking idle response time'
                    : progress.currentProvider || 'Finding available networks'}
              </p>
              {step && progress.serverName && <small>{progress.serverName}</small>}
              {step && <TransferHistory key={currentStep(progress).key} progress={progress} />}
              {runData && (
                <>
                  <progress
                    aria-label="Data budget used or reserved"
                    max={runData.byteLimit}
                    value={runData.budgetBytes}
                  />
                  <div className="counter">
                    <span>Confirmed</span>
                    <b>{counterBytes(runData.confirmedBytes)}</b>
                  </div>
                  <div className="counter">
                    <span>Used or reserved</span>
                    <b>
                      {counterBytes(runData.budgetBytes)} / {bytes(runData.byteLimit)}
                    </b>
                  </div>
                </>
              )}
            </div>
          ) : phase === 'complete' ? (
            <p>Finishing measurements…</p>
          ) : (
            <>
              <fieldset className="profiles">
                <legend className="sr">Test mode</legend>
                {(['fast', 'full'] as const).map((mode) => (
                  <label key={mode}>
                    <input
                      type="radio"
                      name="profile"
                      checked={profile === mode}
                      onChange={() => updateSettings({ testProfile: mode })}
                    />
                    <span>
                      {mode === 'fast' ? 'Quick' : 'Deep'}
                      <small>{estimate(mode)}</small>
                    </span>
                  </label>
                ))}
              </fieldset>
              <TestOptions limit={limit} />
              {phase === 'error' && <p role="alert">{progress.error}</p>}
            </>
          )}
          <button
            className={'transport-key ' + (active ? 'stop' : '')}
            disabled={reset.resetting || (active && stopping) || (phase === 'complete' && !display)}
            aria-label={
              reset.resetting
                ? 'Resetting speed test'
                : active
                  ? 'stop speed test'
                  : summary?.failed
                    ? 'Retry test'
                    : display
                      ? 'new test speed test'
                      : 'start speed test'
            }
            onClick={action}
          >
            {display ? (
              <Icon name="replay" />
            ) : (
              <span aria-hidden="true" className={active ? 'square' : 'play'} />
            )}
            <MorphText centered>{handle}</MorphText>
          </button>
        </div>
      </div>
      <Readouts values={summary?.values} unit={settings.speedUnit} live={active ? progress : undefined} />
      {advanced && result && run && (
        <Advanced result={result} run={run} unit={settings.speedUnit} close={() => setAdvanced(false)} />
      )}
    </section>
  );
}
