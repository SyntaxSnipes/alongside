import type { XY } from './dashboard';
import type { NavResult } from './directions';
import { makeProjection } from './geo';

// Live navigation (pure): where a position fix is along the route, which step the person is on,
// how far it is to the next turn, and whether they have left the route. The page feeds it fixes
// from the phone's GPS or from the walk simulator; it never touches the DOM.
//
// Coordinates are the map's: metres east (x) and south (y, screen-down) of the pack's origin.

export const LIVE_DEFAULTS = {
  /** Off the route when the fix is further than this from the route line. */
  offRouteM: { value: 20, source: 'placeholder: unsourced (the team asked for about 20 m)' },
  /** ...on this many fixes in a row, so one bad GPS reading does not reroute. */
  offRouteFixes: { value: 2, source: 'placeholder: unsourced' },
  /** Fixes less accurate than this are shown but never move the step on or trigger a reroute. */
  maxAccuracyM: { value: 30, source: 'placeholder: unsourced' },
  /** A step counts as reached this far before its start (GPS cannot place you on the exact node). */
  stepReachM: { value: 8, source: 'placeholder: unsourced' },
  /** Arrived when this close to the end of the route. */
  arriveM: { value: 10, source: 'placeholder: unsourced' },
  /** Projection looks back at most this far, so a fix near an earlier part of the route cannot pull you back. */
  backtrackM: { value: 30, source: 'placeholder: unsourced' },
  /** Shortest time between two automatic reroutes. */
  rerouteGapS: { value: 10, source: 'placeholder: unsourced' },
  /** The next instruction is announced once when this close to it. */
  announceAheadM: { value: 20, source: 'placeholder: unsourced' },
} as const;

export type LiveConfig = { [K in keyof typeof LIVE_DEFAULTS]: number };
export const liveConfig = (): LiveConfig =>
  Object.fromEntries(Object.entries(LIVE_DEFAULTS).map(([k, v]) => [k, v.value])) as LiveConfig;

/** The route as one polyline, with the distance along it where each step starts. */
export interface RouteLine {
  points: XY[];
  /** cum[i] = distance along the line at points[i]. */
  cum: number[];
  lengthM: number;
  /** Distance along the line where steps[i] starts (the arrive step starts at the end). */
  stepStartM: number[];
}

const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * The part of an edge from a position on it (t by length, 0 = first point) to one of its ends:
 * the walk from where the person is to the junction a rerouted route starts at.
 */
export function leadIn(edgePts: readonly XY[], t: number, towardFirst: boolean): XY[] {
  if (edgePts.length < 2) return [...edgePts];
  const cum = [0];
  for (let i = 1; i < edgePts.length; i++) cum.push(cum[i - 1]! + dist(edgePts[i - 1]!, edgePts[i]!));
  const at = Math.max(0, Math.min(1, t)) * cum.at(-1)!;
  let i = 0;
  while (i + 2 < edgePts.length && cum[i + 1]! < at) i++;
  const seg = cum[i + 1]! - cum[i]!;
  const f = seg > 0 ? (at - cum[i]!) / seg : 0;
  const a = edgePts[i]!;
  const b = edgePts[i + 1]!;
  const here: XY = [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
  return towardFirst ? [here, ...edgePts.slice(0, i + 1).reverse()] : [here, ...edgePts.slice(i + 1)];
}

/**
 * Joins the route's edges in travel order. Edge geometry is stored in OSM way order, so an edge
 * walked "backwards" is reversed: its first point must be the node the route leaves from.
 * `lead` (optional) is walked first: from the person's position to the route's first junction.
 */
export function routeLine(
  nav: Pick<NavResult, 'route' | 'steps'>,
  model: { edgeById: ReadonlyMap<string, XY[]>; nodeXY: ReadonlyMap<string, XY> },
  lead: readonly XY[] = [],
): RouteLine {
  const route = nav.route;
  if (!route) throw new Error('routeLine: no route');
  const points: XY[] = [];
  const edgeStart: number[] = []; // distance along the line where route.edgeIds[i] starts
  let cumLen = 0;
  const cum: number[] = [];
  const add = (p: XY) => {
    if (points.length > 0) {
      const d = dist(points.at(-1)!, p);
      if (d === 0) return;
      cumLen += d;
    }
    points.push(p);
    cum.push(cumLen);
  };
  for (const p of lead) add(p);
  route.edgeIds.forEach((id, i) => {
    let pts = model.edgeById.get(id) ?? [];
    const from = model.nodeXY.get(route.nodeIds[i]!);
    if (from && pts.length > 1 && dist(pts.at(-1)!, from) < dist(pts[0]!, from)) pts = [...pts].reverse();
    edgeStart.push(cumLen);
    for (const p of pts) add(p);
  });
  const edgeIndex = new Map(route.edgeIds.map((id, i) => [id, i]));
  let lastStart = 0;
  const stepStartM = nav.steps.map((s, k) => {
    if (k === 0) return 0; // the first step includes any lead-in
    if (s.kind === 'arrive' || s.edgeIds.length === 0) return cumLen;
    const i = edgeIndex.get(s.edgeIds[0]!);
    lastStart = i === undefined ? lastStart : edgeStart[i]!;
    return lastStart;
  });
  return { points, cum, lengthM: cumLen, stepStartM };
}

/** Nearest point on the line to xy, looking only at the part from minAlongM onwards. */
export function project(line: RouteLine, xy: XY, minAlongM = 0): { alongM: number; offsetM: number; point: XY } {
  let best = { alongM: 0, offsetM: Infinity, point: line.points[0] ?? xy };
  for (let i = 0; i + 1 < line.points.length; i++) {
    if (line.cum[i + 1]! < minAlongM) continue;
    const a = line.points[i]!;
    const b = line.points[i + 1]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const L2 = dx * dx + dy * dy;
    const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((xy[0] - a[0]) * dx + (xy[1] - a[1]) * dy) / L2));
    const p: XY = [a[0] + t * dx, a[1] + t * dy];
    const d = dist(p, xy);
    if (d < best.offsetM) best = { alongM: line.cum[i]! + t * Math.sqrt(L2), offsetM: d, point: p };
  }
  if (line.points.length === 1) best = { alongM: 0, offsetM: dist(line.points[0]!, xy), point: line.points[0]! };
  return best;
}

/** The point and travel direction (degrees clockwise from north) at a distance along the line. */
export function pointAtAlong(line: RouteLine, alongM: number): { xy: XY; headingDeg: number } {
  const d = Math.max(0, Math.min(line.lengthM, alongM));
  for (let i = 0; i + 1 < line.points.length; i++) {
    if (d <= line.cum[i + 1]! || i + 2 === line.points.length) {
      const a = line.points[i]!;
      const b = line.points[i + 1]!;
      const seg = line.cum[i + 1]! - line.cum[i]!;
      const f = seg > 0 ? Math.min(1, (d - line.cum[i]!) / seg) : 0;
      return { xy: [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])], headingDeg: bearingDeg(a, b) };
    }
  }
  return { xy: line.points[0]!, headingDeg: 0 };
}

/** Compass bearing from a to b, in map coordinates (y down): 0 = north, 90 = east. */
export function bearingDeg(a: XY, b: XY): number {
  const deg = (Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export interface Fix {
  xy: XY;
  /** GPS accuracy radius in metres; null when unknown (the simulator gives a small value). */
  accuracyM: number | null;
}

export interface LiveState {
  alongM: number;
  offsetM: number;
  /** Index into nav.steps: the step being walked. */
  step: number;
  /** Metres to the start of the next step; null on the last step. */
  toNextM: number | null;
  offRouteCount: number;
  offRoute: boolean;
  arrived: boolean;
  /** Set when the fix was too inaccurate to act on. */
  poorFix: boolean;
}

export const initialLive = (): LiveState => ({ alongM: 0, offsetM: 0, step: 0, toNextM: null, offRouteCount: 0, offRoute: false, arrived: false, poorFix: false });

/**
 * One fix in, the new state out. Steps only move forward (GPS jitter cannot send you back a
 * step); an inaccurate or off-route fix never moves them at all.
 */
export function advance(line: RouteLine, prev: LiveState, fix: Fix, cfg: LiveConfig = liveConfig()): LiveState {
  const last = line.stepStartM.length - 1;
  const toNext = (step: number, along: number) => (step < last ? Math.max(0, line.stepStartM[step + 1]! - along) : null);
  if (fix.accuracyM !== null && fix.accuracyM > cfg.maxAccuracyM) {
    return { ...prev, poorFix: true, toNextM: toNext(prev.step, prev.alongM) };
  }
  const p = project(line, fix.xy, prev.alongM - cfg.backtrackM);
  const away = p.offsetM > cfg.offRouteM;
  const offRouteCount = away ? prev.offRouteCount + 1 : 0;
  if (away) {
    return { ...prev, offsetM: p.offsetM, offRouteCount, offRoute: offRouteCount >= cfg.offRouteFixes, poorFix: false, toNextM: toNext(prev.step, prev.alongM) };
  }
  const alongM = Math.max(prev.alongM - cfg.backtrackM, p.alongM);
  const arrived = prev.arrived || alongM >= line.lengthM - cfg.arriveM;
  let step = prev.step;
  while (step < last && line.stepStartM[step + 1]! <= alongM + cfg.stepReachM) step++;
  if (arrived) step = last;
  return { alongM, offsetM: p.offsetM, step, toNextM: toNext(step, alongM), offRouteCount, offRoute: false, arrived, poorFix: false };
}

/** Where the simulated walker is after elapsedS seconds at speedMps, with accuracy 5 m. */
export function simulatedFix(line: RouteLine, elapsedS: number, speedMps: number): Fix & { headingDeg: number; done: boolean } {
  const along = elapsedS * speedMps;
  const { xy, headingDeg } = pointAtAlong(line, along);
  return { xy, accuracyM: 5, headingDeg, done: along >= line.lengthM };
}

/** Converts between GPS latitude/longitude and the map's coordinates for a pack. */
export function mapProjection(origin: { originLat: number; originLon: number }) {
  const p = makeProjection({ lat: origin.originLat, lon: origin.originLon });
  return {
    toXY: (lat: number, lon: number): XY => {
      const q = p.toXY({ lat, lon });
      return [q.x, -q.y];
    },
    toLatLon: (xy: XY) => p.toLatLon({ x: xy[0], y: -xy[1] }),
  };
}

/**
 * For the walk simulator's "wrong turn": the nearest point on a path that is not on the route and
 * is clearly off it (more than offRouteM + 10 m from the route line), within maxM of `at`.
 * Null when there is none (the demo then says so instead of jumping somewhere far away).
 */
export function wrongTurnPoint(
  line: RouteLine,
  edges: readonly { id: string; points: XY[] }[],
  routeEdgeIds: ReadonlySet<string>,
  at: XY,
  cfg: LiveConfig = liveConfig(),
  maxM = 150,
): XY | null {
  let best: { xy: XY; d: number } | null = null;
  for (const e of edges) {
    if (routeEdgeIds.has(e.id)) continue;
    const cands: XY[] = [];
    e.points.forEach((p, i) => {
      cands.push(p);
      const q = e.points[i + 1];
      if (q) cands.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
    });
    for (const c of cands) {
      const d = dist(c, at);
      if (d > maxM || (best && d >= best.d)) continue;
      if (project(line, c).offsetM > cfg.offRouteM + 10) best = { xy: c, d };
    }
  }
  return best?.xy ?? null;
}
