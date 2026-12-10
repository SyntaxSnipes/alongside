import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EARTH_RADIUS_M } from '../../src/core/geo';
import { deriveOsmBarriers, observationToBarrier, supersedeOsm } from '../../src/core/interpret';
import { buildGraph } from '../../src/core/osm-graph';
import { loadProfiles, type Profiles } from '../../src/core/profiles';
import { BarrierObservation, GraphEdge, GraphNode, OverpassResponse, type Barrier } from '../../src/core/schema';
import { buildSnapIndex } from '../../src/core/snap';

// Fixture graph as drawn in tests/core/osm-graph.test.ts. 0.001° ≈ u = 111.195 m.
// Edge 1-2 runs along lat 0 from lon 0 to 0.001; edge 2-3 from 0.001 to 0.002.
const U = ((EARTH_RADIUS_M * Math.PI) / 180) * 0.001;
const readJson = (p: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, '../..', p), 'utf8'));
const raw = OverpassResponse.parse(readJson('tests/fixtures/overpass-tiny.json'));
const { graph } = buildGraph(raw, {
  siteId: 'fixture',
  areaName: 'Fixture',
  bbox: { south: -0.003, west: -0.001, north: 0.006, east: 0.005 },
  rawFile: 'fixture',
  importedAt: '2026-12-10T00:00:00Z',
});
const snap = buildSnapIndex(graph.edges, graph.meta.projection);
const loaded = loadProfiles(readJson('data/profiles.json'), readJson('data/unit-costs.json'));
if (!loaded.ok) throw new Error(loaded.errors.join('\n'));
const P: Profiles = loaded.profiles;

const obs = (o: Record<string, unknown>) =>
  BarrierObservation.parse({
    id: 'MA-001',
    type: 'kerb_not_dropped',
    location: { from: { lat: 0.0001, lon: 0.0005, accuracyM: 6 }, method: 'csv' },
    recorded: { date: '2026-12-11', auditor: 'MA' },
    verification: { status: 'verified', date: '2026-12-11', auditor: 'MA' },
    provenance: 'audit',
    ...o,
  });

describe('observationToBarrier', () => {
  it('a point barrier snaps to the nearest edge with its position along it', () => {
    const r = observationToBarrier(obs({ measured: { heightCm: 14 }, photoRef: 'IMG_0042.jpg' }), snap, P, 25);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const b = r.barrier;
    expect(b.id).toBe('audit:MA-001');
    expect(b.at).toEqual({ kind: 'edge_point', edgeId: 'osm:w100:n1-n2', t: expect.closeTo(0.5, 6) });
    expect(b.location.snapDistanceM).toBeCloseTo(U / 10, 3);
    expect(b.location.recorded).toEqual({ lat: 0.0001, lon: 0.0005, accuracyM: 6, method: 'csv' });
    expect(b.affects).toEqual({ wheelchair: { kind: 'block' }, blv: { kind: 'none' } });
    expect(b.fix).toMatchObject({ unitCostKey: 'dropped_kerb', quantity: 1, costAED: 6000 });
    expect(b.verification).toEqual({ status: 'verified', date: '2026-12-11', auditor: 'MA' });
    expect(b.provenance).toBe('audit');
    expect(b.photoRef).toBe('IMG_0042.jpg');
  });

  it('a stretch with two ends on different edges lists both, unresolved until routing', () => {
    const r = observationToBarrier(
      obs({ type: 'broken_paving', location: { from: { lat: 0.00005, lon: 0.0005 }, to: { lat: 0.00005, lon: 0.0015 }, method: 'csv' } }),
      snap,
      P,
      25,
    );
    expect(r.ok && r.barrier.at).toEqual({ kind: 'stretch', edgeIds: ['osm:w100:n1-n2', 'osm:w100:n2-n3'], resolved: false });
  });

  it('a stretch with both ends on one edge is already resolved', () => {
    const r = observationToBarrier(
      obs({ type: 'no_shoreline', location: { from: { lat: 0.00005, lon: 0.0002 }, to: { lat: 0.00005, lon: 0.0008 }, method: 'csv' } }),
      snap,
      P,
      25,
    );
    expect(r.ok && r.barrier.at).toEqual({ kind: 'stretch', edgeIds: ['osm:w100:n1-n2'], resolved: true });
    // Per-metre fix with no measured length: the end-to-end distance, 0.6 u ≈ 66.7 m.
    expect(r.ok && r.barrier.fix?.quantity).toBeCloseTo(0.6 * U, 1);
  });

  it('a measured gradient below the maximum ramp gradient means no effect on wheelchairs', () => {
    const r = observationToBarrier(obs({ type: 'slope_steep', measured: { gradientPct: 5 } }), snap, P, 25);
    expect(r.ok && r.barrier.affects.wheelchair).toEqual({ kind: 'none' });
  });

  it('applies a desk-time override and records that it did', () => {
    const r = observationToBarrier(obs({ type: 'other', notes: 'Locked gate', affectsOverride: { wheelchair: { kind: 'block' } } }), snap, P, 25);
    expect(r.ok && r.barrier.affects).toEqual({ wheelchair: { kind: 'block' }, blv: { kind: 'none' } });
    expect(r.ok && r.barrier.affectsOverridden).toBe(true);
  });

  it('skips an unplaced observation and one too far from every path, saying why', () => {
    expect(observationToBarrier(obs({ location: { note: 'by the gym', method: 'csv' } }), snap, P, 25)).toEqual({
      ok: false,
      observationId: 'MA-001',
      reason: 'unplaced',
      message: 'MA-001: no coordinates; place it on the map first',
    });
    // 0.0005° (≈ 56 m) north of edge 1-2, and further from everything else.
    expect(observationToBarrier(obs({ location: { from: { lat: 0.0005, lon: 0.0005 }, method: 'csv' } }), snap, P, 25)).toMatchObject({
      ok: false,
      reason: 'too_far',
    });
  });
});

describe('deriveOsmBarriers on the fixture', () => {
  const found = deriveOsmBarriers(graph, P);

  it('finds exactly the three barriers its tags imply', () => {
    // Node 6 kerb=raised; way 102 steps with ramp=no; way 110 incline=10° (17.6 %).
    // Not barriers: incline=-8 % (below 8.33 %), width 1.2 m (above 90 cm), the signalled crossing
    // at node 7 (audible signal "locate" is not "no"), smoothness=good.
    expect(found.map((b) => b.id)).toEqual([
      'osm:kerb_not_dropped:osm:n6',
      'osm:steps_no_ramp:osm:w102:n3-n5',
      'osm:slope_steep:osm:w110:n10-n15',
    ]);
  });

  it('marks them estimated from OSM tags, with the tags named', () => {
    for (const b of found) {
      expect(b.provenance).toBe('osm');
      expect(b.verification).toMatchObject({ status: 'estimated', basis: 'osm_tags' });
    }
    expect(found[2]!.verification).toEqual({ status: 'estimated', basis: 'osm_tags', note: 'incline 17.6%' });
  });

  it('places each one: kerb at its node, steps mid-edge, slope over the whole edge', () => {
    expect(found.map((b) => b.at)).toEqual([
      { kind: 'node', nodeId: 'osm:n6' },
      { kind: 'edge_point', edgeId: 'osm:w102:n3-n5', t: 0.5 },
      { kind: 'stretch', edgeIds: ['osm:w110:n10-n15'], resolved: true },
    ]);
  });

  it('applies the rules: steep enough to block; steps with a handrail but unknown tactile still penalise BLV', () => {
    expect(found[2]!.affects.wheelchair).toEqual({ kind: 'block' });
    expect(found[1]!.affects).toEqual({ wheelchair: { kind: 'block' }, blv: { kind: 'penalty', level: 'low' } });
    expect(found[1]!.measured).toEqual({ stepCount: 12 });
  });
});

describe('deriveOsmBarriers: each tag rule', () => {
  const osm = (value: unknown) => ({ value, source: 'osm' });
  const node = (attrs: Record<string, unknown>) =>
    GraphNode.parse({ id: 'osm:n1', lat: 0, lon: 0, x: 0, y: 0, kind: 'junction', attrs });
  const edge = (kind: string, attrs: Record<string, unknown>) =>
    GraphEdge.parse({ id: 'e1', from: 'osm:n1', to: 'osm:n2', lengthM: 10, geometry: [[0, 0], [0.0001, 0]], kind, attrs });
  const typesOf = (nodes: GraphNode[], edges: GraphEdge[]) => deriveOsmBarriers({ nodes, edges }, P).map((b) => b.type);

  it.each([
    [{ kerb: osm('rolled') }, ['kerb_not_dropped']],
    [{ kerb: osm('lowered'), tactilePaving: osm('no') }, ['dropped_kerb_no_tactile']],
    [{ kerb: osm('flush'), tactilePaving: osm('yes') }, []],
    [{ kerb: osm('lowered') }, []], // tactile unknown: no guessed barrier
    [{ kerb: osm('yes') }, []], // kerb of unknown type
    [{ crossing: osm({ kind: 'informal' }) }, ['uncontrolled_crossing']],
    [{ crossing: osm({ kind: 'crossing', signals: false }) }, ['uncontrolled_crossing']],
    [{ crossing: osm({ kind: 'crossing', signals: true }), audibleSignal: osm('no') }, ['signal_no_audible']],
    [{ crossing: osm({ kind: 'crossing', signals: true }), audibleSignal: osm('locate') }, []],
    [{ crossing: osm({ kind: 'crossing' }) }, []], // signals unknown: stays unknown
    [{ crossing: osm({ kind: 'no' }) }, []],
  ])('node %j → %j', (attrs, types) => {
    expect(typesOf([node(attrs)], [])).toEqual(types);
  });

  it.each([
    ['steps', {}, ['steps_no_ramp']],
    ['steps', { ramp: osm(true) }, ['steps_no_ramp']], // a ramp of unknown kind (bicycle, pram) is not enough
    ['steps', { rampWheelchair: osm(true) }, []],
    ['footway', { inclinePct: osm(8.33) }, ['slope_steep']],
    ['footway', { inclinePct: osm(-8.3) }, []],
    ['footway', { widthM: osm(0.85) }, ['narrow_or_obstruction']],
    ['footway', { widthM: osm(0.9) }, []],
    ['road', { widthM: osm(0.5) }, []], // carriageway width: not a path clear width
    ['footway', { smoothness: osm('bad') }, ['broken_paving']],
    ['footway', { smoothness: osm('intermediate') }, []],
    ['footway', { wheelchair: osm('no') }, ['other']],
    ['footway', { wheelchair: osm('limited') }, []],
    ['crossing', { crossing: osm({ kind: 'crossing', signals: false }) }, ['uncontrolled_crossing']],
  ])('%s edge %j → %j', (kind, attrs, types) => {
    expect(typesOf([], [edge(kind, attrs)])).toEqual(types);
  });

  it('steps with a handrail and usable tactile paving do not penalise BLV', () => {
    const [b] = deriveOsmBarriers({ nodes: [], edges: [edge('steps', { handrail: osm(true), tactilePaving: osm('yes') })] }, P);
    expect(b!.affects).toEqual({ wheelchair: { kind: 'block' }, blv: { kind: 'none' } });
  });

  it('wheelchair=no blocks wheelchairs through an override, with a note', () => {
    const [b] = deriveOsmBarriers({ nodes: [], edges: [edge('footway', { wheelchair: osm('no') })] }, P);
    expect(b!.affects.wheelchair).toEqual({ kind: 'block' });
    expect(b!.affectsOverridden).toBe(true);
    expect(b!.notes).toContain('wheelchair=no');
  });
});

describe('supersedeOsm: the audit replaces OSM estimates of the same thing', () => {
  const at = (id: string, type: Barrier['type'], lat: number): Barrier =>
    ({ id, type, location: { recorded: { lat, lon: 0, method: 'csv' }, snapDistanceM: 0 } }) as Barrier;
  // 1 m of latitude ≈ 1 / 111 195 °.
  const m = (metres: number) => metres / (U * 1000);

  it('drops an OSM barrier with an audit barrier of the same type within the radius', () => {
    const r = supersedeOsm([at('osm:a', 'steps_no_ramp', 0)], [at('audit:X', 'steps_no_ramp', m(8))], 10);
    expect(r.kept).toEqual([]);
    expect(r.superseded).toEqual([{ osmBarrierId: 'osm:a', auditBarrierId: 'audit:X', distanceM: expect.closeTo(8, 3) }]);
  });

  it('keeps it when the audit record is further away or of another type', () => {
    expect(supersedeOsm([at('osm:a', 'steps_no_ramp', 0)], [at('audit:X', 'steps_no_ramp', m(12))], 10).kept).toHaveLength(1);
    expect(supersedeOsm([at('osm:a', 'steps_no_ramp', 0)], [at('audit:X', 'kerb_not_dropped', 0)], 10).kept).toHaveLength(1);
  });
});
