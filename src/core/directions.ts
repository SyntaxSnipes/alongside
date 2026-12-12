import { barrierTypeInfo } from './barrier-types';
import type { Confidence } from './confidence';
import { makeProjection } from './geo';
import { usableEntrances, type MetricsContext } from './metrics';
import { buildCostModel, routeTrip, type Route, type TripResult, type UnknownMode } from './route';
import type { Barrier, GraphEdge, GraphNode, Place, ProfileId } from './schema';

// Turn-by-turn directions for the route page: one route for one person, described in words a
// screen reader can read in order. Each step says how well its path is known.

/** Walking speed used only for the time estimate. Placeholder: unsourced (data/sources.md). */
export const NAV_DEFAULTS = {
  walkingSpeedMps: { value: 1.0, source: 'placeholder: unsourced' },
} as const;

export interface NavOptions {
  profile: ProfileId;
  /** passable = ignore how well a path is known; penalty = prefer known paths; blocked = known paths only. */
  unknownMode: UnknownMode;
  /** A route counts as usable if its barrier cost is at most this × the shortest path. */
  detourRatio: number;
  /** Edges this user marked "Blocked here" on their device: never used. */
  personalBlocked?: ReadonlySet<string>;
}

export type NavEnd = { kind: 'place'; placeId: string } | { kind: 'node'; nodeId: string; label: string };

export type TurnKind = 'start' | 'straight' | 'slight_left' | 'left' | 'sharp_left' | 'slight_right' | 'right' | 'sharp_right' | 'back';

export interface StepBarrier {
  barrierId: string;
  number: number;
  label: string;
  effect: 'block' | 'penalty' | 'none';
  verification: string;
}

export interface Step {
  kind: 'walk' | 'cross' | 'steps' | 'arrive';
  turn: TurnKind | null;
  distanceM: number;
  edgeIds: string[];
  /** The node where the step starts (for the map). */
  atNodeId: string;
  /** The node where the step ends. */
  endNodeId: string;
  text: string;
  /** The least-known label along the step, for this profile. */
  confidence: Confidence;
  confidenceText: string;
  barriers: StepBarrier[];
}

export interface NavResult {
  from: string;
  to: string;
  profile: ProfileId;
  result: TripResult | null;
  /** The route described: the usable route, or for a blocked trip the one with the fewest blocks. */
  route: Route | null;
  steps: Step[];
  summary: {
    lengthM: number;
    minutes: number;
    crossings: number;
    shares: Record<Confidence, number>;
  } | null;
  /** Why there is no usable route, in words, with the barriers that block it. */
  blocked: { text: string; barrierIds: string[] } | null;
}

const RANK: Record<Confidence, number> = { unknown: 0, estimated: 1, verified: 2 };
const KIND_WORD: Record<GraphEdge['kind'], string> = {
  footway: 'footpath',
  path: 'path',
  steps: 'steps',
  crossing: 'crossing',
  service_road: 'service road (no separate footpath mapped)',
  road: 'road (no separate footpath mapped)',
  pedestrian: 'pedestrian area',
  ramp: 'ramp',
  other: 'path',
};
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

export function roundDistance(m: number): number {
  if (m < 10) return Math.max(1, Math.round(m));
  return m < 50 ? Math.round(m / 5) * 5 : Math.round(m / 10) * 10;
}

/** Signed angle from bearing a to bearing b, in (-180, 180]; positive = clockwise (a right turn). */
export function turnAngle(a: number, b: number): number {
  let d = (((b - a) % 360) + 360) % 360;
  if (d > 180) d -= 360;
  return d;
}

export function turnOf(angle: number): TurnKind {
  const a = Math.abs(angle);
  if (a < 25) return 'straight';
  const side = angle > 0 ? 'right' : 'left';
  if (a < 60) return `slight_${side}`;
  if (a < 135) return side;
  if (a < 170) return `sharp_${side}`;
  return 'back';
}

const TURN_TEXT: Record<TurnKind, string> = {
  start: 'Head',
  straight: 'Continue straight',
  slight_left: 'Bear left',
  left: 'Turn left',
  sharp_left: 'Turn sharp left',
  slight_right: 'Bear right',
  right: 'Turn right',
  sharp_right: 'Turn sharp right',
  back: 'Turn back',
};

/** OSM traffic_signals:sound: yes/walk = a sound while it is safe to cross; locate = a locator tone only. */
const AUDIBLE_TEXT: Record<string, string> = {
  yes: ' with an audible signal',
  walk: ' with an audible signal',
  locate: ', locator tone only (no audible crossing signal)',
  no: ', no audible signal',
  unknown: ', audible signal not known',
};

const shortDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][(m ?? 1) - 1]} ${y}`;
};

export function verificationWords(b: Barrier): string {
  const v = b.verification;
  if (v.status === 'verified') return `verified on foot ${shortDate(v.date)}`;
  if (v.status === 'estimated') {
    if (v.basis === 'osm_tags') return 'estimated from map tags';
    if (v.basis === 'desk_audit') return 'estimated from a desk audit';
    if (v.basis === 'user_report') return 'reported by a user, not yet checked';
    return `estimated (${v.basis})`;
  }
  return 'not verified';
}

interface Leg {
  edge: GraphEdge;
  from: GraphNode;
  to: GraphNode;
  points: [number, number][];
  lengthM: number;
}

/**
 * The route start for "use my location": the nearer end of the path segment the location snapped
 * to. Routes run between junctions, so the first step may begin up to half a segment away; the
 * page says how far.
 */
export function endNearSnap(ctx: MetricsContext, snap: { edgeId: string; t: number; distanceM: number }, label: string): NavEnd & { offsetM: number } {
  const e = ctx.g.edges[ctx.g.edgeIndex.get(snap.edgeId)!]!;
  const nearFrom = snap.t <= 0.5;
  return { kind: 'node', nodeId: nearFrom ? e.from : e.to, label, offsetM: snap.distanceM + e.lengthM * (nearFrom ? snap.t : 1 - snap.t) };
}

/** Turn-by-turn directions between two places (or a node, e.g. "my location"). */
export function navigate(ctx: MetricsContext, from: NavEnd, to: NavEnd, opts: NavOptions): NavResult {
  const p = opts.profile;
  const ends = (e: NavEnd): { ids: string[]; label: string; place?: Place } => {
    if (e.kind === 'node') return { ids: [e.nodeId], label: e.label };
    const place = ctx.places.get(e.placeId)!;
    return { ids: usableEntrances(place, p).map((x) => x.nodeId), label: place.name, place };
  };
  const a = ends(from);
  const b = ends(to);
  const base: NavResult = { from: a.label, to: b.label, profile: p, result: null, route: null, steps: [], summary: null, blocked: null };
  if (a.ids.length === 0 || b.ids.length === 0) {
    const which = a.ids.length === 0 ? a.label : b.label;
    return { ...base, blocked: { text: `${which} has no entrance known to be step-free.`, barrierIds: [] } };
  }

  const model = buildCostModel(ctx.g, ctx.barriers, ctx.confidence, p, ctx.config, {
    unknownMode: opts.unknownMode,
    ...(opts.personalBlocked && { personalBlocked: opts.personalBlocked }),
  });
  const result = routeTrip(ctx.g, model, ctx.confidence, a.ids, b.ids, opts.detourRatio);
  const route = result.route ?? result.explanation?.route ?? null;
  const byBarrier = new Map(ctx.barriers.map((x, i) => [x.id, { barrier: x, number: i + 1 }]));
  const label = (id: string) => {
    const x = byBarrier.get(id)!;
    return `${barrierTypeInfo(x.barrier.type).label.toLowerCase()} (barrier #${x.number})`;
  };

  let blocked: NavResult['blocked'] = null;
  if (result.outcome === 'disconnected') blocked = { text: 'The map data has no path between these places.', barrierIds: [] };
  else if (result.outcome === 'no_route') {
    const ids = result.explanation?.barrierIds ?? [];
    const unknown = result.explanation?.unknownEdgeIds.length ?? 0;
    const mine = result.explanation?.personalEdgeIds.length ?? 0;
    const segs = (n: number) => `${n} path ${n === 1 ? 'segment' : 'segments'}`;
    const parts = [
      ids.length ? `blocked by ${ids.map(label).join(', ')}` : '',
      unknown ? `it uses ${segs(unknown)} nobody has checked` : '',
      mine ? `it uses ${segs(mine)} you marked blocked` : '',
    ].filter(Boolean);
    blocked = { text: `No usable route. The best partial route is ${roundDistance(route?.lengthM ?? 0)} m: ${parts.join('; ')}.`, barrierIds: ids };
  } else if (result.outcome === 'too_long') {
    blocked = {
      text: `The only routes are much longer than the direct path (more than ${opts.detourRatio} times, counting barriers)${
        route && route.barriersPassed.length ? `, because of ${route.barriersPassed.map((x) => label(x.barrierId)).join(', ')}` : ''
      }.`,
      barrierIds: route?.barriersPassed.map((x) => x.barrierId) ?? [],
    };
  }
  if (!route) return { ...base, result, blocked };

  const steps = describe(ctx, route, p, a, b, byBarrier);
  const crossings = steps.filter((s) => s.kind === 'cross').length;
  return {
    ...base,
    result,
    route,
    steps,
    blocked,
    summary: { lengthM: route.lengthM, minutes: Math.max(1, Math.round(route.lengthM / NAV_DEFAULTS.walkingSpeedMps.value / 60)), crossings, shares: route.shares },
  };
}

function describe(
  ctx: MetricsContext,
  route: Route,
  p: ProfileId,
  a: { label: string; place?: Place },
  b: { label: string; place?: Place },
  byBarrier: ReadonlyMap<string, { barrier: Barrier; number: number }>,
): Step[] {
  const g = ctx.g;
  const proj = makeProjection({ lat: g.nodes[0]?.lat ?? 0, lon: g.nodes[0]?.lon ?? 0 });
  const xy = ([lon, lat]: [number, number]) => proj.toXY({ lat, lon });
  const bearing = (p1: [number, number], p2: [number, number]) => {
    const u = xy(p1);
    const v = xy(p2);
    return ((Math.atan2(v.x - u.x, v.y - u.y) * 180) / Math.PI + 360) % 360;
  };
  const node = (id: string) => g.nodes[g.nodeIndex.get(id)!]!;
  const legs: Leg[] = route.edgeIds.map((id, i) => {
    const edge = g.edges[g.edgeIndex.get(id)!]!;
    const fromId = route.nodeIds[i]!;
    const pts = (edge.from === fromId ? edge.geometry : [...edge.geometry].reverse()) as [number, number][];
    return { edge, from: node(fromId), to: node(route.nodeIds[i + 1]!), points: pts, lengthM: edge.lengthM };
  });
  const crossingNodes = new Set(route.crossings.nodeIds);
  const isCrossingLeg = (l: Leg) => l.edge.kind === 'crossing' || route.crossings.edgeIds.includes(l.edge.id);

  // Facts behind each step's label.
  const checksByEdge = new Map<string, typeof ctx.checks[number][]>();
  for (const c of ctx.checks) checksByEdge.set(c.edgeId, [...(checksByEdge.get(c.edgeId) ?? []), c]);
  const placeAtNode = new Map<string, string>();
  for (const pl of ctx.places.values()) for (const e of pl.entrances) placeAtNode.set(e.nodeId, pl.name);

  // Where each barrier on the route sits.
  const barrierEdges = new Map<string, string[]>();
  const barrierNodes = new Map<string, string[]>();
  for (const pb of route.barriersPassed) {
    const at = byBarrier.get(pb.barrierId)!.barrier.at;
    if (at.kind === 'node') barrierNodes.set(at.nodeId, [...(barrierNodes.get(at.nodeId) ?? []), pb.barrierId]);
    else for (const e of at.kind === 'edge_point' ? [at.edgeId] : at.edgeIds) barrierEdges.set(e, [...(barrierEdges.get(e) ?? []), pb.barrierId]);
  }
  const effectOf = new Map(route.barriersPassed.map((x) => [x.barrierId, x.effect.kind]));

  // Group legs into steps: a new step at a real turn, and around crossings and steps.
  type Group = { kind: Step['kind']; legs: Leg[]; turn: TurnKind };
  const groups: Group[] = [];
  legs.forEach((l, i) => {
    const kind: Step['kind'] = isCrossingLeg(l) || crossingNodes.has(l.from.id) ? 'cross' : l.edge.kind === 'steps' ? 'steps' : 'walk';
    const prev = groups[groups.length - 1];
    const inBearing = i > 0 ? bearing(legs[i - 1]!.points.at(-2)!, legs[i - 1]!.points.at(-1)!) : 0;
    const outBearing = bearing(l.points[0]!, l.points[1]!);
    const turn: TurnKind = i === 0 ? 'start' : turnOf(turnAngle(inBearing, outBearing));
    const label = (x: Leg) => ctx.confidence.get(x.edge.id)?.[p] ?? 'unknown';
    // A new step where the path type or how well it is known changes, so each step has one label.
    const sameWay =
      prev &&
      prev.kind === kind &&
      kind === 'walk' &&
      prev.legs.at(-1)!.edge.kind === l.edge.kind &&
      label(prev.legs.at(-1)!) === label(l) &&
      (turn === 'straight' || l.lengthM < 8);
    if (sameWay) prev.legs.push(l);
    else groups.push({ kind, legs: [l], turn });
  });

  const steps: Step[] = groups.map((gr, gi) => {
    const dist = gr.legs.reduce((s, l) => s + l.lengthM, 0);
    const edgeIds = gr.legs.map((l) => l.edge.id);
    const first = gr.legs[0]!;
    const conf = edgeIds.map((id) => ctx.confidence.get(id)?.[p] ?? 'unknown').reduce((x, y) => (RANK[y] < RANK[x] ? y : x), 'verified' as Confidence);
    const checks = edgeIds.flatMap((id) => checksByEdge.get(id) ?? []);
    let confidenceText = 'Unknown: nobody has checked this part.';
    // Invented checks of the demo pack: never worded as a walk or a desk audit.
    if (conf !== 'unknown' && checks.some((c) => c.basis === 'illustrative_demo')) {
      confidenceText = `${conf === 'verified' ? 'Verified' : 'Estimated'}: illustrative demo data, not surveyed.`;
    } else if (conf === 'verified') {
      const dates = checks.filter((c) => c.status === 'verified').map((c) => c.date).sort();
      confidenceText = dates.length ? `Verified on foot ${shortDate(dates.at(-1)!)}.` : 'Verified on foot.';
    } else if (conf === 'estimated') {
      const desk = checks.find((c) => c.status === 'estimated');
      confidenceText = desk ? `Estimated from a desk audit${desk.date ? `, ${shortDate(desk.date)}` : ''}.` : 'Estimated from map tags or a partial check.';
    }
    // A barrier at a junction belongs to the step that leaves it (e.g. the crossing itself);
    // one at the very end of the route belongs to the last step.
    const nodeIds = gr.legs.map((l) => l.from.id);
    if (gi === groups.length - 1) nodeIds.push(gr.legs.at(-1)!.to.id);
    const ids = [...new Set([...edgeIds.flatMap((id) => barrierEdges.get(id) ?? []), ...nodeIds.flatMap((n) => barrierNodes.get(n) ?? [])])];
    const barriers: StepBarrier[] = ids.map((id) => ({
      barrierId: id,
      number: byBarrier.get(id)!.number,
      label: barrierTypeInfo(byBarrier.get(id)!.barrier.type).label,
      effect: effectOf.get(id) ?? 'none',
      verification: verificationWords(byBarrier.get(id)!.barrier),
    }));

    const d = roundDistance(dist);
    const compass = COMPASS[Math.round(bearing(first.points[0]!, first.points[1]!) / 45) % 8]!;
    const passing = gr.legs
      .slice(0, -1)
      .map((l) => placeAtNode.get(l.to.id))
      .filter((x): x is string => x !== undefined && x !== a.label && x !== b.label);
    let text: string;
    if (gr.kind === 'cross') {
      const n = [first.from, first.to].find((x) => x.attrs.crossing);
      const c = n?.attrs.crossing?.value ?? first.edge.attrs.crossing?.value;
      const sig = c?.signals === true ? 'signalled crossing' : c?.signals === false ? 'crossing without signals' : 'crossing (signals not known)';
      const sound = n?.attrs.audibleSignal?.value ?? first.edge.attrs.audibleSignal?.value;
      const audible = c?.signals ? AUDIBLE_TEXT[sound ?? 'unknown'] : '';
      text = `${gi === 0 ? 'Cross' : `${TURN_TEXT[gr.turn]} and cross`} at the ${sig}${audible}, ${d} m.`;
    } else if (gr.kind === 'steps') {
      const count = first.edge.attrs.stepCount?.value;
      const rail = first.edge.attrs.handrail?.value;
      text = `${gr.turn === 'start' || gr.turn === 'straight' ? 'T' : `${TURN_TEXT[gr.turn]} and t`}ake the steps${count ? ` (${count} steps)` : ''}${rail === true ? ', handrail' : rail === false ? ', no handrail' : ''}, ${d} m.`;
    } else if (gi === 0) {
      text = `Start at ${a.label}. Head ${compass} along the ${KIND_WORD[first.edge.kind]} for ${d} m${passing.length ? `, passing ${passing.join(', ')}` : ''}.`;
    } else {
      text = `${TURN_TEXT[gr.turn]} along the ${KIND_WORD[first.edge.kind]} for ${d} m${passing.length ? `, passing ${passing.join(', ')}` : ''}.`;
    }
    const caution = barriers.filter((x) => x.effect !== 'none');
    if (caution.length) {
      text += ` ${caution.map((x) => `${x.effect === 'block' ? 'Blocked by' : 'Caution:'} ${x.label.toLowerCase()} (barrier #${x.number}, ${x.verification}).`).join(' ')}`;
    }
    return { kind: gr.kind, turn: gr.turn, distanceM: dist, edgeIds, atNodeId: first.from.id, endNodeId: gr.legs.at(-1)!.to.id, text, confidence: conf, confidenceText, barriers };
  });

  const last = legs.at(-1);
  if (last) {
    steps.push({
      kind: 'arrive',
      turn: null,
      distanceM: 0,
      edgeIds: [],
      atNodeId: last.to.id,
      endNodeId: last.to.id,
      text: `Arrive at ${b.label}${b.place ? entranceName(b.place, last.to.id) : ''}.`,
      confidence: 'verified',
      confidenceText: '',
      barriers: [],
    });
  }
  return steps;
}

function entranceName(place: Place, nodeId: string): string {
  const e = place.entrances.find((x) => x.nodeId === nodeId);
  return e?.name ? `, ${e.name}` : '';
}
