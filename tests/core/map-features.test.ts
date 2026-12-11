import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPack } from '../../src/core/build-pack';
import { mapModel } from '../../src/core/dashboard';
import { navigate } from '../../src/core/directions';
import { mapProjection } from '../../src/core/live-nav';
import {
  barrierPoints,
  boundsOfFeatures,
  circleAround,
  lngLatOf,
  network,
  networkByConfidence,
  packBounds,
  reportPoints,
  routeByConfidence,
  routeEnds,
  stepLines,
  stepPoints,
  xyLine,
} from '../../src/core/map-features';
import { buildMetricsContext } from '../../src/core/metrics';
import { loadProfiles } from '../../src/core/profiles';
import { BarrierObservation } from '../../src/core/schema';
import { sampleAudit, sampleGraph, samplePlaces } from '../../src/core/sample-site';

// The sample site's 100 m grid (src/core/sample-site.ts): Dorm A = A0, Library = C2, steps on B2-C2.
const readJson = (p: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, '../..', p), 'utf8'));
const loaded = loadProfiles(readJson('data/profiles.json'), readJson('data/unit-costs.json'));
if (!loaded.ok) throw new Error(loaded.errors.join('\n'));
const { pack } = buildPack({
  graph: sampleGraph(),
  audit: sampleAudit(),
  places: samplePlaces(),
  profiles: loaded.profiles,
  builtAt: '2026-12-11T00:00:00Z',
  maxSnapM: 25,
  duplicateRadiusM: 10,
  bentRatio: 2,
});
const p = pack!;
const ctx = buildMetricsContext({ ...p, config: p.profiles, bbox: p.meta.bbox });
const model = mapModel(p);
const nav = navigate(ctx, { kind: 'place', placeId: 'dorm-a' }, { kind: 'place', placeId: 'library' }, { profile: 'blv', unknownMode: 'penalty', detourRatio: 1.5 });

describe('GeoJSON for the WebGL map', () => {
  it('draws every path from the pack in [lon, lat], with its confidence for the profile', () => {
    const fc = networkByConfidence(p, ctx, 'wheelchair');
    expect(fc.features).toHaveLength(p.edges.length);
    const e = p.edges[0]!;
    expect(fc.features[0]!.geometry.coordinates).toEqual(e.geometry);
    for (const [i, f] of fc.features.entries()) expect(f.properties.conf).toBe(ctx.confidence.get(p.edges[i]!.id)?.wheelchair ?? 'unknown');
    expect(network(p).features).toHaveLength(p.edges.length);
  });

  it('draws the route as its own edges, in order, with the same confidence the route summary uses', () => {
    const fc = routeByConfidence(p, ctx, nav);
    expect(fc.features).toHaveLength(nav.route!.edgeIds.length);
    const confs = new Set(fc.features.map((f) => f.properties.conf));
    // The Dorm A to Library route for blind or low-vision people is part verified, part unknown (nav.spec).
    expect(confs.has('verified')).toBe(true);
    expect(confs.has('unknown')).toBe(true);
    expect(stepLines(p, nav, 1).features).toHaveLength(nav.steps[1]!.edgeIds.length);
    expect(stepLines(p, nav, null).features).toEqual([]);
  });

  it('numbers step markers like the list, leaves out the arrival, and puts them on their junctions', () => {
    const pts = stepPoints(p, nav);
    expect(pts.map((s) => s.n)).toEqual(nav.steps.flatMap((s, i) => (s.kind === 'arrive' ? [] : [i + 1])));
    const node = p.nodes.find((n) => n.id === nav.steps[0]!.atNodeId)!;
    expect(pts[0]!.lngLat).toEqual([node.lon, node.lat]);
    const ends = routeEnds(p, nav)!;
    expect(ends.start).toEqual(pts[0]!.lngLat);
  });

  it('turns map metres back into [lon, lat] (round trip within a millimetre)', () => {
    const f = lngLatOf(p);
    const proj = mapProjection(p.meta.projection);
    for (const n of p.nodes.slice(0, 5)) {
      const [lon, lat] = f(proj.toXY(n.lat, n.lon));
      expect(Math.abs(lon - n.lon)).toBeLessThan(1e-8);
      expect(Math.abs(lat - n.lat)).toBeLessThan(1e-8);
    }
  });

  it('places barriers where the owner map put them, with their marker shape', () => {
    const pts = barrierPoints(p, model, p.barriers);
    expect(pts.length).toBeGreaterThan(0);
    expect(pts.every((b) => ['triangle', 'square', 'diamond', 'pentagon', 'circle'].includes(b.shape))).toBe(true);
  });

  it('a 50 m accuracy circle is about 100 m across, and bounds cover what is drawn', () => {
    const c = circleAround(p, [0, 0], 50).features[0]!.geometry.coordinates[0]!;
    const lons = c.map((q) => q[0]);
    const widthM = (Math.max(...lons) - Math.min(...lons)) * 111_320 * Math.cos((p.meta.projection.originLat * Math.PI) / 180);
    expect(widthM).toBeGreaterThan(99);
    expect(widthM).toBeLessThan(101);
    const b = boundsOfFeatures([routeByConfidence(p, ctx, nav)])!;
    for (const f of routeByConfidence(p, ctx, nav).features)
      for (const [lon, lat] of f.geometry.coordinates) {
        expect(lon).toBeGreaterThanOrEqual(b[0][0]);
        expect(lat).toBeLessThanOrEqual(b[1][1]);
      }
    expect(boundsOfFeatures([])).toBeNull();
    const all = packBounds(p);
    expect(all[0][0]).toBeLessThan(all[1][0]);
    expect(xyLine(p, [[0, 0]]).features).toEqual([]);
  });
});

describe('reportPoints: this device\'s unverified reports', () => {
  const obs = (id: string, verification: unknown, location: unknown, type = 'narrow_or_obstruction') =>
    BarrierObservation.parse({
      id,
      type,
      notes: 'parked van',
      location,
      recorded: { date: '2026-12-11', auditor: 'USR' },
      verification,
      provenance: 'audit',
    });
  const at = { from: { lat: 25.3101, lon: 55.4902 }, method: 'manual' };
  const file = {
    observations: [
      obs('USR-001', { status: 'estimated', basis: 'user_report' }, at),
      obs('MA-001', { status: 'verified', date: '2026-12-11', auditor: 'MA' }, at, 'kerb_not_dropped'),
      obs('MA-002', { status: 'unknown' }, { note: 'by the north gate', method: 'manual' }, 'steps_no_ramp'),
    ],
  };

  it('lists the unverified records and leaves out verified ones', () => {
    expect(reportPoints(file).map((r) => r.id)).toEqual(['USR-001', 'MA-002']);
  });
  it('places a record at [lon, lat], and keeps one with only a note off the map', () => {
    const [placed, unplaced] = reportPoints(file);
    expect(placed!.lngLat).toEqual([55.4902, 25.3101]);
    expect(placed!.where).toBe('25.31010, 55.49020');
    expect(unplaced!.lngLat).toBeNull();
    expect(unplaced!.where).toBe('by the north gate');
  });
  it('names each one in words, as unverified and unused until imported', () => {
    expect(reportPoints(file)[0]!.label).toBe(
      'Your report (unverified): narrow path or obstruction, record USR-001. Not used in routes or figures until the team imports it.',
    );
  });
  it('does not change anything it is given', () => {
    const before = JSON.stringify(file);
    reportPoints(file);
    expect(JSON.stringify(file)).toBe(before);
  });
});
