import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useSpeedTestContext } from '../store/SpeedTestContext';
import { useInstrumentReset } from '../hooks/useInstrumentReset';
import { bytes, currentStep, readResult, type Live } from '../presentation/readings';
import { profiles, estimate } from '../presentation/method';
import { Toggle, policy, Icon } from '../presentation/Controls';
import TapeMechanism from '../components/mechanism/TapeMechanism';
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
    if (result) reset.beginReset(result);
    else void startTest(profile);
  };
  const handle = reset.resetting
    ? 'Rewinding'
    : active
      ? stopping
        ? 'Stopping…'
        : 'Stop'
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
        <div className="actions">
          <h1>{display ? 'Test results' : active ? label + ' test' : 'Internet speed test'}</h1>
          {display && summary && run ? (
            <div className="finished">
              <p>
                {label} test · {bytes(run.bytesTransferred)} confirmed
              </p>
              {summary.partial && (
                <p>
                  {run.stopReason === 'complete' ? 'Some readings are unavailable.' : summary.status + '.'} Only
                  qualified readings are shown.
                </p>
              )}
              <button
                className="advanced-key"
                disabled={reset.resetting}
                aria-haspopup="dialog"
                onClick={() => setAdvanced(true)}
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
              <p>
                {step
                  ? 'Step ' + step.index + ' of ' + step.count + ' · ' + currentStep(progress).source
                  : phase === 'latency'
                    ? 'Checking idle response time'
                    : progress.currentProvider || 'Finding available networks'}
              </p>
              {step && progress.serverName && <small>{progress.serverName}</small>}
              {runData && (
                <>
                  <progress
                    aria-label="Data budget used or reserved"
                    max={runData.byteLimit}
                    value={runData.budgetBytes}
                  />
                  <p>{bytes(runData.confirmedBytes)} confirmed</p>
                  <small>
                    {bytes(runData.budgetBytes)} of {bytes(runData.byteLimit)} used or reserved
                  </small>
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
              <Link className="limit" to="/settings">
                <Icon name="units" />
                {bytes(limit)} data limit <span aria-hidden="true">›</span>
              </Link>
              <div className="opt">
                <strong>Include M-Lab</strong>
                <Toggle
                  label="Include M-Lab"
                  checked={settings.dataPolicyAccepted === true}
                  change={(dataPolicyAccepted) => updateSettings({ dataPolicyAccepted })}
                />
              </div>
              <p className="consent">M-Lab publishes your IP address and results. {policy}</p>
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
            {handle}
          </button>
        </div>
      </div>
      <Readouts values={summary?.values} unit={settings.speedUnit} />
      {advanced && result && run && (
        <Advanced result={result} run={run} unit={settings.speedUnit} close={() => setAdvanced(false)} />
      )}
    </section>
  );
}
