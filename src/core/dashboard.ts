import { barrierTypeInfo } from './barrier-types';
import { toCsv } from './csv';
import { makeProjection } from './geo';
import {
  auditCoverage,
  barriersFound,
  evaluateTrips,
  routeCoverage,
  tripsBlocked,
  usableEntrances,
  type AuditCoverage,
  type BarriersFound,
  type MetricsContext,
  type Range,
  type RouteCoverage,
  type TripEval,
  type TripsBlocked,
} from './metrics';
import { rankFixes, unlockCurve, type PlanStep, type RankResult } from './rank';
import { buildCostModel, routeTrip, type TripResult } from './route';
import { locationIsGuess, locationToConfirm, stepFreeOf } from './places';
import { ProfileId, type Barrier, type CoordConfidence, type PlaceCategory, type SitePack, type StepFreeEntrance } from './schema';

// Everything the owner dashboard shows, computed from one pack. Pure, so the page, the
// metrics command and the tests all get the same numbers.

export interface DashboardOptions {
  budgetAED: number;
  /** Group weights in the ranking objective (default 1 each, from the profiles config). */
  weights: Record<ProfileId, number>;
  now?: () => number;
}

export interface TripRow {
  tripId: string;
  from: string;
  to: string;
  weight: number;
  byProfile: Record<ProfileId, { today: Range<TripEval>; withPlan: Range<TripEval> }>;
  /** Not passable for wheelchair users today, as in the headline (unknown paths passable). */
  noStepFreeRoute: boolean;
  /** Ends of the trip whose location the team still has to confirm on campus. */
  locationsToConfirm: { placeId: string; name: string; guess: boolean }[];
}

/** One place, with what is known about where it is and whether its entrances are step-free. */
export interface PlaceRow {
  id: string;
  name: string;
  category: PlaceCategory;
  coordConfidence: CoordConfidence | null;
  toConfirm: boolean;
  guess: boolean;
  entrances: { name: string | null; stepFree: StepFreeEntrance; stepFreeSource: string | null }[];
  note: string | null;
  source: string | null;
  /** Key trips that start or end here. */
  trips: number;
}

export interface Headline {
  barriers: number;
  barriersByProfile: Record<ProfileId, number>;
  barriersAffectingBoth: number;
  trips: number;
  /** Trips not passable today, per group. */
  blocked: Record<ProfileId, Range<number>>;
  /** Trips not passable today that the plan makes passable, per group. */
  unlocked: Record<ProfileId, Range<number>>;
  /** The ranking objective: Σ group weight × trip weight over trips unlocked. */
  unlockedWeighted: Range<number>;
  planCostAED: number;
  /** Plan cost ÷ weighted trips unlocked (headline mode); null when nothing is unlocked. */
  aedPerTripUnlocked: number | null;
  planSteps: number;
  stepsHelpingBoth: number;
}

export interface Dashboard {
  simulated: boolean;
  options: { budgetAED: number; weights: Record<ProfileId, number> };
  headline: Headline;
  barriers: BarriersFound;
  blocked: Range<TripsBlocked[]>;
  coverage: AuditCoverage;
  routes: RouteCoverage;
  rank: RankResult;
  trips: TripRow[];
  places: PlaceRow[];
}

/** The same context with different group weights (only the ranking objective uses them). */
export function withWeights(ctx: MetricsContext, weights: Record<ProfileId, number>): MetricsContext {
  return { ...ctx, config: { ...ctx.config, profiles: ctx.config.profiles.map((p) => ({ ...p, weight: weights[p.id] })) } };
}

export function defaultWeights(ctx: MetricsContext): Record<ProfileId, number> {
  return Object.fromEntries(ctx.config.profiles.map((p) => [p.id, p.weight])) as Record<ProfileId, number>;
}

/** Total cost of every rankable fix: the top of the budget slider. */
export function totalCandidateCostAED(rank: RankResult): number {
  return [...rank.plan, ...rank.more].reduce((s, step) => s + step.costAED, 0);
}

export function buildDashboard(base: MetricsContext, opts: DashboardOptions): Dashboard {
  const ctx = withWeights(base, opts.weights);
  const rank = rankFixes(ctx, { budgetAED: opts.budgetAED, ...(opts.now && { now: opts.now }) });
  const planIds = new Set(rank.plan.flatMap((s) => s.barrierIds));
  const today = { optimistic: evaluateTrips(ctx, { mode: 'optimistic' }), pessimistic: evaluateTrips(ctx, { mode: 'pessimistic' }) };
  const after = {
    optimistic: evaluateTrips(ctx, { mode: 'optimistic', fixed: planIds }),
    pessimistic: evaluateTrips(ctx, { mode: 'pessimistic', fixed: planIds }),
  };
  const bf = barriersFound(ctx);
  const count = (f: (p: ProfileId, mode: 'optimistic' | 'pessimistic') => number) =>
    Object.fromEntries(ProfileId.options.map((p) => [p, { optimistic: f(p, 'optimistic'), pessimistic: f(p, 'pessimistic') }])) as Record<ProfileId, Range<number>>;
  const blocked = count((p, m) => ctx.trips.filter((t) => !today[m].get(t.id)![p].passable).length);
  const unlocked = count((p, m) => ctx.trips.filter((t) => !today[m].get(t.id)![p].passable && after[m].get(t.id)![p].passable).length);
  const placeName = (id: string) => ctx.places.get(id)?.name ?? id;

  return {
    simulated: ctx.containsSimulatedData,
    options: { budgetAED: opts.budgetAED, weights: opts.weights },
    headline: {
      barriers: bf.total,
      barriersByProfile: bf.byProfile,
      barriersAffectingBoth: bf.affectsBoth,
      trips: ctx.trips.length,
      blocked,
      unlocked,
      unlockedWeighted: rank.unlocked,
      planCostAED: rank.spentAED,
      aedPerTripUnlocked: rank.unlocked.optimistic > 0 ? rank.spentAED / rank.unlocked.optimistic : null,
      planSteps: rank.plan.length,
      stepsHelpingBoth: rank.plan.filter((s) => s.helpsBoth).length,
    },
    barriers: bf,
    blocked: { optimistic: tripsBlocked(ctx, today.optimistic), pessimistic: tripsBlocked(ctx, today.pessimistic) },
    coverage: auditCoverage(ctx),
    routes: routeCoverage(ctx),
    rank,
    trips: ctx.trips.map((t) => ({
      tripId: t.id,
      from: placeName(t.from),
      to: placeName(t.to),
      weight: t.weight,
      noStepFreeRoute: !today.optimistic.get(t.id)!.wheelchair.passable,
      locationsToConfirm: [...new Set([t.from, t.to])].flatMap((id) => {
        const p = ctx.places.get(id)!;
        return locationToConfirm(p) ? [{ placeId: id, name: p.name, guess: locationIsGuess(p) }] : [];
      }),
      byProfile: Object.fromEntries(
        ProfileId.options.map((p) => [
          p,
          {
            today: { optimistic: today.optimistic.get(t.id)![p], pessimistic: today.pessimistic.get(t.id)![p] },
            withPlan: { optimistic: after.optimistic.get(t.id)![p], pessimistic: after.pessimistic.get(t.id)![p] },
          },
        ]),
      ) as TripRow['byProfile'],
    })),
    places: [...ctx.places.values()].map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      coordConfidence: p.coordConfidence ?? null,
      toConfirm: locationToConfirm(p),
      guess: locationIsGuess(p),
      entrances: p.entrances.map((e) => ({ name: e.name ?? null, stepFree: stepFreeOf(e), stepFreeSource: e.stepFreeSource ?? null })),
      note: p.note ?? null,
      source: p.source ?? null,
      trips: ctx.trips.filter((t) => t.from === p.id || t.to === p.id).length,
    })),
  };
}

/**
 * One trip for one group, today and with the plan, as in the headline (unknown paths passable).
 * null = no usable entrance at one end.
 */
export function tripRoutes(
  ctx: MetricsContext,
  tripId: string,
  profile: ProfileId,
  planIds: ReadonlySet<string>,
): { today: TripResult | null; withPlan: TripResult | null } {
  const trip = ctx.trips.find((t) => t.id === tripId);
  if (!trip) throw new Error(`no trip "${tripId}"`);
  const from = usableEntrances(ctx.places.get(trip.from)!, profile).map((e) => e.nodeId);
  const to = usableEntrances(ctx.places.get(trip.to)!, profile).map((e) => e.nodeId);
  const route = (fixed: ReadonlySet<string>) => {
    if (from.length === 0 || to.length === 0) return null;
    const model = buildCostModel(ctx.g, ctx.barriers, ctx.confidence, profile, ctx.config, { unknownMode: 'passable', fixed });
    return routeTrip(ctx.g, model, ctx.confidence, from, to, ctx.config.thresholds.detourRatio.value);
  };
  return { today: route(new Set()), withPlan: route(planIds) };
}

// ------------------------------------------------------------------ map geometry

/** Screen coordinates in metres: x east, y south (SVG's y runs down). */
export type XY = [number, number];
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface MapModel {
  edges: { id: string; points: XY[] }[];
  edgeById: ReadonlyMap<string, XY[]>;
  nodeXY: ReadonlyMap<string, XY>;
  bounds: Bounds;
}

export function mapModel(pack: Pick<SitePack, 'meta' | 'nodes' | 'edges'>): MapModel {
  const proj = makeProjection({ lat: pack.meta.projection.originLat, lon: pack.meta.projection.originLon });
  const toXY = (lon: number, lat: number): XY => {
    const p = proj.toXY({ lat, lon });
    return [p.x, -p.y];
  };
  const edges = pack.edges.map((e) => ({ id: e.id, points: e.geometry.map(([lon, lat]) => toXY(lon, lat)) }));
  return {
    edges,
    edgeById: new Map(edges.map((e) => [e.id, e.points])),
    nodeXY: new Map(pack.nodes.map((n) => [n.id, toXY(n.lon, n.lat)])),
    bounds: boundsOf(edges.flatMap((e) => e.points)),
  };
}

export function boundsOf(points: readonly XY[]): Bounds {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of points) {
    b.minX = Math.min(b.minX, x);
    b.minY = Math.min(b.minY, y);
    b.maxX = Math.max(b.maxX, x);
    b.maxY = Math.max(b.maxY, y);
  }
  return b;
}

/** The point a fraction t of the way along a polyline, by length. */
export function pointAlong(points: readonly XY[], t: number): XY {
  const lens = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i]![0], p[1] - points[i]![1]));
  let left = Math.max(0, Math.min(1, t)) * lens.reduce((s, l) => s + l, 0);
  for (let i = 0; i < lens.length; i++) {
    if (left <= lens[i]! || i === lens.length - 1) {
      const f = lens[i]! > 0 ? Math.min(1, left / lens[i]!) : 0;
      const a = points[i]!;
      const b = points[i + 1]!;
      return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
    }
    left -= lens[i]!;
  }
  return points[0]!;
}

/** Where to draw a barrier: its point, its node, or the middle of its stretch. */
export function barrierXY(m: MapModel, b: Barrier): XY | null {
  const at = b.at;
  if (at.kind === 'node') return m.nodeXY.get(at.nodeId) ?? null;
  if (at.kind === 'edge_point') {
    const pts = m.edgeById.get(at.edgeId);
    return pts ? pointAlong(pts, at.t) : null;
  }
  const pts = m.edgeById.get(at.edgeIds[Math.floor(at.edgeIds.length / 2)]!);
  return pts ? pointAlong(pts, 0.5) : null;
}

/** Stable numbers for barriers (pack order, from 1), shared by the map and every list. */
export function barrierNumbers(barriers: readonly Barrier[]): ReadonlyMap<string, number> {
  return new Map(barriers.map((b, i) => [b.id, i + 1]));
}

/**
 * Priority, as the dashboard table shows it. It only restates the ranked plan, changing no figure:
 * high = funded within the budget; medium = ranked next, if the budget grows; low = not ranked
 * (fixing it unlocks or eases no further key trip, or it has no cost or no fix).
 */
export type Priority = 'high' | 'medium' | 'low';
export interface BarrierRow {
  barrier: Barrier;
  number: number;
  priority: Priority;
  /** Position in the ranking (1 = first funded), for high and medium. */
  step: number | null;
  /** The nearest place entrance, in metres along a straight line. */
  near: { placeId: string; name: string; distanceM: number } | null;
}

/** Every barrier with its priority and nearest place: high first (in plan order), then medium, then low by number. */
export function barrierRows(d: Pick<Dashboard, 'rank'>, pack: Pick<SitePack, 'barriers' | 'places'>, m: MapModel): BarrierRow[] {
  const numbers = barrierNumbers(pack.barriers);
  const stepOf = new Map<string, { priority: Priority; step: number }>();
  d.rank.plan.forEach((s, i) => s.barrierIds.forEach((id) => stepOf.set(id, { priority: 'high', step: i + 1 })));
  d.rank.more.forEach((s, i) => s.barrierIds.forEach((id) => stepOf.set(id, { priority: 'medium', step: d.rank.plan.length + i + 1 })));
  const doors = pack.places.flatMap((p) => p.entrances.map((e) => ({ place: p, xy: m.nodeXY.get(e.nodeId) })).filter((x) => x.xy));
  const rows = pack.barriers.map((barrier): BarrierRow => {
    const at = barrierXY(m, barrier);
    let near: BarrierRow['near'] = null;
    if (at) {
      for (const dr of doors) {
        const dist = Math.hypot(dr.xy![0] - at[0], dr.xy![1] - at[1]);
        if (!near || dist < near.distanceM) near = { placeId: dr.place.id, name: dr.place.name, distanceM: dist };
      }
    }
    const r = stepOf.get(barrier.id);
    return { barrier, number: numbers.get(barrier.id)!, priority: r?.priority ?? 'low', step: r?.step ?? null, near };
  });
  const order: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
  return rows.sort((a, b) => order[a.priority] - order[b.priority] || (a.step ?? 0) - (b.step ?? 0) || a.number - b.number);
}

/** Five marker shapes, so a barrier's kind is never shown by colour alone. */
export type MarkerShape = 'triangle' | 'square' | 'diamond' | 'circle' | 'pentagon';
export const MARKER_GROUPS: readonly { shape: MarkerShape; label: string; types: readonly Barrier['type'][] }[] = [
  { shape: 'triangle', label: 'Level change (kerb, steps, slope)', types: ['kerb_not_dropped', 'steps_no_ramp', 'slope_steep'] },
  { shape: 'square', label: 'Path surface or space (paving, width, head height, closure)', types: ['broken_paving', 'narrow_or_obstruction', 'head_height_obstruction', 'closure'] },
  { shape: 'diamond', label: 'Crossing', types: ['signal_no_audible', 'uncontrolled_crossing'] },
  { shape: 'circle', label: 'Tactile or guidance', types: ['dropped_kerb_no_tactile', 'tactile_missing_or_damaged', 'no_shoreline'] },
  { shape: 'pentagon', label: 'Other', types: ['other'] },
];
export function markerShape(type: Barrier['type']): MarkerShape {
  return MARKER_GROUPS.find((g) => g.types.includes(type))?.shape ?? 'pentagon';
}

// ------------------------------------------------------------------ exports

export function verificationText(b: Barrier): string {
  const v = b.verification;
  if (v.status === 'verified') return `verified ${v.date} (${v.auditor})`;
  if (v.status === 'estimated') return `estimated (${v.basis.replace('_', ' ')})`;
  return 'unknown';
}

export function dataSourceText(b: Barrier): string {
  if (b.provenance === 'osm') return 'OpenStreetMap tags (© OpenStreetMap contributors, ODbL)';
  if (b.provenance === 'simulated') return 'SIMULATED';
  return b.verification.status === 'estimated' && b.verification.basis === 'user_report' ? 'user report (route page)' : 'team audit';
}

export const PLAN_CSV_COLUMNS = [
  'step', 'in_budget', 'barrier_number', 'barrier_id', 'barrier_type', 'fix', 'quantity', 'unit', 'cost_aed', 'cost_source',
  'verification', 'data_source', 'wheelchair_trips_unlocked', 'blv_trips_unlocked', 'helps_both_groups', 'weighted_trips_unlocked',
  'cumulative_cost_aed', 'cumulative_unlocked', 'cumulative_unlocked_pessimistic', 'lat', 'lon',
] as const;

/** The ranked plan, then the steps "if the budget grows", one row per barrier. */
export function planCsv(d: Dashboard, barriers: readonly Barrier[]): string {
  const byId = new Map(barriers.map((b) => [b.id, b]));
  const numbers = barrierNumbers(barriers);
  const rows: string[][] = [[...PLAN_CSV_COLUMNS]];
  const add = (s: PlanStep, step: number) => {
    for (const id of s.barrierIds) {
      const b = byId.get(id)!;
      rows.push([
        String(step), s.withinBudget ? 'yes' : 'no', String(numbers.get(id)), id, barrierTypeInfo(b.type).label,
        b.fix?.description ?? '', String(b.fix?.quantity ?? ''), b.fix?.unit ?? '', String(b.fix?.costAED ?? ''), b.fix?.costSource ?? '',
        verificationText(b), dataSourceText(b), String(s.byProfile.wheelchair.unlocked.length), String(s.byProfile.blv.unlocked.length),
        s.helpsBoth ? 'yes' : 'no', String(s.unlocked), String(s.cumulativeCostAED), String(s.cumulativeUnlocked.optimistic),
        String(s.cumulativeUnlocked.pessimistic), String(b.location.recorded.lat), String(b.location.recorded.lon),
      ]);
    }
  };
  d.rank.plan.forEach((s, i) => add(s, i + 1));
  d.rank.more.forEach((s, i) => add(s, d.rank.plan.length + i + 1));
  return toCsv(rows);
}

/** Every figure, for metrics.json and the dashboard's JSON export. */
export function metricsJson(d: Dashboard, pack: Pick<SitePack, 'meta'>): unknown {
  const { timings: _timings, ...rank } = d.rank;
  return {
    simulated: d.simulated,
    ...(d.simulated && { warning: 'SIMULATED: these figures use invented data and describe no real place.' }),
    site: pack.meta.siteId,
    areaName: pack.meta.areaName,
    packBuiltAt: pack.meta.builtAt,
    auditDates: pack.meta.auditDates,
    ...(pack.meta.osm && { osm: pack.meta.osm }),
    options: { ...d.options, budgetAED: Number.isFinite(d.options.budgetAED) ? d.options.budgetAED : null },
    headline: d.headline,
    barriersFound: d.barriers,
    tripsBlocked: d.blocked,
    auditCoverage: d.coverage,
    routeCoverage: d.routes,
    ranking: { ...rank, budgetAED: Number.isFinite(rank.budgetAED) ? rank.budgetAED : null },
    curve: unlockCurve(d.rank),
  };
}

/** True when any part of the pack is simulated, or the graph is not from OpenStreetMap. */
export function packIsSimulated(pack: Pick<SitePack, 'meta' | 'barriers' | 'checks' | 'places' | 'trips'>): boolean {
  return (
    pack.meta.osm === null ||
    pack.barriers.some((b) => b.provenance === 'simulated') ||
    pack.checks.some((c) => c.provenance === 'simulated') ||
    pack.places.some((p) => p.provenance === 'simulated') ||
    pack.trips.some((t) => t.dailyEstimate?.provenance === 'simulated')
  );
}
