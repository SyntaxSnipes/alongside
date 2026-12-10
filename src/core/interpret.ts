import { barrierTypeInfo } from './barrier-types';
import { haversineM } from './geo';
import { fixFor, resolveEffects, type EffectFacts, type Profiles } from './profiles';
import type {
  Barrier,
  BarrierObservation,
  BarrierPlacement,
  BarrierType,
  Effect,
  GraphEdge,
  GraphFile,
  GraphNode,
  Measured,
  ProfileId,
  TactilePaving,
} from './schema';
import type { SnapIndex } from './snap';

// Interpretation: facts (audit observations, OSM tags) → Barriers with per-group effects,
// a fix and a cost. The facts themselves are never changed, so a corrected threshold or
// matrix cell only needs this step re-run.

// ------------------------------------------------------------------ audit observations

export type ObservationResult =
  | { ok: true; barrier: Barrier }
  | { ok: false; observationId: string; reason: 'unplaced' | 'too_far'; message: string };

function factsFromMeasured(m: Measured): EffectFacts {
  return {
    ...(m.gradientPct !== undefined && { gradientPct: m.gradientPct }),
    ...(m.clearWidthCm !== undefined && { clearWidthCm: m.clearWidthCm }),
  };
}

/**
 * One audit observation → one Barrier. A point type becomes an edge_point; a stretch with
 * two recorded ends lists both end edges, resolved later by routing. Unplaced observations
 * and ones too far from any path are returned as skipped, with the reason.
 */
export function observationToBarrier(
  obs: BarrierObservation,
  snap: SnapIndex,
  profiles: Profiles,
  maxSnapM: number,
): ObservationResult {
  const from = obs.location.from;
  if (!from) {
    return { ok: false, observationId: obs.id, reason: 'unplaced', message: `${obs.id}: no coordinates; place it on the map first` };
  }
  const a = snap.nearest(from, maxSnapM);
  if (!a) {
    return {
      ok: false,
      observationId: obs.id,
      reason: 'too_far',
      message: `${obs.id}: more than ${maxSnapM} m from every mapped path; check the coordinates`,
    };
  }

  const to = obs.location.to;
  const isStretch = barrierTypeInfo(obs.type).where !== 'point';
  let at: BarrierPlacement;
  let endToEndM: number | undefined;
  if (isStretch && to) {
    const b = snap.nearest(to, maxSnapM);
    if (!b) {
      return {
        ok: false,
        observationId: obs.id,
        reason: 'too_far',
        message: `${obs.id}: the "to" point is more than ${maxSnapM} m from every mapped path; check the coordinates`,
      };
    }
    const edgeIds = a.edgeId === b.edgeId ? [a.edgeId] : [a.edgeId, b.edgeId];
    at = { kind: 'stretch', edgeIds, resolved: edgeIds.length === 1 };
    endToEndM = haversineM(from, to);
  } else if (isStretch) {
    // A stretch type recorded at one point: it covers the nearest edge.
    at = { kind: 'stretch', edgeIds: [a.edgeId], resolved: true };
  } else {
    at = { kind: 'edge_point', edgeId: a.edgeId, t: a.t };
  }

  const { affects, overridden } = resolveEffects(obs.type, factsFromMeasured(obs.measured), profiles.config, obs.affectsOverride);
  const fix = fixFor(obs.type, profiles, {
    ...(obs.measured.lengthM !== undefined && { measuredLengthM: obs.measured.lengthM }),
    ...(endToEndM !== undefined && { endToEndM }),
  });

  return {
    ok: true,
    barrier: {
      id: `audit:${obs.id}`,
      observationId: obs.id,
      type: obs.type,
      notes: obs.notes,
      at,
      location: {
        recorded: {
          lat: from.lat,
          lon: from.lon,
          ...(from.accuracyM !== undefined && { accuracyM: from.accuracyM }),
          method: obs.location.method,
        },
        snapDistanceM: a.distanceM,
      },
      affects,
      affectsOverridden: overridden,
      measured: obs.measured,
      fix,
      verification: obs.verification,
      provenance: obs.provenance,
      ...(obs.photoRef !== undefined && { photoRef: obs.photoRef }),
    },
  };
}

// ------------------------------------------------------------------ OSM-derived barriers

/** Smoothness values at or below which a wheelchair is not expected to pass (Key:smoothness). */
const ROUGH = new Set(['bad', 'very_bad', 'horrible', 'very_horrible', 'impassable']);
/** Tactile paving values that count as a usable warning. incorrect, partial and primitive do not. */
const USABLE_TACTILE = new Set<TactilePaving>(['yes', 'contrasted']);
/** Road widths are carriageway widths, so the clear-width rule is applied to paths only. */
const ROAD_KINDS = new Set(['road', 'service_road']);

interface OsmCandidate {
  type: BarrierType;
  at: BarrierPlacement;
  point: { lat: number; lon: number };
  tags: string;
  facts?: EffectFacts;
  measured?: Measured;
  notes?: string;
  override?: Partial<Record<ProfileId, Effect>>;
}

function midpoint(e: GraphEdge): { lat: number; lon: number } {
  const [lon, lat] = e.geometry[Math.floor(e.geometry.length / 2)]!;
  return { lat, lon };
}

/** Crossing rules, shared by crossing nodes and footway=crossing edges. */
function crossingType(
  crossing: { kind: string; signals?: boolean } | undefined,
  audible: string | undefined,
): { type: BarrierType; tags: string } | undefined {
  if (!crossing || crossing.kind === 'no') return undefined;
  if (crossing.kind === 'informal') return { type: 'uncontrolled_crossing', tags: 'crossing=informal' };
  if (crossing.signals === false) return { type: 'uncontrolled_crossing', tags: 'crossing:signals=no' };
  if (crossing.signals === true && audible === 'no') {
    return { type: 'signal_no_audible', tags: 'crossing:signals=yes, traffic_signals:sound=no' };
  }
  return undefined; // signals unknown: the crossing stays "unknown", no guessed barrier
}

function nodeCandidates(n: GraphNode): OsmCandidate[] {
  const out: OsmCandidate[] = [];
  const at: BarrierPlacement = { kind: 'node', nodeId: n.id };
  const point = { lat: n.lat, lon: n.lon };
  const kerb = n.attrs.kerb?.value;
  if (kerb === 'raised' || kerb === 'rolled') out.push({ type: 'kerb_not_dropped', at, point, tags: `kerb=${kerb}` });
  if ((kerb === 'lowered' || kerb === 'flush') && n.attrs.tactilePaving?.value === 'no') {
    out.push({ type: 'dropped_kerb_no_tactile', at, point, tags: `kerb=${kerb}, tactile_paving=no` });
  }
  const c = crossingType(n.attrs.crossing?.value, n.attrs.audibleSignal?.value);
  if (c) out.push({ ...c, at, point });
  return out;
}

function edgeCandidates(e: GraphEdge, profiles: Profiles): OsmCandidate[] {
  const out: OsmCandidate[] = [];
  const point = midpoint(e);
  const mid: BarrierPlacement = { kind: 'edge_point', edgeId: e.id, t: 0.5 };
  const whole: BarrierPlacement = { kind: 'stretch', edgeIds: [e.id], resolved: true };
  const a = e.attrs;
  const th = profiles.config.thresholds;

  if (e.kind === 'steps' && a.rampWheelchair?.value !== true) {
    const tactile = a.tactilePaving?.value;
    out.push({
      type: 'steps_no_ramp',
      at: mid,
      point,
      tags: 'highway=steps without ramp:wheelchair=yes',
      facts: {
        ...(a.handrail && { handrail: a.handrail.value }),
        ...(tactile !== undefined && { tactileWarning: USABLE_TACTILE.has(tactile) }),
      },
      ...(a.stepCount && { measured: { stepCount: a.stepCount.value } }),
    });
  }
  const c = crossingType(a.crossing?.value, a.audibleSignal?.value);
  if (c) out.push({ ...c, at: mid, point });

  const incline = a.inclinePct?.value;
  if (incline !== undefined && Math.abs(incline) >= th.maxRampGradientPct.value) {
    out.push({
      type: 'slope_steep',
      at: whole,
      point,
      tags: `incline ${Math.round(incline * 10) / 10}%`,
      facts: { gradientPct: incline },
      measured: { gradientPct: incline },
    });
  }
  const widthCm = a.widthM ? Math.round(a.widthM.value * 100) : undefined;
  if (widthCm !== undefined && !ROAD_KINDS.has(e.kind) && widthCm < th.minClearWidthCm.value) {
    out.push({
      type: 'narrow_or_obstruction',
      at: mid,
      point,
      tags: `width=${a.widthM!.value}`,
      facts: { clearWidthCm: widthCm },
      measured: { clearWidthCm: widthCm },
    });
  }
  const smooth = a.smoothness?.value;
  if (smooth !== undefined && ROUGH.has(smooth)) {
    out.push({ type: 'broken_paving', at: whole, point, tags: `smoothness=${smooth}` });
  }
  if (a.wheelchair?.value === 'no') {
    out.push({
      type: 'other',
      at: whole,
      point,
      tags: 'wheelchair=no',
      notes: 'OSM says wheelchair=no on this path; reason not recorded in OSM.',
      override: { wheelchair: { kind: 'block' } },
    });
  }
  return out;
}

function placementKey(at: BarrierPlacement): string {
  switch (at.kind) {
    case 'node':
      return at.nodeId;
    case 'edge_point':
      return at.edgeId;
    case 'stretch':
      return at.edgeIds.join('+');
  }
}

/**
 * Barriers that OSM tags already imply, all "estimated" with basis osm_tags. Facts that are
 * not tagged create nothing: an untagged crossing is unknown, not assumed to be a barrier.
 */
export function deriveOsmBarriers(graph: Pick<GraphFile, 'nodes' | 'edges'>, profiles: Profiles): Barrier[] {
  const candidates = [...graph.nodes.flatMap(nodeCandidates), ...graph.edges.flatMap((e) => edgeCandidates(e, profiles))];
  return candidates.map((c) => {
    const { affects, overridden } = resolveEffects(c.type, c.facts ?? {}, profiles.config, c.override);
    return {
      id: `osm:${c.type}:${placementKey(c.at)}`,
      type: c.type,
      notes: c.notes ?? '',
      at: c.at,
      location: { recorded: { ...c.point, method: 'osm' }, snapDistanceM: 0 },
      affects,
      affectsOverridden: overridden,
      ...(c.measured && { measured: c.measured }),
      fix: fixFor(c.type, profiles),
      verification: { status: 'estimated', basis: 'osm_tags', note: c.tags },
      provenance: 'osm',
    };
  });
}

// ------------------------------------------------------------------ audit replaces OSM

export interface Superseded {
  osmBarrierId: string;
  auditBarrierId: string;
  distanceM: number;
}

/**
 * Drops each OSM-derived barrier that an audit barrier of the same type, within radiusM,
 * describes: someone looked at it on the ground, so the audit record is the one to keep.
 */
export function supersedeOsm(
  osm: readonly Barrier[],
  audit: readonly Barrier[],
  radiusM: number,
): { kept: Barrier[]; superseded: Superseded[] } {
  const kept: Barrier[] = [];
  const superseded: Superseded[] = [];
  for (const o of osm) {
    let best: Superseded | undefined;
    for (const a of audit) {
      if (a.type !== o.type) continue;
      const d = haversineM(o.location.recorded, a.location.recorded);
      if (d <= radiusM && (!best || d < best.distanceM)) best = { osmBarrierId: o.id, auditBarrierId: a.id, distanceM: d };
    }
    if (best) superseded.push(best);
    else kept.push(o);
  }
  return { kept, superseded };
}
