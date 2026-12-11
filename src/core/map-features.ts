import { barrierTypeInfo } from './barrier-types';
import type { Confidence } from './confidence';
import { barrierXY, markerShape, type MapModel, type MarkerShape, type XY } from './dashboard';
import type { NavResult } from './directions';
import { mapProjection } from './live-nav';
import type { MetricsContext } from './metrics';
import type { AuditFile, Barrier, ProfileId, SitePack } from './schema';

// GeoJSON for the WebGL map (MapLibre): pure, so it is unit tested like the rest of the engine.
// Path geometry comes straight from the pack, which stores it as [lon, lat]; points the engine
// works out in map metres (barriers, the live position) are turned back into [lon, lat].

export type LngLat = [number, number];
export type LngLatBounds = [LngLat, LngLat];

export interface LineFeature<P> {
  type: 'Feature';
  geometry: { type: 'LineString'; coordinates: LngLat[] };
  properties: P;
}
export interface PointFeature<P> {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: LngLat };
  properties: P;
}
export interface PolygonFeature<P> {
  type: 'Feature';
  geometry: { type: 'Polygon'; coordinates: LngLat[][] };
  properties: P;
}
export interface Collection<F> {
  type: 'FeatureCollection';
  features: F[];
}

export const collection = <F>(features: F[]): Collection<F> => ({ type: 'FeatureCollection', features });

/** Lines for the given edges, in the order given, with properties from `props`. Unknown ids are skipped. */
export function edgeLines<P>(pack: Pick<SitePack, 'edges'>, ids: Iterable<string>, props: (id: string) => P): Collection<LineFeature<P>> {
  const byId = new Map(pack.edges.map((e) => [e.id, e]));
  const out: LineFeature<P>[] = [];
  for (const id of ids) {
    const e = byId.get(id);
    if (!e || e.geometry.length < 2) continue;
    out.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: e.geometry.map(([lon, lat]) => [lon, lat] as LngLat) }, properties: props(id) });
  }
  return collection(out);
}

const confOf = (ctx: MetricsContext, id: string, profile: ProfileId): Confidence => ctx.confidence.get(id)?.[profile] ?? 'unknown';

/** Every path, with how well it is known for this profile (the owner map). */
export function networkByConfidence(pack: SitePack, ctx: MetricsContext, profile: ProfileId): Collection<LineFeature<{ conf: Confidence }>> {
  return edgeLines(pack, pack.edges.map((e) => e.id), (id) => ({ conf: confOf(ctx, id, profile) }));
}

/** Every path, plain (the route page's background network). */
export function network(pack: SitePack): Collection<LineFeature<Record<string, never>>> {
  return edgeLines(pack, pack.edges.map((e) => e.id), () => ({}));
}

/** The route's paths, each with how well it is known for the route's profile. */
export function routeByConfidence(pack: SitePack, ctx: MetricsContext, nav: NavResult): Collection<LineFeature<{ conf: Confidence }>> {
  return edgeLines(pack, nav.route?.edgeIds ?? [], (id) => ({ conf: confOf(ctx, id, nav.profile) }));
}

/** The paths of one step (highlighted on the map), or none. */
export function stepLines(pack: SitePack, nav: NavResult, step: number | null): Collection<LineFeature<Record<string, never>>> {
  const s = step === null ? undefined : nav.steps[step];
  return edgeLines(pack, s?.edgeIds ?? [], () => ({}));
}

/** Turns map metres back into [lon, lat] for this pack. */
export function lngLatOf(pack: Pick<SitePack, 'meta'>): (xy: XY) => LngLat {
  const proj = mapProjection(pack.meta.projection);
  return (xy) => {
    const p = proj.toLatLon(xy);
    return [p.lon, p.lat];
  };
}

export interface MarkerPoint {
  id: string;
  lngLat: LngLat;
}

/** Where each step starts (not the arrival), numbered from 1 like the list of steps. */
export function stepPoints(pack: SitePack, nav: NavResult): (MarkerPoint & { n: number })[] {
  const nodes = new Map(pack.nodes.map((n) => [n.id, n]));
  return nav.steps.flatMap((s, i) => {
    const n = nodes.get(s.atNodeId);
    return s.kind === 'arrive' || !n ? [] : [{ id: `step-${i}`, n: i + 1, lngLat: [n.lon, n.lat] as LngLat }];
  });
}

/** The given barriers as points, with their marker shape. Barriers with no position are skipped. */
export function barrierPoints(pack: SitePack, model: MapModel, barriers: readonly Barrier[]): (MarkerPoint & { shape: MarkerShape })[] {
  const toLngLat = lngLatOf(pack);
  return barriers.flatMap((b) => {
    const xy = barrierXY(model, b);
    return xy ? [{ id: b.id, lngLat: toLngLat(xy), shape: markerShape(b.type) }] : [];
  });
}

/** The first and last junction of the route. */
export function routeEnds(pack: SitePack, nav: NavResult): { start: LngLat; end: LngLat } | null {
  const ids = nav.route?.nodeIds;
  if (!ids?.length) return null;
  const nodes = new Map(pack.nodes.map((n) => [n.id, n]));
  const a = nodes.get(ids[0]!);
  const b = nodes.get(ids.at(-1)!);
  return a && b ? { start: [a.lon, a.lat], end: [b.lon, b.lat] } : null;
}

/** A line through map-metre points (the live walk's lead-in from the position to the route). */
export function xyLine(pack: Pick<SitePack, 'meta'>, pts: readonly XY[]): Collection<LineFeature<Record<string, never>>> {
  if (pts.length < 2) return collection([]);
  const f = lngLatOf(pack);
  return collection([{ type: 'Feature', geometry: { type: 'LineString', coordinates: pts.map(f) }, properties: {} }]);
}

/** A circle of radius r metres around a map-metre point, as a polygon (the GPS accuracy ring). */
export function circleAround(pack: Pick<SitePack, 'meta'>, [x, y]: XY, r: number, sides = 48): Collection<PolygonFeature<Record<string, never>>> {
  const f = lngLatOf(pack);
  const ring = Array.from({ length: sides + 1 }, (_, i) => {
    const a = (i * 2 * Math.PI) / sides;
    return f([x + r * Math.cos(a), y + r * Math.sin(a)]);
  });
  return collection([{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: {} }]);
}

/** The box around some lines and points, or null if there is nothing. */
export function boundsOfFeatures(lines: readonly Collection<LineFeature<unknown>>[], points: readonly LngLat[] = []): LngLatBounds | null {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  const add = ([lon, lat]: LngLat) => {
    w = Math.min(w, lon);
    e = Math.max(e, lon);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  };
  for (const c of lines) for (const f of c.features) f.geometry.coordinates.forEach(add);
  points.forEach(add);
  return w === Infinity ? null : [
    [w, s],
    [e, n],
  ];
}

/** The pack's whole area (paths and nodes). */
export function packBounds(pack: SitePack): LngLatBounds {
  return boundsOfFeatures([], pack.nodes.map((n) => [n.lon, n.lat] as LngLat)) ?? [
    [0, 0],
    [0, 0],
  ];
}

// ------------------------------------------------------------------ this device's saved reports

/** A barrier report saved on this device that is not verified, as a point on the map. */
export interface ReportPoint {
  id: string;
  /** Null when the report has only a location note: listed in text, not drawn. */
  lngLat: LngLat | null;
  /** Barrier type label, e.g. "Steps with no ramp". */
  typeLabel: string;
  /** Where on the map, for the text list. */
  where: string;
  /** Used for the marker's accessible name. */
  label: string;
}

/**
 * The barrier records saved on this device that nobody has verified (reports from the route page
 * and estimates from the audit page), for drawing as "Your report (unverified)". They are shown
 * only: routing, the map's barriers and the owner figures come from the site pack and ignore them.
 */
export function reportPoints(file: Pick<AuditFile, 'observations'>): ReportPoint[] {
  return file.observations
    .filter((o) => o.verification.status !== 'verified')
    .map((o) => {
      const from = o.location.from;
      const typeLabel = barrierTypeInfo(o.type).label;
      const where = from ? `${from.lat.toFixed(5)}, ${from.lon.toFixed(5)}` : (o.location.note ?? 'no location');
      return {
        id: o.id,
        lngLat: from ? ([from.lon, from.lat] as LngLat) : null,
        typeLabel,
        where,
        label: `Your report (unverified): ${typeLabel.toLowerCase()}, record ${o.id}. Not used in routes or figures until the team imports it.`,
      };
    });
}
