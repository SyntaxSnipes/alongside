import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPack, type BuildPackInput } from '../../src/core/build-pack';
import { EARTH_RADIUS_M } from '../../src/core/geo';
import { buildGraph } from '../../src/core/osm-graph';
import { loadProfiles } from '../../src/core/profiles';
import { AuditFile, OverpassResponse, PlacesFile } from '../../src/core/schema';

// Fixture graph as drawn in tests/core/osm-graph.test.ts. 0.001° ≈ u = 111.195 m.
// Its tags give three OSM barriers: a raised kerb at node 6, steps 3-5, a steep path 10-15.
const U = ((EARTH_RADIUS_M * Math.PI) / 180) * 0.001;
const readJson = (p: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, '../..', p), 'utf8'));
const { graph } = buildGraph(OverpassResponse.parse(readJson('tests/fixtures/overpass-tiny.json')), {
  siteId: 'fixture',
  areaName: 'Fixture',
  bbox: { south: -0.003, west: -0.001, north: 0.006, east: 0.005 },
  rawFile: 'fixture',
  importedAt: '2026-12-10T00:00:00Z',
});
const loaded = loadProfiles(readJson('data/profiles.json'), readJson('data/unit-costs.json'));
if (!loaded.ok) throw new Error(loaded.errors.join('\n'));
const profiles = loaded.profiles;

const rec = { date: '2026-12-11', auditor: 'MA' };
const ver = { status: 'verified', ...rec };
const audit = (o: Partial<Record<'observations' | 'checks', unknown[]>> = {}, siteId = 'fixture') =>
  AuditFile.parse({ kind: 'butterflynav-audit', schemaVersion: 1, siteId, sources: [], observations: [], checks: [], ...o });
const obs = (id: string, type: string, from: object, to?: object, provenance = 'audit') => ({
  id,
  type,
  location: { from, ...(to && { to }), method: 'csv' },
  recorded: rec,
  verification: ver,
  provenance,
});
// Place A sits on node 1; place B is given by coordinates 0.1 u north and 0.1 u east of node 3.
const places = (o: Record<string, unknown> = {}) =>
  PlacesFile.parse({
    kind: 'butterflynav-places',
    siteId: 'fixture',
    places: [
      { id: 'A', name: 'A', category: 'dorm', entrances: [{ nodeId: 'osm:n1', stepFreeEntrance: 'verified' }], provenance: 'audit' },
      { id: 'B', name: 'B', category: 'classroom', entrances: [{ lat: 0.0001, lon: 0.0021, name: 'Main', stepFreeEntrance: 'reported', stepFreeSource: 'the university says so' }], provenance: 'audit' },
    ],
    trips: [{ id: 'A-B', from: 'A', to: 'B', weight: 1 }],
    tripSets: [{ id: 'all', name: 'All', tripIds: ['A-B'] }],
    ...o,
  });
const input = (o: Partial<BuildPackInput> = {}): BuildPackInput => ({
  graph,
  audit: audit(),
  places: places(),
  profiles,
  builtAt: '2026-12-11T12:00:00Z',
  maxSnapM: 25,
  duplicateRadiusM: 10,
  bentRatio: 2,
  ...o,
});

describe('buildPack', () => {
  it('with no audit: the three OSM barriers, no checks, entrances snapped to nodes', () => {
    const { pack, report } = buildPack(input());
    expect(report.errors).toEqual([]);
    expect(pack?.barriers.map((b) => b.id)).toEqual([
      'osm:kerb_not_dropped:osm:n6',
      'osm:steps_no_ramp:osm:w102:n3-n5',
      'osm:slope_steep:osm:w110:n10-n15',
    ]);
    expect(pack?.checks).toEqual([]);
    // B's entrance is 0.1 u ≈ 11.1 m from the path 3-4 (and from the steps 3-5), and
    // √(0.1² + 0.1²) u ≈ 15.7 m from node 3, the nearest junction, where it is joined.
    // "reported" counts as not known in the figures (accessibleEntrance null), but is kept for display.
    expect(pack?.places[1]!.entrances).toEqual([
      { nodeId: 'osm:n3', name: 'Main', accessibleEntrance: null, stepFreeEntrance: 'reported', stepFreeSource: 'the university says so' },
    ]);
    expect(pack?.places[0]!.entrances).toEqual([{ nodeId: 'osm:n1', accessibleEntrance: true, stepFreeEntrance: 'verified' }]);
    expect(report.entranceSnaps).toEqual([
      { place: 'B', entrance: 'Main', pathM: Math.round(0.1 * U * 10) / 10, nodeM: Math.round(Math.SQRT2 * 0.1 * U * 10) / 10 },
    ]);
    expect(pack?.meta).toMatchObject({ siteId: 'fixture', auditDates: [], builtAt: '2026-12-11T12:00:00Z' });
  });

  it('an audit kerb within 10 m of the OSM kerb replaces it; the audit record is kept', () => {
    const a = audit({ observations: [obs('MA-001', 'kerb_not_dropped', { lat: 0.00198, lon: 0.002 })] });
    const { pack, report } = buildPack(input({ audit: a }));
    expect(report.superseded).toEqual([{ osmBarrierId: 'osm:kerb_not_dropped:osm:n6', auditBarrierId: 'audit:MA-001', distanceM: expect.closeTo(0.02 * U, 3) }]);
    expect(pack?.barriers.map((b) => b.id)).toEqual(['osm:steps_no_ramp:osm:w102:n3-n5', 'osm:slope_steep:osm:w110:n10-n15', 'audit:MA-001']);
    expect(report).toMatchObject({ osmBarriers: 2, auditBarriers: 1 });
    expect(pack?.meta.auditDates).toEqual(['2026-12-11']);
  });

  it('includes a route-page user report as an estimated barrier, with a warning to review it', () => {
    const report = { ...obs('USR-001', 'narrow_or_obstruction', { lat: 0, lon: 0.0005 }), recorded: { date: '2026-12-11', auditor: 'USR' }, verification: { status: 'estimated', basis: 'user_report' } };
    const r = buildPack(input({ audit: audit({ observations: [report] }) }));
    expect(r.pack?.barriers.find((b) => b.id === 'audit:USR-001')?.verification).toMatchObject({ status: 'estimated', basis: 'user_report' });
    expect(r.report.warnings).toEqual([
      '1 user report from the route page included (USR-001): each is placed only at the start of a route step and not checked by the team; review before quoting figures',
    ]);
  });

  it('resolves a stretch across edges into the path between its ends', () => {
    // From 0.5 u along 1-2 to 0.5 u along 3-4: edges 1-2, 2-3, 3-4; path 2 u for 2 u end to end.
    const a = audit({ observations: [obs('MA-002', 'broken_paving', { lat: 0.00002, lon: 0.0005 }, { lat: 0.00002, lon: 0.0025 })] });
    const { pack, report } = buildPack(input({ audit: a }));
    expect(pack?.barriers.find((b) => b.id === 'audit:MA-002')?.at).toEqual({
      kind: 'stretch',
      edgeIds: ['osm:w100:n1-n2', 'osm:w100:n2-n3', 'osm:w101:n3-n4'],
      resolved: true,
    });
    expect(report.warnings).toEqual([]);
  });

  it('warns when a stretch path is much longer than the straight line between its ends', () => {
    // From 0.2 u before node 3 on edge 2-3 to 0.2 u up the steps 3-5: path 0.4 u ≈ 44 m,
    // straight line √(0.19² + 0.21²) u ≈ 0.283 u ≈ 31 m, a ratio of 1.41. The fixture has no
    // loops, so the test uses a stricter ratio (1.2) than the real placeholder (2).
    const a = audit({ observations: [obs('MA-003', 'broken_paving', { lat: 0.00001, lon: 0.0018 }, { lat: 0.0002, lon: 0.00201 })] });
    expect(buildPack(input({ audit: a })).report.warnings).toEqual([]);
    expect(buildPack(input({ audit: a, bentRatio: 1.2 })).report.warnings).toEqual([
      'MA-003: the stretch path is 44 m for 31 m end to end; it may bend (record bends as two rows)',
    ]);
  });

  it('leaves a stretch unresolved (so not ranked) when its ends are not connected', () => {
    // Edge 1-2 is in the main network; edge 12-14 is the isolated fragment.
    const a = audit({ observations: [obs('MA-005', 'broken_paving', { lat: 0.00002, lon: 0.0005 }, { lat: -0.0015, lon: 0.00002 })] });
    const { pack, report } = buildPack(input({ audit: a }));
    expect(pack?.barriers.find((b) => b.id === 'audit:MA-005')?.at).toMatchObject({ kind: 'stretch', resolved: false });
    expect(report.warnings).toEqual(['MA-005: the two ends are not connected by mapped paths; left unresolved (not ranked)']);
  });

  it('turns a checked stretch into one SegmentCheck per edge walked', () => {
    const check = { id: 'MA-010', from: { lat: 0.00002, lon: 0.0001 }, to: { lat: 0.00002, lon: 0.0028 }, aspects: ['surface', 'width'], recorded: rec, provenance: 'audit', notes: 'clear' };
    const { pack, report } = buildPack(input({ audit: audit({ checks: [check] }) }));
    expect(pack?.checks.map((c) => [c.id, c.edgeId])).toEqual([
      ['MA-010#1', 'osm:w100:n1-n2'],
      ['MA-010#2', 'osm:w100:n2-n3'],
      ['MA-010#3', 'osm:w101:n3-n4'],
    ]);
    expect(pack?.checks[0]).toMatchObject({ aspects: ['surface', 'width'], date: '2026-12-11', auditor: 'MA', provenance: 'audit', notes: 'clear' });
    expect(report).toMatchObject({ checksResolved: 1, segmentChecks: 3 });
  });

  it('a check with one point covers only the nearest edge; one far from every path is left out', () => {
    const near = { id: 'MA-011', from: { lat: 0.00002, lon: 0.0005 }, aspects: ['surface'], recorded: rec, provenance: 'audit' };
    const far = { id: 'MA-012', from: { lat: 0.0005, lon: 0.0045 }, aspects: ['surface'], recorded: rec, provenance: 'audit' };
    const { pack, report } = buildPack(input({ audit: audit({ checks: [near, far] }) }));
    expect(pack?.checks.map((c) => c.edgeId)).toEqual(['osm:w100:n1-n2']);
    expect(report.warnings).toEqual(['MA-012: start is more than 25 m from every mapped path; check left out']);
  });

  it('skips observations with no coordinates or too far from a path, and says why', () => {
    const unplaced = { ...obs('MA-020', 'other', { lat: 0, lon: 0 }), location: { method: 'csv', note: 'by the gate' }, notes: 'loose cable' };
    const far = obs('MA-021', 'kerb_not_dropped', { lat: 0.0005, lon: 0.0045 });
    const { pack, report } = buildPack(input({ audit: audit({ observations: [unplaced, far] }) }));
    expect(report.skipped.map((s) => s.id)).toEqual(['MA-020', 'MA-021']);
    expect(pack?.barriers.some((b) => b.provenance === 'audit')).toBe(false);
  });

  it('refuses files for another site', () => {
    const { pack, report } = buildPack(input({ audit: audit({}, 'other-site') }));
    expect(pack).toBeUndefined();
    expect(report.errors).toEqual(['the audit file is for site "other-site", not "fixture"']);
  });

  it('refuses simulated records in a real (OSM) site unless allowed', () => {
    const a = audit({ observations: [obs('SIM-001', 'kerb_not_dropped', { lat: 0.00002, lon: 0.0005 }, undefined, 'simulated')] });
    expect(buildPack(input({ audit: a })).report.errors[0]).toMatch(/^simulated records in a real site: refused/);
    const allowed = buildPack(input({ audit: a, allowSimulated: true }));
    expect(allowed.report.errors).toEqual([]);
    expect(allowed.pack?.barriers.some((b) => b.provenance === 'simulated')).toBe(true);
  });

  it('refuses an entrance more than 25 m from every path', () => {
    // (-0.001, 0.0045): the nearest path point is node 18's end of path 4-18, √(1² + 0.5²) u ≈ 124 m away.
    const p = places();
    p.places[1]!.entrances = [{ lat: -0.001, lon: 0.0045, stepFreeEntrance: 'verified' }];
    const { pack, report } = buildPack(input({ places: p }));
    expect(pack).toBeUndefined();
    expect(report.errors).toEqual([`place "B": an entrance is ${Math.round(Math.hypot(1, 0.5) * U)} m from the nearest path; check its coordinates`]);
  });

  it('accepts an entrance near a path but far from any junction, and joins it at the nearest junction', () => {
    // (0.0002, 0.0034): 0.2 u ≈ 22.2 m from path 4-18 (within 25 m), but node 4 is √(0.2² + 0.4²) u ≈ 49.7 m away.
    const p = places();
    p.places[1]!.entrances = [{ lat: 0.0002, lon: 0.0034, name: 'Side', stepFreeEntrance: 'unknown' }];
    const { pack, report } = buildPack(input({ places: p }));
    expect(report.errors).toEqual([]);
    expect(pack?.places[1]!.entrances).toEqual([{ nodeId: 'osm:n4', name: 'Side', accessibleEntrance: null, stepFreeEntrance: 'unknown' }]);
    expect(report.entranceSnaps).toEqual([
      { place: 'B', entrance: 'Side', pathM: Math.round(0.2 * U * 10) / 10, nodeM: Math.round(Math.hypot(0.2, 0.4) * U * 10) / 10 },
    ]);
  });

  it('keeps where a place location came from', () => {
    const p = places();
    Object.assign(p.places[1]!, { aka: ['B1'], coordConfidence: 'approx_30m', source: 'campus map', note: 'confirm the door' });
    const { pack } = buildPack(input({ places: p }));
    expect(pack?.places[1]).toMatchObject({ aka: ['B1'], coordConfidence: 'approx_30m', source: 'campus map', note: 'confirm the door' });
    expect(pack?.places[0]).not.toHaveProperty('coordConfidence');
  });

  it('refuses a trip that names a place that does not exist', () => {
    const p = places({ trips: [{ id: 'A-X', from: 'A', to: 'X', weight: 1 }], tripSets: [] });
    const { pack, report } = buildPack(input({ places: p }));
    expect(pack).toBeUndefined();
    expect(report.errors.join('\n')).toMatch(/X/);
  });
});
