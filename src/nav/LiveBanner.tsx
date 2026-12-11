import { useEffect, useRef, useState } from 'react';
import { Alert, Play } from '../app/icons';
import type { NavResult } from '../core/directions';
import { NAV_DEFAULTS } from '../core/directions';
import { canSpeak } from './speech';
import { StepIcon } from './StepIcon';
import { SIM_SPEEDS, type LiveNav } from './useLiveNav';

const dist = (m: number) => (m < 50 ? `${Math.max(1, Math.round(m))} m` : `${Math.round(m / 10) * 10} m`);

/** Before live navigation starts: what it can and cannot do, and the choices. */
export function LiveSetup({
  blv,
  problem,
  onStart,
  onCancel,
}: {
  blv: boolean;
  /** Why the last start did not work, if it did not. */
  problem: string | null;
  onStart: (o: { simulate: boolean; voice: boolean }) => void;
  onCancel: () => void;
}) {
  const hasGps = typeof navigator !== 'undefined' && 'geolocation' in navigator;
  const [simulate, setSimulate] = useState(!hasGps);
  const [voice, setVoice] = useState(blv && canSpeak());
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  return (
    <section className="card live-setup" aria-labelledby="live-setup-h">
      <h3 id="live-setup-h" tabIndex={-1} ref={head}>
        Live navigation
      </h3>
      <p className="notice live-warning">
        <Alert size={18} />
        <span>
          Follows your phone's GPS and moves the steps on as you walk, rerouting if you leave the route. It is a decision aid, not a guide for travelling alone:
          phone GPS is often 5 to 20 m out, and worse between buildings; it cannot see obstacles, and it knows only the paths in this site's data. Keep using
          your usual aids and your own judgement.
        </span>
      </p>
      {problem && (
        <p className="notice problem" role="alert">
          {problem}
        </p>
      )}
      <div className="choice">
        <input type="checkbox" id="live-sim" checked={simulate} onChange={(e) => setSimulate(e.target.checked)} aria-describedby="live-sim-hint" />
        <label htmlFor="live-sim">Simulate walk (SIMULATED)</label>
      </div>
      <p className="hint" id="live-sim-hint">
        For demonstrations: a simulated position walks the route at {NAV_DEFAULTS.walkingSpeedMps.value} m/s (a placeholder speed). Your real location is not
        used.{!hasGps && ' This browser cannot give a location, so only the simulation is available.'}
      </p>
      {canSpeak() && (
        <>
          <div className="choice">
            <input type="checkbox" id="live-voice" checked={voice} onChange={(e) => setVoice(e.target.checked)} aria-describedby="live-voice-hint" />
            <label htmlFor="live-voice">Read each instruction aloud</label>
          </div>
          <p className="hint" id="live-voice-hint">
            Uses your device's built-in voice. Screen readers also announce each new instruction without this.
          </p>
        </>
      )}
      <p className="hint">Your position is used on this device only, to place you on the route.</p>
      <div className="actions">
        <button type="button" className="primary" disabled={!simulate && !hasGps} onClick={() => onStart({ simulate, voice })}>
          <Play size={18} />
          {simulate ? 'Begin simulated walk' : 'Begin'}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}

/** While live: the next instruction in large type, with the distance to it, and the controls. */
export function LiveBanner({ live, nav, onEnd }: { live: LiveNav; nav: NavResult; onEnd: () => void }) {
  const { state, status } = live;
  const head = useRef<HTMLParagraphElement>(null);
  useEffect(() => head.current?.focus(), []);
  const current = nav.steps[state.step] ?? nav.steps[0]!;
  const next = nav.steps[state.step + 1];
  const arrived = status === 'arrived';
  const remaining = live.line ? Math.max(0, live.line.lengthM - state.alongM) : 0;

  return (
    <section className="turn-banner live-banner" aria-label="Live navigation">
      {live.simulated && <p className="sim-badge">SIMULATED walk: the position is not a real GPS fix</p>}
      <div className="turn-live">
        <span className="icon-tile lime">
          <StepIcon step={arrived ? nav.steps.at(-1)! : (next ?? current)} />
        </span>
        <div>
          <p className="turn-eyebrow">
            Step {state.step + 1} of {nav.steps.length}
            {status === 'waiting' ? ' · waiting for GPS' : arrived ? ' · arrived' : ` · ${dist(remaining)} to go`}
          </p>
          <p className="live-distance" tabIndex={-1} ref={head}>
            {arrived ? 'Arrived' : state.toNextM !== null ? `In ${dist(state.toNextM)}` : 'Now'}
          </p>
          <p className="turn-text">{arrived ? `You have arrived at ${nav.to}.` : next ? next.text : current.text}</p>
          {!arrived && (
            <p className="turn-conf">
              Now: {current.text} {current.kind !== 'arrive' && current.confidenceText}
            </p>
          )}
        </div>
      </div>
      {state.offRoute && <p className="live-status">Off the route: more than 20 m from it on two readings in a row.</p>}
      {live.message && <p className="live-status">{live.message}</p>}
      {live.reroutes > 0 && !live.message && (
        <p className="turn-note">
          New route from your position ({live.reroutes === 1 ? 'once' : `${live.reroutes} times`}), with the same options and your blocked paths.
        </p>
      )}
      {!arrived && (
        <p className="turn-note">
          {live.wake === 'on'
            ? 'The screen stays on while navigating.'
            : live.wake === 'refused'
              ? 'The browser would not keep the screen on, so it may lock while you walk.'
              : live.wake === 'unsupported'
                ? 'This browser cannot keep the screen on, so it may lock while you walk.'
                : 'The screen may lock while you walk.'}
        </p>
      )}
      <p className="turn-note">Moves on by itself as {live.simulated ? 'the simulated position' : 'you'} reach{live.simulated ? 'es' : ''} each step. The map is north up.</p>
      <div className="turn-actions">
        {canSpeak() && (
          <button type="button" aria-pressed={live.voice} onClick={() => live.setVoice(!live.voice)}>
            Read aloud
          </button>
        )}
        {live.simulated && !arrived && (
          <>
            <label className="live-speed">
              Speed
              <select value={live.speed} onChange={(e) => live.setSpeed(Number(e.target.value))}>
                {SIM_SPEEDS.map((s) => (
                  <option key={s} value={s}>
                    {s === 1 ? 'Walking speed' : `${s}× walking speed`}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={live.wrongTurn}>
              Simulate a wrong turn
            </button>
          </>
        )}
        <button type="button" className="lime" onClick={onEnd}>
          End navigation
        </button>
      </div>
      {/* Read by screen readers when it changes: new step, the warning before a turn, off route, new route, arrival. */}
      <p className="visually-hidden" aria-live="polite" aria-atomic="true">
        {live.announcement}
      </p>
    </section>
  );
}
