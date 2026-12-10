import { edgeConfidence, type Confidence, type EdgeConfidence } from './confidence';
import { buildCostModel, buildRoutingGraph, routeTrip, type CostModel, type RoutingGraph, type TripOutcome } from './route';
import {
  ProfileId,
  type Barrier,
  type BarrierType,
  type GraphEdge,
  type GraphNode,
  type Place,
  type ProfilesConfig,
  type Provenance,
  type SegmentCheck,
  type Trip,
  type TripSet,
} from './schema';

// The numbers the submission quotes (docs/METHOD.md). Every trip-based figure is computed
// twice: optimistic (unknown paths treated as passable; the headline, counting only known
// barriers) and pessimistic (unknown paths treated as blocked).

export type RangeMode = 'optimistic' | 'pessimistic';
export interface Range<T> {
  optimistic: T;
  pessimistic: T;
}

export interface MetricsContext {
  g: RoutingGraph;
  barriers: readonly Barrier[];
  checks: readonly SegmentCheck[];
  places: ReadonlyMap<string, Place>;
  trips: readonly Trip[];
  tripSets: readonly TripSet[];
  config: ProfilesConfig;
  confidence: ReadonlyMap<string, EdgeConfidence>;
  /** True when any barrier, check, place or trip estimate used here is simulated. */
  containsSimulatedData: boolean;
}

export interface MetricsInput {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  barriers: readonly Barrier[];
  checks: readonly SegmentCheck[];
  places: readonly Place[];
  trips: readonly Trip[];
  tripSets: readonly TripSet[];
  config: ProfilesConfig;
}

/** Builds the routing graph and confidence labels once, after checking every reference. */
export function buildMetricsContext(input: MetricsInput): MetricsContext {
  const errors: string[] = [];
  const nodeIds = new Set(input.nodes.map((n) => n.id));
  const places = new Map(input.places.map((p) => [p.id, p]));
  for (const p of input.places) {
    for (const e of p.entrances) if (!nodeIds.has(e.nodeId)) errors.push(`place "${p.id}": entrance node "${e.nodeId}" is not in the graph`);
  }
  const tripIds = new Set<string>();
  for (const t of input.trips) {
    if (tripIds.has(t.id)) errors.push(`duplicate trip id "${t.id}"`);
    tripIds.add(t.id);
    for (const end of [t.from, t.to]) if (!places.has(end)) errors.push(`trip "${t.id}": no place "${end}"`);
  }
  for (const s of input.tripSets) {
    for (const id of s.tripIds) if (!tripIds.has(id)) errors.push(`trip set "${s.id}": no trip "${id}"`);
  }
  if (errors.length > 0) throw new Error(`cannot compute metrics:\n${errors.join('\n')}`);

  const simulated =
    input.barriers.some((b) => b.provenance === 'simulated') ||
    input.checks.some((c) => c.provenance === 'simulated') ||
    input.places.some((p) => p.provenance === 'simulated') ||
    input.trips.some((t) => t.dailyEstimate?.provenance === 'simulated');

  return {
    g: buildRoutingGraph(input),
    barriers: input.barriers,
    checks: input.checks,
    places,
    trips: input.trips,
    tripSets: input.tripSets,
    config: input.config,
    confidence: edgeConfidence({ nodes: input.nodes, edges: input.edges, barriers: input.barriers, checks: input.checks, config: input.config }),
    containsSimulatedData: simulated,
  };
}

// ------------------------------------------------------------------ 1. barriers found

export interface BarriersFound {
  simulated: boolean;
  total: number;
  byType: Partial<Record<BarrierType, number>>;
  /** Barriers whose effect for the group is not "none". */
  byProfile: Record<ProfileId, number>;
  affectsBoth: number;
  byVerification: Record<Confidence, number>;
  byProvenance: Partial<Record<Provenance, number>>;
  /** Not ranking candidates, listed so they stay visible. */
  needsCost: string[];
  noFix: string[];
  unresolvedStretch: string[];
}

const inc = <K extends string>(r: Partial<Record<K, number>>, k: K) => {
  r[k] = (r[k] ?? 0) + 1;
};

export function barriersFound(ctx: MetricsContext): BarriersFound {
  const out: BarriersFound = {
    simulated: ctx.containsSimulatedData,
    total: ctx.barriers.length,
    byType: {},
    byProfile: { wheelchair: 0, blv: 0 },
    affectsBoth: 0,
    byVerification: { verified: 0, estimated: 0, unknown: 0 },
    byProvenance: {},
    needsCost: [],
    noFix: [],
    unresolvedStretch: [],
  };
  for (const b of ctx.barriers) {
    inc(out.byType, b.type);
    const affected = ProfileId.options.filter((p) => b.affects[p].kind !== 'none');
    for (const p of affected) out.byProfile[p] += 1;
    if (affected.length === ProfileId.options.length) out.affectsBoth += 1;
    out.byVerification[b.verification.status] += 1;
    inc(out.byProvenance, b.provenance);
    const reason = notCandidateReason(b);
    if (reason === 'no_fix') out.noFix.push(b.id);
    if (reason === 'needs_cost') out.needsCost.push(b.id);
    if (reason === 'unresolved_stretch') out.unresolvedStretch.push(b.id);
  }
  return out;
}

// ------------------------------------------------------------------ trip evaluation

export interface TripEval {
  tripId: string;
  profile: ProfileId;
  outcome: TripOutcome | 'no_usable_entrance';
  passable: boolean;
  /** The route's barrier cost (without the unknown penalty); null when there is no route. */
  costKnown: number | null;
  /** Wheelchair only: an entrance whose accessibility is not known was used (or could be). */
  entranceUnknown: boolean;
}
export type TripEvals = ReadonlyMap<string, Record<ProfileId, TripEval>>;

/** Entrances a group can use: wheelchair users skip those marked not accessible. */
function usableEntrances(place: Place, profile: ProfileId): Place['entrances'] {
  return profile === 'wheelchair' ? place.entrances.filter((e) => e.accessibleEntrance !== false) : place.entrances;
}

function evalTrip(ctx: MetricsContext, model: CostModel, trip: Trip): TripEval {
  const profile = model.profile;
  const from = usableEntrances(ctx.places.get(trip.from)!, profile);
  const to = usableEntrances(ctx.places.get(trip.to)!, profile);
  const base = { tripId: trip.id, profile };
  const unknownAmong = (list: Place['entrances']) => profile === 'wheelchair' && list.some((e) => e.accessibleEntrance === null);
  if (from.length === 0 || to.length === 0) {
    return { ...base, outcome: 'no_usable_entrance', passable: false, costKnown: null, entranceUnknown: unknownAmong([...from, ...to]) };
  }
  const r = routeTrip(ctx.g, model, ctx.confidence, from.map((e) => e.nodeId), to.map((e) => e.nodeId), ctx.config.thresholds.detourRatio.value);
  let entranceUnknown: boolean;
  if (r.route && profile === 'wheelchair') {
    const start = r.route.nodeIds[0]!;
    const end = r.route.nodeIds[r.route.nodeIds.length - 1]!;
    entranceUnknown =
      from.some((e) => e.nodeId === start && e.accessibleEntrance === null) || to.some((e) => e.nodeId === end && e.accessibleEntrance === null);
  } else entranceUnknown = unknownAmong([...from, ...to]);
  return { ...base, outcome: r.outcome, passable: r.passable, costKnown: r.route?.costKnown ?? null, entranceUnknown };
}

export interface EvaluateOptions {
  mode: RangeMode;
  /** Barriers treated as fixed. */
  fixed?: ReadonlySet<string>;
}

/** Routes every trip for both groups. */
export function evaluateTrips(ctx: MetricsContext, opts: EvaluateOptions): TripEvals {
  const unknownMode = opts.mode === 'optimistic' ? 'passable' : 'blocked';
  const models = Object.fromEntries(
    ProfileId.options.map((p) => [
      p,
      buildCostModel(ctx.g, ctx.barriers, ctx.confidence, p, ctx.config, { unknownMode, ...(opts.fixed && { fixed: opts.fixed }) }),
    ]),
  ) as Record<ProfileId, CostModel>;
  const out = new Map<string, Record<ProfileId, TripEval>>();
  for (const t of ctx.trips) {
    out.set(t.id, { wheelchair: evalTrip(ctx, models.wheelchair, t), blv: evalTrip(ctx, models.blv, t) });
  }
  return out;
}

export function withRange<T>(f: (mode: RangeMode) => T): Range<T> {
  return { optimistic: f('optimistic'), pessimistic: f('pessimistic') };
}

// ------------------------------------------------------------------ 2. trips blocked

export interface BlockedCount {
  count: number;
  /** Sum of trip weights. */
  weighted: number;
  tripIds: string[];
}

export interface TripsBlocked {
  simulated: boolean;
  /** null = all trips. */
  setId: string | null;
  name: string;
  trips: number;
  byProfile: Record<ProfileId, BlockedCount>;
  /** Blocked for at least one group. */
  anyGroup: BlockedCount;
  bothGroups: BlockedCount;
  /** Σ over groups of group weight × weighted blocked (the ranking objective, counted as blocked). */
  objective: number;
}

const emptyCount = (): BlockedCount => ({ count: 0, weighted: 0, tripIds: [] });
const addTo = (c: BlockedCount, t: Trip) => {
  c.count += 1;
  c.weighted += t.weight;
  c.tripIds.push(t.id);
};

/** First all trips, then one entry per trip set. */
export function tripsBlocked(ctx: MetricsContext, evals: TripEvals): TripsBlocked[] {
  const weight = profileWeights(ctx.config);
  const summarise = (setId: string | null, name: string, trips: readonly Trip[]): TripsBlocked => {
    const r: TripsBlocked = {
      simulated: ctx.containsSimulatedData,
      setId,
      name,
      trips: trips.length,
      byProfile: { wheelchair: emptyCount(), blv: emptyCount() },
      anyGroup: emptyCount(),
      bothGroups: emptyCount(),
      objective: 0,
    };
    for (const t of trips) {
      const e = evals.get(t.id)!;
      const blocked = ProfileId.options.filter((p) => !e[p].passable);
      for (const p of blocked) addTo(r.byProfile[p], t);
      if (blocked.length > 0) addTo(r.anyGroup, t);
      if (blocked.length === ProfileId.options.length) addTo(r.bothGroups, t);
    }
    r.objective = ProfileId.options.reduce((s, p) => s + weight[p] * r.byProfile[p].weighted, 0);
    return r;
  };
  const byId = new Map(ctx.trips.map((t) => [t.id, t]));
  return [
    summarise(null, 'All trips', ctx.trips),
    ...ctx.tripSets.map((s) => summarise(s.id, s.name, s.tripIds.map((id) => byId.get(id)!))),
  ];
}

function profileWeights(config: ProfilesConfig): Record<ProfileId, number> {
  return Object.fromEntries(config.profiles.map((p) => [p.id, p.weight])) as Record<ProfileId, number>;
}

// ------------------------------------------------------------------ 3 and 4. fixes

export type NotCandidateReason = 'no_fix' | 'needs_cost' | 'unresolved_stretch';

/** Why a barrier cannot be ranked as a fix, or undefined when it can. */
export function notCandidateReason(b: Barrier): NotCandidateReason | undefined {
  if (!b.fix) return 'no_fix';
  if (b.fix.costAED === null) return 'needs_cost';
  if (b.at.kind === 'stretch' && !b.at.resolved) return 'unresolved_stretch';
  return undefined;
}

/** Barriers that can be funded: a fix with a known cost and a known position. */
export function fixCandidates(ctx: MetricsContext): Barrier[] {
  return ctx.barriers.filter((b) => notCandidateReason(b) === undefined);
}

export interface ProfileGain {
  /** Trips that become passable. */
  unlocked: string[];
  unlockedWeighted: number;
  /** Trips passable before and after whose cost falls by at least the configured share. */
  cheaper: string[];
  helps: boolean;
}

export interface FixImpact {
  simulated: boolean;
  barrierIds: string[];
  costAED: number;
  byProfile: Record<ProfileId, ProfileGain>;
  /** Σ over groups of group weight × weighted trips unlocked. */
  unlocked: number;
  /** unlocked ÷ cost; null when the cost is 0. */
  perAED: number | null;
  per10kAED: number | null;
  helpsBoth: boolean;
}

/**
 * The effect of fixing these barriers together, compared with `before` (today, nothing fixed,
 * unless given). Throws for a barrier that is not a fix candidate.
 */
export function fixImpact(ctx: MetricsContext, barrierIds: readonly string[], mode: RangeMode, before?: TripEvals): FixImpact {
  const byId = new Map(ctx.barriers.map((b) => [b.id, b]));
  let costAED = 0;
  for (const id of barrierIds) {
    const b = byId.get(id);
    if (!b) throw new Error(`no barrier "${id}"`);
    const reason = notCandidateReason(b);
    if (reason) throw new Error(`barrier "${id}" is not a fix candidate (${reason.replace('_', ' ')})`);
    costAED += b.fix!.costAED!;
  }
  const was = before ?? evaluateTrips(ctx, { mode });
  const now = evaluateTrips(ctx, { mode, fixed: new Set(barrierIds) });
  const dropShare = ctx.config.thresholds.helpsCostDropPct.value / 100;
  const weight = profileWeights(ctx.config);

  const byProfile = {} as Record<ProfileId, ProfileGain>;
  for (const p of ProfileId.options) {
    const gain: ProfileGain = { unlocked: [], unlockedWeighted: 0, cheaper: [], helps: false };
    for (const t of ctx.trips) {
      const a = was.get(t.id)![p];
      const b = now.get(t.id)![p];
      if (!a.passable && b.passable) {
        gain.unlocked.push(t.id);
        gain.unlockedWeighted += t.weight;
      } else if (a.passable && b.passable && a.costKnown !== null && b.costKnown !== null && a.costKnown > 0) {
        if ((a.costKnown - b.costKnown) / a.costKnown >= dropShare - 1e-12) gain.cheaper.push(t.id);
      }
    }
    gain.helps = gain.unlocked.length > 0 || gain.cheaper.length > 0;
    byProfile[p] = gain;
  }
  const unlocked = ProfileId.options.reduce((s, p) => s + weight[p] * byProfile[p].unlockedWeighted, 0);
  const perAED = costAED > 0 ? unlocked / costAED : null;
  return {
    simulated: ctx.containsSimulatedData,
    barrierIds: [...barrierIds],
    costAED,
    byProfile,
    unlocked,
    perAED,
    per10kAED: perAED === null ? null : perAED * 10_000,
    helpsBoth: ProfileId.options.every((p) => byProfile[p].helps),
  };
}

export interface FixList {
  simulated: boolean;
  impacts: FixImpact[];
  /** Fixes that help both groups on their own. */
  helpsBothCount: number;
}

/** Every candidate fixed on its own, against today. */
export function allFixImpacts(ctx: MetricsContext, mode: RangeMode): FixList {
  const before = evaluateTrips(ctx, { mode });
  const impacts = fixCandidates(ctx).map((b) => fixImpact(ctx, [b.id], mode, before));
  return { simulated: ctx.containsSimulatedData, impacts, helpsBothCount: impacts.filter((i) => i.helpsBoth).length };
}

// ------------------------------------------------------------------ 6. audit coverage

export interface AuditCoverage {
  simulated: boolean;
  edges: number;
  lengthM: number;
  /** Edges with at least one "checked" row. */
  walked: { edges: number; lengthM: number; shareByCount: number; shareByLength: number };
  verified: Record<ProfileId, { edges: number; lengthM: number; shareByLength: number }>;
}

export function auditCoverage(ctx: MetricsContext): AuditCoverage {
  const checked = new Set(ctx.checks.map((c) => c.edgeId));
  const edges = ctx.g.edges;
  const lengthM = edges.reduce((s, e) => s + e.lengthM, 0);
  const walked = edges.filter((e) => checked.has(e.id));
  const walkedLen = walked.reduce((s, e) => s + e.lengthM, 0);
  const share = (x: number, of: number) => (of > 0 ? x / of : 0);
  const verified = {} as AuditCoverage['verified'];
  for (const p of ProfileId.options) {
    const v = edges.filter((e) => ctx.confidence.get(e.id)?.[p] === 'verified');
    const len = v.reduce((s, e) => s + e.lengthM, 0);
    verified[p] = { edges: v.length, lengthM: len, shareByLength: share(len, lengthM) };
  }
  return {
    simulated: ctx.containsSimulatedData,
    edges: edges.length,
    lengthM,
    walked: { edges: walked.length, lengthM: walkedLen, shareByCount: share(walked.length, edges.length), shareByLength: share(walkedLen, lengthM) },
    verified,
  };
}
