import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LoadedPack } from '../app/sites';
import { AUDIT_DEFAULTS } from '../core/audit-config';
import type { MapModel, XY } from '../core/dashboard';
import { endNearSnap, navigate, NAV_DEFAULTS, type NavEnd, type NavOptions, type NavResult } from '../core/directions';
import {
  advance,
  bearingDeg,
  initialLive,
  leadIn,
  liveConfig,
  mapProjection,
  routeLine,
  simulatedFix,
  wrongTurnPoint,
  type Fix,
  type LiveState,
  type RouteLine,
} from '../core/live-nav';
import type { MetricsContext } from '../core/metrics';
import { speak, stopSpeaking } from './speech';

// The browser side of live navigation: GPS (or the walk simulator) in, announcements and
// reroutes out. Where the person is on the route, and when that counts as off it, is decided by
// the pure functions in src/core/live-nav.ts, which are unit tested.

export type LiveStatus = 'off' | 'waiting' | 'running' | 'arrived';
/** Whether the screen is being kept on (Screen Wake Lock API) while navigating. */
export type WakeState = 'off' | 'on' | 'unsupported' | 'refused';

export interface Position {
  xy: XY;
  /** Direction of travel, degrees clockwise from north; null until known. */
  headingDeg: number | null;
  accuracyM: number | null;
}

/** What the map needs to draw the position between two updates. */
export interface Motion {
  /** The latest position the navigation logic has seen. */
  pos: Position;
  /** Simulator on the route only: where the last tick put it, and its speed along the line. */
  walk: { line: RouteLine; tickM: number; mps: number } | null;
}

interface Args {
  loaded: LoadedPack;
  ctx: MetricsContext;
  model: MapModel;
  /** The route being shown, if any. */
  nav: NavResult | null;
  toEnd: NavEnd | null;
  opts: NavOptions;
  personal: ReadonlySet<string>;
  /** A new route was found from the person's position: show it in place of the old one. */
  onReroute: (nav: NavResult, start: NavEnd & { offsetM: number }) => void;
}

/** Simulated seconds per real second the simulator can run at. */
export const SIM_SPEEDS = [1, 5, 20] as const;

const metres = (m: number) => (m < 50 ? `${Math.max(1, Math.round(m))} metres` : `${Math.round(m / 10) * 10} metres`);

export function useLiveNav(a: Args) {
  const cfg = useMemo(liveConfig, []);
  const proj = useMemo(() => mapProjection(a.loaded.pack.meta.projection), [a.loaded.pack]);
  const [lead, setLead] = useState<{ nav: NavResult; pts: XY[] } | null>(null);
  const line = useMemo<RouteLine | null>(
    () => (a.nav?.route ? routeLine(a.nav, a.model, lead?.nav === a.nav ? lead.pts : []) : null),
    [a.nav, a.model, lead],
  );

  const [status, setStatus] = useState<LiveStatus>('off');
  const [simulated, setSimulated] = useState(false);
  const [speed, setSpeedState] = useState<number>(1);
  const [voice, setVoiceState] = useState(false);
  const [state, setState] = useState<LiveState>(initialLive);
  const [pos, setPos] = useState<Position | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [reroutes, setReroutes] = useState(0);
  const [wake, setWake] = useState<WakeState>('off');
  const wakeLock = useRef<WakeLockSentinel | null>(null);

  // Latest values for the GPS and timer callbacks, which outlive a render.
  const args = useRef(a);
  args.current = a;
  const lineRef = useRef(line);
  lineRef.current = line;
  const r = useRef({
    state: initialLive(),
    pos: null as Position | null,
    status: 'off' as LiveStatus,
    voice: false,
    speed: 1,
    simulated: false,
    lastRerouteS: -Infinity,
    aheadStep: -1,
    simAlongS: 0,
    simClockS: 0,
    simOnRoute: false,
    wrongAt: null as XY | null,
    timer: null as ReturnType<typeof setInterval> | null,
    watch: null as number | null,
  });

  const say = useCallback((text: string) => {
    setAnnouncement(text);
    if (r.current.voice) speak([text], () => {});
  }, []);

  /** Keep the screen on while navigating, so the phone does not lock mid-route. */
  const keepAwake = useCallback(async () => {
    const wl = typeof navigator !== 'undefined' ? navigator.wakeLock : undefined;
    if (!wl?.request) return setWake('unsupported');
    if (wakeLock.current && !wakeLock.current.released) return setWake('on');
    try {
      const lock = await wl.request('screen');
      // Navigation ended while the request was pending: do not keep the screen on.
      if (r.current.status === 'off' || r.current.status === 'arrived') {
        void lock.release().catch(() => {});
        return;
      }
      wakeLock.current = lock;
      setWake('on');
      // The browser drops the lock when the page is hidden; it is asked for again when it is shown.
      lock.addEventListener('release', () => {
        if (wakeLock.current === lock) setWake('off');
      });
    } catch {
      setWake('refused');
    }
  }, []);
  const letSleep = useCallback(() => {
    const lock = wakeLock.current;
    wakeLock.current = null;
    setWake('off');
    if (lock && !lock.released) void lock.release().catch(() => {});
  }, []);

  const halt = useCallback(() => {
    letSleep();
    const s = r.current;
    if (s.timer !== null) clearInterval(s.timer);
    if (s.watch !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) navigator.geolocation.clearWatch(s.watch);
    s.timer = null;
    s.watch = null;
  }, [letSleep]);

  const setStatusBoth = (st: LiveStatus) => {
    r.current.status = st;
    setStatus(st);
  };

  /** Off the route: a new route from where the person is, with the same options and personal blocks. */
  const reroute = (xy: XY, nowS: number) => {
    const s = r.current;
    const { loaded, ctx, model, toEnd, opts, personal, onReroute } = args.current;
    s.lastRerouteS = nowS;
    if (!toEnd) return;
    const maxM = AUDIT_DEFAULTS.maxSnapM.value;
    const snap = loaded.snap.nearest(proj.toLatLon(xy), maxM);
    if (!snap) {
      const text = `You are more than ${maxM} m from any mapped path of this site, so no new route can be found. Head back towards the route shown on the map.`;
      setMessage(text);
      say(text);
      return;
    }
    const start = endNearSnap(ctx, snap, 'your position');
    const n = navigate(ctx, start, toEnd, { ...opts, personalBlocked: personal });
    if (!n.route) {
      const text = `No route found from here${n.blocked ? `: ${n.blocked.text}` : '.'}`;
      setMessage(text);
      say(text);
      return;
    }
    const e = ctx.g.edges[ctx.g.edgeIndex.get(snap.edgeId)!]!;
    const pts = leadIn(model.edgeById.get(snap.edgeId) ?? [], snap.t, start.kind === 'node' && start.nodeId === e.from);
    lineRef.current = routeLine(n, model, pts); // fixes that arrive before the next render use the new route
    s.state = initialLive();
    s.aheadStep = -1;
    s.simAlongS = 0;
    s.wrongAt = null;
    setLead({ nav: n, pts });
    setState(s.state);
    setReroutes((k) => k + 1);
    setMessage(n.blocked ? `New route from your position, but note: ${n.blocked.text}` : null);
    say(`New route from your position. ${n.steps[0]?.text ?? ''}`);
    onReroute(n, start);
  };

  /** One position fix in. */
  const feed = (fix: Fix & { headingDeg?: number | null }, nowS: number) => {
    const s = r.current;
    const L = lineRef.current;
    if (!L || s.status === 'off' || s.status === 'arrived') return;
    const steps = args.current.nav?.steps ?? [];
    const prev = s.state;
    const next = advance(L, prev, fix, cfg);
    s.state = next;
    setState(next);

    const moved = s.pos ? Math.hypot(fix.xy[0] - s.pos.xy[0], fix.xy[1] - s.pos.xy[1]) : 0;
    const heading = fix.headingDeg ?? (s.pos && moved >= 3 ? bearingDeg(s.pos.xy, fix.xy) : (s.pos?.headingDeg ?? null));
    s.pos = { xy: fix.xy, headingDeg: heading, accuracyM: fix.accuracyM };
    setPos(s.pos);
    if (s.status === 'waiting') setStatusBoth('running');

    if (next.arrived && !prev.arrived) {
      halt();
      setStatusBoth('arrived');
      say(`You have arrived at ${args.current.nav?.to ?? 'the destination'}.`);
      return;
    }
    if (next.step !== prev.step) {
      say(`Step ${next.step + 1} of ${steps.length}. ${steps[next.step]!.text}`);
    } else if (next.toNextM !== null && next.toNextM <= cfg.announceAheadM && s.aheadStep !== next.step && steps[next.step + 1]) {
      s.aheadStep = next.step;
      say(`In ${metres(next.toNextM)}: ${steps[next.step + 1]!.text}`);
    }
    if (next.poorFix && !prev.poorFix) setMessage(`The GPS signal is weak (accurate to about ${Math.round(fix.accuracyM ?? 0)} m). Steps will not move on until it improves.`);
    if (!next.poorFix && prev.poorFix) setMessage(null);
    if (next.offRoute && !prev.offRoute) say('You seem to be off the route. Finding a new route from where you are.');
    if (next.offRoute && nowS - s.lastRerouteS >= cfg.rerouteGapS) reroute(fix.xy, nowS);
  };

  const tick = () => {
    const s = r.current;
    const L = lineRef.current;
    if (!L) return;
    s.simClockS += s.speed;
    s.simOnRoute = !s.wrongAt;
    if (s.wrongAt) {
      feed({ xy: s.wrongAt, accuracyM: 5, headingDeg: null }, s.simClockS);
    } else {
      s.simAlongS += s.speed;
      feed(simulatedFix(L, s.simAlongS, NAV_DEFAULTS.walkingSpeedMps.value), s.simClockS);
    }
  };

  const start = (o: { simulate: boolean; voice: boolean }) => {
    halt();
    stopSpeaking();
    const s = r.current;
    const L = lineRef.current;
    if (!L) return;
    Object.assign(s, { state: initialLive(), pos: null, voice: o.voice, simulated: o.simulate, lastRerouteS: -Infinity, aheadStep: -1, simAlongS: 0, simClockS: 0, wrongAt: null, simOnRoute: o.simulate });
    setState(s.state);
    setPos(null);
    setSimulated(o.simulate);
    setVoiceState(o.voice);
    setMessage(null);
    setReroutes(0);
    void keepAwake();
    const steps = args.current.nav?.steps ?? [];
    if (o.simulate) {
      setStatusBoth('running');
      say(`Simulated walk started. Step 1 of ${steps.length}. ${steps[0]?.text ?? ''}`);
      feed(simulatedFix(L, 0, NAV_DEFAULTS.walkingSpeedMps.value), 0);
      s.timer = setInterval(tick, 1000);
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      halt();
      setStatusBoth('off');
      setMessage('This browser cannot give a location, so live navigation cannot follow you. "Simulate walk" and "Start step by step" still work.');
      return;
    }
    setStatusBoth('waiting');
    say(`Live navigation started. Waiting for GPS. Step 1 of ${steps.length}. ${steps[0]?.text ?? ''}`);
    s.watch = navigator.geolocation.watchPosition(
      (p) => {
        const h = p.coords.heading;
        const sp = p.coords.speed;
        feed(
          {
            xy: proj.toXY(p.coords.latitude, p.coords.longitude),
            accuracyM: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : null,
            // A compass heading is only meaningful while moving.
            headingDeg: h !== null && Number.isFinite(h) && sp !== null && sp > 0.3 ? h : null,
          },
          Date.now() / 1000,
        );
      },
      (e) => {
        if (e.code === e.PERMISSION_DENIED) {
          halt();
          setStatusBoth('off');
          setMessage('Location permission was refused, so live navigation cannot follow you. "Simulate walk" and "Start step by step" still work.');
        } else {
          setMessage('Still waiting for a GPS signal. Out in the open it usually comes sooner.');
        }
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 30_000 },
    );
  };

  const stop = useCallback(() => {
    halt();
    stopSpeaking();
    r.current.status = 'off';
    r.current.pos = null;
    setStatus('off');
    setPos(null);
    setMessage(null);
    setAnnouncement('');
  }, [halt]);

  const setVoice = (v: boolean) => {
    r.current.voice = v;
    setVoiceState(v);
    if (!v) stopSpeaking();
  };
  const setSpeed = (v: number) => {
    r.current.speed = v;
    setSpeedState(v);
  };

  /** Simulator only: walk onto a nearby path that is not on the route. */
  const wrongTurn = () => {
    const s = r.current;
    const L = lineRef.current;
    const route = args.current.nav?.route;
    if (!s.simulated || !s.pos || !L || !route) return;
    const p = wrongTurnPoint(L, args.current.model.edges, new Set(route.edgeIds), s.pos.xy, cfg);
    if (!p) setMessage('There is no other mapped path close enough here to simulate a wrong turn. Try again further along.');
    else s.wrongAt = p;
  };

  /** Read every animation frame (useSmoothPosition), so it comes from refs, not from state. */
  const motion = useCallback((): Motion | null => {
    const s = r.current;
    const L = lineRef.current;
    if (!s.pos) return null;
    const walking = s.simulated && s.simOnRoute && s.status === 'running' && L;
    const v = NAV_DEFAULTS.walkingSpeedMps.value;
    return { pos: s.pos, walk: walking ? { line: L, tickM: s.simAlongS * v, mps: s.speed * v } : null };
  }, []);

  useEffect(() => () => {
    halt();
    stopSpeaking();
  }, [halt]);

  // Back on the page while navigating: ask for the wake lock again (it is released when hidden).
  useEffect(() => {
    const onVisible = () => {
      const st = r.current.status;
      if (document.visibilityState === 'visible' && (st === 'running' || st === 'waiting')) void keepAwake();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [keepAwake]);

  return { status, simulated, speed, setSpeed, voice, setVoice, state, pos, line, message, announcement, reroutes, wake, motion, start, stop, wrongTurn };
}

export type LiveNav = ReturnType<typeof useLiveNav>;
