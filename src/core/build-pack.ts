import { haversineM } from './geo';
import { deriveOsmBarriers, observationToBarrier, supersedeOsm, type Superseded } from './interpret';
import { buildMetricsContext } from './metrics';
import { accessibleFromStepFree } from './places';
import type { Profiles } from './profiles';
import { buildRoutingGraph, resolveStretch } from './route';
import {
  SitePack,
  formatZodError,
  type AuditFile,
  type Barrier,
  type GraphFile,
  type Place,
  type PlacesFile,
  type SegmentCheck,
} from './schema';
import { buildSnapIndex } from './snap';
import { PACK_SCHEMA_VERSION } from './version';

// Builds one site pack from facts: the graph (OSM or simulated), the team's audit and places,
// and the profiles config. Everything interpretive happens here, so re-running it after a
// corrected threshold or cost needs no new data.

export interface BuildPackInput {
  graph: GraphFile;
  audit?: AuditFile;
  places: PlacesFile;
  profiles: Profiles;
  builtAt: string;
  maxSnapM: number;
  duplicateRadiusM: number;
  bentRatio: number;
  /** Allow simulated records in a site whose graph is real OSM data (refused by default). */
  allowSimulated?: boolean;
}

export interface BuildPackReport {
  errors: string[];
  warnings: string[];
  osmBarriers: number;
  auditBarriers: number;
  /** OSM estimates replaced by an audit record of the same type nearby. */
  superseded: Superseded[];
  /** Audit observations that could not become barriers (unplaced, too far from a path). */
  skipped: { id: string; reason: string }[];
  checksResolved: number;
  segmentChecks: number;
  /**
   * Entrances given as coordinates: distance to the nearest path (checked against maxSnapM) and
   * to the junction the place is joined at (OSM entrance points often sit on building outlines,
   * which no mapped path reaches).
   */
  entranceSnaps: { place: string; entrance?: string; pathM: number; nodeM: number }[];
}

export function buildPack(input: BuildPackInput): { pack?: SitePack; report: BuildPackReport } {
  const { graph, audit, places, profiles } = input;
  const report: BuildPackReport = {
    errors: [],
    warnings: [],
    osmBarriers: 0,
    auditBarriers: 0,
    superseded: [],
    skipped: [],
    checksResolved: 0,
    segmentChecks: 0,
    entranceSnaps: [],
  };
  const siteId = graph.meta.siteId;
  if (audit && audit.siteId !== siteId) report.errors.push(`the audit file is for site "${audit.siteId}", not "${siteId}"`);
  if (places.siteId !== siteId) report.errors.push(`the places file is for site "${places.siteId}", not "${siteId}"`);
  const realSite = graph.meta.osm !== null;
  const simulatedRecords =
    [...(audit?.observations ?? []), ...(audit?.checks ?? [])].some((r) => r.provenance === 'simulated') ||
    places.places.some((p) => p.provenance === 'simulated');
  if (realSite && simulatedRecords && !input.allowSimulated) {
    report.errors.push('simulated records in a real site: refused (pass --allow-simulated to override; the pack is then labelled SIMULATED)');
  }
  if (report.errors.length > 0) return { report };
  const userReports = (audit?.observations ?? []).filter((o) => o.verification.status === 'estimated' && o.verification.basis === 'user_report').map((o) => o.id);
  if (userReports.length > 0) {
    report.warnings.push(
      `${userReports.length} user ${userReports.length === 1 ? 'report' : 'reports'} from the route page included (${userReports.join(', ')}): each is placed only at the start of a route step and not checked by the team; review before quoting figures`,
    );
  }

  const snap = buildSnapIndex(graph.edges, graph.meta.projection);
  const rg = buildRoutingGraph(graph);

  // Barriers: OSM-derived estimates, then audit observations.
  const osm = realSite ? deriveOsmBarriers(graph, profiles) : [];
  const auditBarriers: Barrier[] = [];
  for (const obs of audit?.observations ?? []) {
    const r = observationToBarrier(obs, snap, profiles, input.maxSnapM);
    if (!r.ok) {
      report.skipped.push({ id: r.observationId, reason: r.message });
      continue;
    }
    let b = r.barrier;
    if (b.at.kind === 'stretch' && !b.at.resolved && obs.location.from && obs.location.to) {
      const a = snap.nearest(obs.location.from, input.maxSnapM)!;
      const z = snap.nearest(obs.location.to, input.maxSnapM)!;
      const res = resolveStretch(rg, { snap: a, point: obs.location.from }, { snap: z, point: obs.location.to }, input.bentRatio);
      if (!res) report.warnings.push(`${obs.id}: the two ends are not connected by mapped paths; left unresolved (not ranked)`);
      else {
        if (res.bent) report.warnings.push(`${obs.id}: the stretch path is ${Math.round(res.pathLengthM)} m for ${Math.round(res.straightLineM)} m end to end; it may bend (record bends as two rows)`);
        b = { ...b, at: { kind: 'stretch', edgeIds: res.edgeIds, resolved: true } };
      }
    }
    auditBarriers.push(b);
  }
  const { kept, superseded } = supersedeOsm(osm, auditBarriers, input.duplicateRadiusM);
  report.osmBarriers = kept.length;
  report.auditBarriers = auditBarriers.length;
  report.superseded = superseded;

  // Checked stretches → one SegmentCheck per edge walked.
  const checks: SegmentCheck[] = [];
  for (const c of audit?.checks ?? []) {
    const a = snap.nearest(c.from, input.maxSnapM);
    if (!a) {
      report.warnings.push(`${c.id}: start is more than ${input.maxSnapM} m from every mapped path; check left out`);
      continue;
    }
    let edgeIds = [a.edgeId];
    if (c.to) {
      const z = snap.nearest(c.to, input.maxSnapM);
      const res = z && resolveStretch(rg, { snap: a, point: c.from }, { snap: z, point: c.to }, input.bentRatio);
      if (!res) {
        report.warnings.push(`${c.id}: end is too far from a path or not connected to the start; check left out`);
        continue;
      }
      if (res.bent) report.warnings.push(`${c.id}: the stretch path is ${Math.round(res.pathLengthM)} m for ${Math.round(res.straightLineM)} m end to end; it may bend`);
      edgeIds = res.edgeIds;
    }
    report.checksResolved += 1;
    edgeIds.forEach((edgeId, i) =>
      checks.push({
        id: `${c.id}#${i + 1}`,
        edgeId,
        aspects: c.aspects,
        status: c.check.status,
        ...(c.check.status === 'estimated' && { basis: c.check.basis }),
        date: c.recorded.date,
        auditor: c.recorded.auditor,
        provenance: c.provenance,
        ...(c.notes !== undefined && { notes: c.notes }),
      }),
    );
  }
  report.segmentChecks = checks.length;

  // Places: an entrance given as coordinates must be within maxSnapM of a path; it is then joined
  // to the nearest junction (routes run between junctions).
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const packPlaces: Place[] = places.places.map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category,
    ...(p.aka !== undefined && { aka: p.aka }),
    ...(p.coordConfidence !== undefined && { coordConfidence: p.coordConfidence }),
    ...(p.source !== undefined && { source: p.source }),
    ...(p.note !== undefined && { note: p.note }),
    provenance: p.provenance,
    entrances: p.entrances.map((e) => {
      const flags = {
        ...(e.name !== undefined && { name: e.name }),
        accessibleEntrance: accessibleFromStepFree(e.stepFreeEntrance),
        stepFreeEntrance: e.stepFreeEntrance,
        ...(e.stepFreeSource !== undefined && { stepFreeSource: e.stepFreeSource }),
      };
      if ('nodeId' in e) return { nodeId: e.nodeId, ...flags };
      let best = graph.nodes[0]!;
      let bestD = Infinity;
      for (const n of graph.nodes) {
        const d = haversineM(e, n);
        if (d < bestD) {
          bestD = d;
          best = n;
        }
      }
      const pathM = snap.nearest(e, Infinity)?.distanceM ?? Infinity;
      report.entranceSnaps.push({ place: p.id, ...(e.name !== undefined && { entrance: e.name }), pathM: r1(pathM), nodeM: r1(bestD) });
      if (pathM > input.maxSnapM) {
        const which = e.name !== undefined ? `entrance "${e.name}"` : 'an entrance';
        report.errors.push(`place "${p.id}": ${which} is ${Math.round(pathM)} m from the nearest path; check its coordinates`);
      }
      return { nodeId: best.id, ...flags };
    }),
  }));

  const dates = [...new Set([...(audit?.observations ?? []).map((o) => o.recorded.date), ...(audit?.checks ?? []).map((c) => c.recorded.date)])].sort();
  const parsed = SitePack.safeParse({
    kind: 'butterflynav-site-pack',
    schemaVersion: PACK_SCHEMA_VERSION,
    meta: {
      siteId,
      areaName: graph.meta.areaName,
      bbox: graph.meta.bbox,
      projection: graph.meta.projection,
      osm: graph.meta.osm,
      auditDates: dates,
      builtAt: input.builtAt,
    },
    profiles: profiles.config,
    unitCosts: [...profiles.costs.values()],
    nodes: graph.nodes,
    edges: graph.edges,
    barriers: [...kept, ...auditBarriers],
    checks,
    places: packPlaces,
    trips: places.trips,
    tripSets: places.tripSets,
  });
  if (!parsed.success) {
    report.errors.push(`the pack does not validate:\n${formatZodError(parsed.error)}`);
    return { report };
  }
  try {
    buildMetricsContext({ ...parsed.data, config: parsed.data.profiles }); // checks every reference
  } catch (e) {
    report.errors.push(e instanceof Error ? e.message : String(e));
  }
  return report.errors.length > 0 ? { report } : { pack: parsed.data, report };
}
