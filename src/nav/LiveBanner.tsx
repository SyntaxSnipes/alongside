import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Alert, Check, Close, Device, Pin, Play, Report, Speaker } from '../app/icons';
import { inertOthers } from '../app/inert';
import { DemoTag } from '../app/SimulatedBanner';
import { useSite } from '../app/site-context';
import type { Place, StepFreeEntrance } from '../core/schema';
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

const ENTRANCE_TEXT: Record<StepFreeEntrance, string> = {
  verified: 'The team checked that this entrance is step-free.',
  reported: 'The university reports a step-free entrance here; the team has not checked it yet.',
  not_step_free: 'This entrance has a step: the team recorded it.',
  unknown: 'Nobody has checked yet whether this entrance is step-free.',
};

/**
 * While live (design B5), full screen like a car navigation app: the next turn in a large banner on
 * top, a compact bar at the bottom (time left, "More", the two main buttons), and the map filling
 * the screen behind both. In the page the map comes last, so the words are read and reached first.
 * On arrival the banner becomes the B6 arrival card. Everything else on the page is inert while
 * this covers it.
 */
export function LiveBanner({
  live,
  nav,
  onEnd,
  onReport,
  toPlace,
  offline,
  map,
}: {
  live: LiveNav;
  nav: NavResult;
  onEnd: () => void;
  /** "Report a barrier here": the "Blocked here" flow for the current step. */
  onReport: () => void;
  toPlace: Place | undefined;
  /** True when nothing is being downloaded (no satellite tiles). */
  offline: boolean;
  /** The map, told how much of it the banner and the bottom bar cover. */
  map: (insets: { top: number; bottom: number }) => ReactNode;
}) {
  const { state, status } = live;
  const head = useRef<HTMLParagraphElement>(null);
  const arrived = status === 'arrived';
  const arrivedRef = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [insets, setInsets] = useState({ top: 0, bottom: 0 });
  useEffect(() => head.current?.focus(), []);
  useEffect(() => {
    if (arrived) arrivedRef.current?.focus();
  }, [arrived]);
  const { demo } = useSite();
  // Covers the page: keep focus and screen readers inside, as a dialog would.
  useEffect(() => (panel.current ? inertOthers(panel.current) : undefined), []);
  // The map centres in the space the banner and the bar leave free.
  useEffect(() => {
    const t = top.current;
    const b = bottom.current;
    if (!t || !b) return;
    const measure = () => setInsets({ top: Math.round(t.getBoundingClientRect().bottom), bottom: Math.round(window.innerHeight - b.getBoundingClientRect().top) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(t);
    ro.observe(b);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  const current = nav.steps[state.step] ?? nav.steps[0]!;
  const next = nav.steps[state.step + 1];
  const after = nav.steps[state.step + 2];
  const remaining = live.line ? Math.max(0, live.line.lengthM - state.alongM) : 0;
  const speed = NAV_DEFAULTS.walkingSpeedMps.value;
  const minutesLeft = Math.max(1, Math.ceil(remaining / speed / 60));
  const eta = new Date(Date.now() + (remaining / speed) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const door = toPlace?.entrances.length === 1 ? toPlace.entrances[0] : undefined;
  const doorName = door?.name ?? (toPlace && toPlace.entrances.length > 1 ? `${toPlace.entrances.length} entrances` : 'Main entrance');
  const vars = { '--map-inset-top': `${insets.top}px`, '--map-inset-bottom': `${insets.bottom}px` } as CSSProperties;
  return (
    <section className="live-panel" aria-label="Live navigation" ref={panel} style={vars}>
      <div className="live-top" ref={top}>
        {demo && <DemoTag />}
        {arrived ? (
          <div className="arrival-card">
            <span className="icon-tile lime">
              <Check size={26} />
            </span>
            <div>
              <h3 className="arrival-title" tabIndex={-1} ref={arrivedRef}>
                You’ve arrived
              </h3>
              <p className="arrival-sub">
                {nav.to} · {doorName}
              </p>
            </div>
            <p className="visually-hidden">You have arrived at {nav.to}.</p>
          </div>
        ) : (
          <div className="turn-banner live-banner">
            {live.simulated && <p className="sim-badge">SIMULATED walk: the position is not a real GPS fix</p>}
            <div className="turn-live">
              <span className="icon-tile lime">
                <StepIcon step={next ?? current} />
              </span>
              <div>
                <p className="live-distance" tabIndex={-1} ref={head}>
                  {state.toNextM !== null ? `In ${dist(state.toNextM)}` : 'Now'}
                </p>
                <p className="turn-text">{next ? next.text : current.text}</p>
                <p className="turn-eyebrow">
                  Step {state.step + 1} of {nav.steps.length}
                  {status === 'waiting' ? ' · waiting for GPS' : ` · ${dist(remaining)} to go`}
                </p>
              </div>
            </div>
          </div>
        )}
        {!arrived && state.offRoute && <p className="live-status">Off the route: more than 20 m from it on two readings in a row.</p>}
        {!arrived && live.message && <p className="live-status">{live.message}</p>}
        {!arrived && live.reroutes > 0 && !live.message && (
          <p className="live-status quiet">
            New route from your position ({live.reroutes === 1 ? 'once' : `${live.reroutes} times`}), with the same options and your blocked paths.
          </p>
        )}
      </div>

      <div className="live-bottom" ref={bottom}>
        {arrived ? (
          <>
            <div className="info-row">
              <span className="icon-tile">
                <Pin size={20} />
              </span>
              <span>
                <strong>{doorName === 'Main entrance' || door?.name ? doorName : 'Entrances'}</strong>
                <span className="row-sub">
                  {door?.stepFreeEntrance
                    ? ENTRANCE_TEXT[door.stepFreeEntrance]
                    : 'Check the entrance before relying on it: step-free access is recorded per entrance on the owner dashboard.'}
                </span>
              </span>
            </div>
            <h3 className="ask-title">Was the entrance accessible?</h3>
            <p className="hint">Tell the audit team if something has changed or needs attention. Reports stay on this device until they are exported.</p>
            <div className="action-bar">
              <button type="button" className="primary" onClick={onEnd}>
                <Check size={18} />
                Done
              </button>
              <a className="button-link" href="#/audit">
                <Report size={18} />
                Report an issue
              </a>
            </div>
          </>
        ) : (
          <>
            <div className="live-bar-top">
              <p className="live-eta">
                <strong className="eta-left">{minutesLeft} min left</strong>
                <span className="row-sub">
                  {dist(remaining)} · <span className="visually-hidden">arrive at about </span>
                  <span aria-hidden="true">ETA </span>
                  {eta}
                </span>
              </p>
              <details className="live-more">
                <summary>More</summary>
                <div className="live-more-body">
                  <ul className="pill-row" aria-label="Status">
                    {live.simulated && <li className="pill pill-sim">SIMULATED</li>}
                    {offline && (
                      <li className="pill pill-lime">
                        <Check size={16} /> Works offline
                      </li>
                    )}
                    <li className="pill">
                      <Device size={16} />{' '}
                      {live.wake === 'on'
                        ? 'The screen stays on while navigating.'
                        : live.wake === 'refused'
                          ? 'The browser would not keep the screen on, so it may lock while you walk.'
                          : live.wake === 'unsupported'
                            ? 'This browser cannot keep the screen on, so it may lock while you walk.'
                            : 'The screen may lock while you walk.'}
                    </li>
                    {canSpeak() && (
                      <li>
                        <button type="button" className="pill pill-button" aria-pressed={live.voice} onClick={() => live.setVoice(!live.voice)}>
                          <Speaker size={16} /> Read aloud
                        </button>
                      </li>
                    )}
                  </ul>
                  <div className="info-row">
                    <span className="icon-tile">
                      <StepIcon step={after ?? current} />
                    </span>
                    <span>
                      <strong>{after ? `Then: ${after.text}` : `Next stop: ${nav.to}`}</strong>
                      <span className="row-sub turn-conf">
                        Now: {current.text} {current.kind !== 'arrive' && current.confidenceText}
                      </span>
                    </span>
                  </div>
                  {live.simulated && (
                    <div className="sim-controls">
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
                    </div>
                  )}
                  <p className="hint">
                    Time at {speed} m/s, a placeholder walking speed. Moves on by itself as {live.simulated ? 'the simulated position' : 'you'} reach
                    {live.simulated ? 'es' : ''} each step. The map starts north up.
                  </p>
                  <h4 className="live-steps-h">All steps</h4>
                  <ol className="live-steps">
                    {nav.steps.map((st, i) => (
                      <li key={i} aria-current={i === state.step ? 'step' : undefined}>
                        {st.text}
                      </li>
                    ))}
                  </ol>
                </div>
              </details>
            </div>
            <div className="action-bar">
              <button type="button" className="primary" onClick={onReport}>
                <Report size={18} />
                Report a barrier here
              </button>
              <button type="button" onClick={onEnd}>
                <Close size={18} />
                End navigation
              </button>
            </div>
          </>
        )}
      </div>

      <div className="live-map-card">{map(insets)}</div>
      {/* Read by screen readers when it changes: new step, the warning before a turn, off route, new route, arrival. */}
      <p className="visually-hidden" aria-live="polite" aria-atomic="true">
        {live.announcement}
      </p>
    </section>
  );
}
