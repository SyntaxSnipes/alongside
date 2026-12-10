import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allFixImpacts,
  auditCoverage,
  routeCoverage,
  barriersFound,
  buildMetricsContext,
  evaluateTrips,
  fixCandidates,
  fixImpact,
  tripsBlocked,
  withRange,
  type MetricsInput,
} from '../../src/core/metrics';
import { loadProfiles } from '../../src/core/profiles';
import {
  Aspect,
  GraphEdge,
  GraphNode,
  Place,
  type Barrier,
  type BarrierPlacement,
  type Effect,
  type SegmentCheck,
} from '../../src/core/schema';

const readJson = (p: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, '../..', p), 'utf8'));
const loaded = loadProfiles(readJson('data/profiles.json'), readJson('data/unit-costs.json'));
if (!loaded.ok) throw new Error(loaded.errors.join('\n'));
const config = loaded.profiles.config;

// ------------------------------------------------------------------ toy site, worked by hand
//
//            B (hall, step-free entrance)
//       e1 /   \ e2                      e1 A-B 100   e2 B-C 100 (no tags: UNKNOWN)
//   F -e6- A     C -e5- G (hall, entrance marked not step-free)
//  (clinic)  \   /  \                     e3 A-D 120  e4 D-C 120   e5 C-G 50
//         e3  D  e4  e7- H                e6 A-F 80   e7 C-H 10    total 580 m
//
// Places: dorm = A (accessible); library = C (accessibility not known);
//         hall = G (not accessible) or B (accessible); clinic = F (not accessible).
// Trips: t1 dorm→library (weight 1), t2 dorm→hall (weight 2), t3 dorm→clinic (1), t4 library→hall (1).
// Sets: "from the dorm" = t1, t2, t3; "between buildings" = t4.
//
// Barriers                                    wheelchair      blind/low vision   fix
//   k1 kerb, point on e1 (verified, audit)    block           none               6,000 AED
//   p1 broken paving, stretch e3 (OSM est.)   medium ×2       medium ×2          15,000 AED
//   c1 crossing, at node C (verified, audit)  medium +75 m    high +200 m        25,000 AED
//   x1 no tactile, point on e6 (verified)     none            medium +75 m       needs a cost
//   u1 broken paving, stretch e4–e5, unresolved (estimated)   none   none        15,000 AED
//   cl closure, point on e7 (status unknown)  block           block              no fix
// Checks: e1 every aspect; e3 steps only.

const osm = (value: unknown) => ({ value, source: 'osm' });
const NODES = ['A', 'B', 'C', 'D', 'F', 'G', 'H'].map((id) => GraphNode.parse({ id, lat: 0, lon: 0, x: 0, y: 0, kind: 'junction' }));
const edge = (id: string, from: string, to: string, lengthM: number, tagged = true) =>
  GraphEdge.parse({ id, from, to, lengthM, geometry: [[0, 0], [0.001, 0]], kind: 'footway', attrs: tagged ? { surface: osm('asphalt') } : {} });
const EDGES = [
  edge('e1', 'A', 'B', 100),
  edge('e2', 'B', 'C', 100, false),
  edge('e3', 'A', 'D', 120),
  edge('e4', 'D', 'C', 120),
  edge('e5', 'C', 'G', 50),
  edge('e6', 'A', 'F', 80),
  edge('e7', 'C', 'H', 10),
];

const B: Effect = { kind: 'block' };
const N: Effect = { kind: 'none' };
const pen = (level: 'low' | 'medium' | 'high'): Effect => ({ kind: 'penalty', level });
const VERIFIED = { status: 'verified', date: '2026-12-11', auditor: 'MA' } as const;

function bar(
  id: string,
  type: Barrier['type'],
  at: BarrierPlacement,
  wheelchair: Effect,
  blv: Effect,
  cost: number | null | 'no_fix',
  verification: Barrier['verification'] = VERIFIED,
  provenance: Barrier['provenance'] = 'audit',
): Barrier {
  return {
    id, type, notes: 'test', at,
    location: { recorded: { lat: 0, lon: 0, method: 'csv' }, snapDistanceM: 0 },
    affects: { wheelchair, blv }, affectsOverridden: false,
    fix: cost === 'no_fix' ? null : {
      description: 'fix', unitCostKey: 'k', unit: 'each', quantity: 1, quantityAssumed: false,
      costAED: cost, costSource: 'placeholder: unsourced',
    },
    verification, provenance,
  };
}
const BARRIERS = [
  bar('k1', 'kerb_not_dropped', { kind: 'edge_point', edgeId: 'e1', t: 0.5 }, B, N, 6000),
  bar('p1', 'broken_paving', { kind: 'stretch', edgeIds: ['e3'], resolved: true }, pen('medium'), pen('medium'), 15000,
    { status: 'estimated', basis: 'osm_tags' }, 'osm'),
  bar('c1', 'uncontrolled_crossing', { kind: 'node', nodeId: 'C' }, pen('medium'), pen('high'), 25000),
  bar('x1', 'dropped_kerb_no_tactile', { kind: 'edge_point', edgeId: 'e6', t: 0.5 }, N, pen('medium'), null),
  bar('u1', 'broken_paving', { kind: 'stretch', edgeIds: ['e4', 'e5'], resolved: false }, N, N, 15000,
    { status: 'estimated', basis: 'memory' }),
  bar('cl', 'closure', { kind: 'edge_point', edgeId: 'e7', t: 0.5 }, B, B, 'no_fix', { status: 'unknown' }),
];
const check = (id: string, edgeId: string, aspects: Aspect[]): SegmentCheck => ({
  id, edgeId, aspects, status: 'verified', date: '2026-12-11', auditor: 'MA', provenance: 'audit',
});
const CHECKS = [check('c-e1', 'e1', [...Aspect.options]), check('c-e3', 'e3', ['steps'])];
const place = (id: string, category: string, entrances: [string, boolean | null][], provenance = 'audit') =>
  Place.parse({ id, name: id, category, entrances: entrances.map(([nodeId, accessibleEntrance]) => ({ nodeId, accessibleEntrance })), provenance });
const PLACES = [
  place('dorm', 'dorm', [['A', true]]),
  place('library', 'library', [['C', null]]),
  place('hall', 'classroom', [['G', false], ['B', true]]),
  place('clinic', 'clinic', [['F', false]]),
];
const TRIPS = [
  { id: 't1', from: 'dorm', to: 'library', weight: 1 },
  { id: 't2', from: 'dorm', to: 'hall', weight: 2 },
  { id: 't3', from: 'dorm', to: 'clinic', weight: 1 },
  { id: 't4', from: 'library', to: 'hall', weight: 1 },
];
const SETS = [
  { id: 's1', name: 'From the dorm', tripIds: ['t1', 't2', 't3'] },
  { id: 's2', name: 'Between buildings', tripIds: ['t4'] },
];
const INPUT: MetricsInput = {
  nodes: NODES, edges: EDGES, barriers: BARRIERS, checks: CHECKS, places: PLACES, trips: TRIPS, tripSets: SETS, config,
};
const ctx = buildMetricsContext(INPUT);

describe('buildMetricsContext', () => {
  it('refuses broken references, listing all of them', () => {
    expect(() =>
      buildMetricsContext({
        ...INPUT,
        places: [...PLACES, place('gym', 'other', [['Z', true]])],
        trips: [...TRIPS, { id: 't9', from: 'dorm', to: 'pool', weight: 1 }],
        tripSets: [{ id: 's9', name: 'x', tripIds: ['t1', 'nope'] }],
      }),
    ).toThrow(/entrance node "Z".*\n.*no place "pool".*\n.*no trip "nope"/);
  });

  it('flags simulated data when any record used is simulated', () => {
    expect(ctx.containsSimulatedData).toBe(false);
    const sim = buildMetricsContext({ ...INPUT, places: [...PLACES.slice(1), place('dorm', 'dorm', [['A', true]], 'simulated')] });
    expect(sim.containsSimulatedData).toBe(true);
    expect(barriersFound(sim).simulated).toBe(true);
  });
});

describe('1. barriers found', () => {
  it('counts by type, group, verification and source, and lists the non-candidates', () => {
    expect(barriersFound(ctx)).toEqual({
      simulated: false,
      total: 6,
      byType: { kerb_not_dropped: 1, broken_paving: 2, uncontrolled_crossing: 1, dropped_kerb_no_tactile: 1, closure: 1 },
      byProfile: { wheelchair: 4, blv: 4 }, // wheelchair: k1 p1 c1 cl; BLV: p1 c1 x1 cl
      affectsBoth: 3, // p1 c1 cl
      byVerification: { verified: 3, estimated: 2, unknown: 1 },
      byProvenance: { audit: 5, osm: 1 },
      needsCost: ['x1'],
      noFix: ['cl'],
      unresolvedStretch: ['u1'],
    });
  });
});

describe('trip evaluation and entrances', () => {
  const today = evaluateTrips(ctx, { mode: 'optimistic' });

  it('worked by hand (optimistic)', () => {
    const summary = [...today].map(([id, r]) => [id, r.wheelchair.outcome, r.wheelchair.costKnown, r.blv.outcome, r.blv.costKnown]);
    expect(summary).toEqual([
      // t1 wheelchair: e1 blocked → A-D-C = 120×2 + 120 + 75 = 435 > 1.5 × 200. BLV: A-B-C = 200 + 200 = 400 > 300.
      ['t1', 'too_long', 435, 'too_long', 400],
      // t2 wheelchair must use B: A-D-C-B = 240 + 120 + 75 + 100 = 535 > 1.5 × 100. BLV: A-B = 100.
      ['t2', 'too_long', 535, 'passable', 100],
      // t3 clinic has no step-free entrance. BLV: A-F = 80 + 75 = 155 > 1.5 × 80 = 120.
      ['t3', 'no_usable_entrance', null, 'too_long', 155],
      // t4 starts at C (its own cost not paid). Wheelchair C-B = 100; BLV C-G = 50.
      ['t4', 'passable', 100, 'passable', 50],
    ]);
  });

  it('flags wheelchair trips that use an entrance of unknown accessibility; never for BLV', () => {
    const flags = [...today].map(([id, r]) => [id, r.wheelchair.entranceUnknown, r.blv.entranceUnknown]);
    expect(flags).toEqual([
      ['t1', true, false],
      ['t2', false, false],
      ['t3', false, false],
      ['t4', true, false],
    ]);
  });
});

describe('2. trips blocked, with the range', () => {
  const range = withRange((mode) => tripsBlocked(ctx, evaluateTrips(ctx, { mode })));

  it('optimistic (headline): all trips', () => {
    expect(range.optimistic[0]).toEqual({
      simulated: false,
      setId: null,
      name: 'All trips',
      trips: 4,
      byProfile: {
        wheelchair: { count: 3, weighted: 4, tripIds: ['t1', 't2', 't3'] }, // 1 + 2 + 1
        blv: { count: 2, weighted: 2, tripIds: ['t1', 't3'] },
      },
      anyGroup: { count: 3, weighted: 4, tripIds: ['t1', 't2', 't3'] },
      bothGroups: { count: 2, weighted: 2, tripIds: ['t1', 't3'] },
      objective: 6, // 1 × 4 + 1 × 2
    });
  });

  it('per trip set', () => {
    expect(range.optimistic.map((s) => [s.setId, s.trips, s.byProfile.wheelchair.weighted, s.byProfile.blv.weighted])).toEqual([
      [null, 4, 4, 2],
      ['s1', 3, 4, 2],
      ['s2', 1, 0, 0],
    ]);
  });

  it('pessimistic: unknown e2 blocked cuts t4 for wheelchair users (C-B was the only way)', () => {
    const all = range.pessimistic[0]!;
    expect(all.byProfile.wheelchair).toEqual({ count: 4, weighted: 5, tripIds: ['t1', 't2', 't3', 't4'] });
    expect(all.byProfile.blv).toEqual({ count: 2, weighted: 2, tripIds: ['t1', 't3'] });
    expect(all.objective).toBe(7);
  });
});

describe('3 and 4. fixes: trips unlocked per dirham, and helping both groups', () => {
  it('candidates are barriers with a fix, a known cost and a known position', () => {
    expect(fixCandidates(ctx).map((b) => b.id)).toEqual(['k1', 'p1', 'c1']);
  });

  it('k1 (6,000 AED) unlocks t1 and t2 for wheelchair users: 3 weighted trips, 5 per 10,000 AED', () => {
    // t1: A-B-C = 200 + 75 = 275 ≤ 300. t2: A-B = 100 ≤ 150.
    const f = fixImpact(ctx, ['k1'], 'optimistic');
    expect(f).toMatchObject({ costAED: 6000, unlocked: 3, perAED: 3 / 6000, per10kAED: 5, helpsBoth: false });
    expect(f.byProfile.wheelchair).toEqual({ unlocked: ['t1', 't2'], unlockedWeighted: 3, cheaper: [], helps: true });
    expect(f.byProfile.blv.helps).toBe(false);
  });

  it('c1 (25,000 AED) unlocks t1 for BLV only (wheelchair users are still blocked by k1)', () => {
    const f = fixImpact(ctx, ['c1'], 'optimistic');
    expect(f).toMatchObject({ unlocked: 1, per10kAED: 0.4, helpsBoth: false });
    expect(f.byProfile.blv.unlocked).toEqual(['t1']);
    expect(f.byProfile.wheelchair.helps).toBe(false);
  });

  it('p1 alone helps nobody: 315 m and 440 m are still over the limits', () => {
    expect(fixImpact(ctx, ['p1'], 'optimistic')).toMatchObject({ unlocked: 0, perAED: 0, helpsBoth: false });
  });

  it('a plan of k1 + c1 (31,000 AED) unlocks 4 and helps both groups', () => {
    const f = fixImpact(ctx, ['k1', 'c1'], 'optimistic');
    expect(f).toMatchObject({ costAED: 31000, unlocked: 4, helpsBoth: true });
    expect(f.per10kAED).toBeCloseTo(40000 / 31000, 10); // 1.29
  });

  it('pessimistic: k1 unlocks only t2 (t1 still needs the unknown e2)', () => {
    expect(fixImpact(ctx, ['k1'], 'pessimistic').byProfile.wheelchair).toMatchObject({ unlocked: ['t2'], unlockedWeighted: 2 });
  });

  it('refuses barriers that are not candidates, saying why', () => {
    expect(() => fixImpact(ctx, ['x1'], 'optimistic')).toThrow('not a fix candidate (needs cost)');
    expect(() => fixImpact(ctx, ['cl'], 'optimistic')).toThrow('not a fix candidate (no fix)');
    expect(() => fixImpact(ctx, ['u1'], 'optimistic')).toThrow('not a fix candidate (unresolved stretch)');
    expect(() => fixImpact(ctx, ['zz'], 'optimistic')).toThrow('no barrier "zz"');
  });

  it('lists every candidate fixed on its own, and counts those helping both groups', () => {
    const list = allFixImpacts(ctx, 'optimistic');
    expect(list.impacts.map((i) => [i.barrierIds[0], i.unlocked])).toEqual([
      ['k1', 3],
      ['p1', 0],
      ['c1', 1],
    ]);
    expect(list.helpsBothCount).toBe(0);
  });
});

describe('"helps": a trip becomes passable, or its cost falls by at least 10 %', () => {
  // One edge P–Q of length L, one trip, one barrier affecting both groups.
  function single(lengthM: number, effect: Effect, at: BarrierPlacement = { kind: 'edge_point', edgeId: 'e', t: 0.5 }) {
    return buildMetricsContext({
      nodes: ['P', 'Q'].map((id) => GraphNode.parse({ id, lat: 0, lon: 0, x: 0, y: 0, kind: 'junction' })),
      edges: [edge('e', 'P', 'Q', lengthM)],
      barriers: [bar('b', 'broken_paving', at, effect, effect, 1000)],
      checks: [],
      places: [place('p', 'dorm', [['P', true]]), place('q', 'library', [['Q', true]])],
      trips: [{ id: 't', from: 'p', to: 'q', weight: 1 }],
      tripSets: [],
      config,
    });
  }
  // A low point penalty adds 25 m; the drop on fixing it is 25 / (L + 25).
  it.each([
    [183.33, true], // 25 / 208.33 = 12 %
    [225, true], // 25 / 250 = exactly 10 %
    [287.5, false], // 25 / 312.5 = 8 %
  ])('L = %s m: helps = %s (passable before and after)', (len, helps) => {
    const f = fixImpact(single(len, pen('low')), ['b'], 'optimistic');
    expect(f.byProfile.wheelchair).toMatchObject({ unlocked: [], cheaper: helps ? ['t'] : [], helps });
    expect(f.helpsBoth).toBe(helps);
  });

  it('a fix that unlocks the trip for both groups helps both', () => {
    // 100 m × 2 = 200 > 150 for both groups; fixed: 100.
    const f = fixImpact(single(100, pen('medium'), { kind: 'stretch', edgeIds: ['e'], resolved: true }), ['b'], 'optimistic');
    expect(f).toMatchObject({ unlocked: 2, helpsBoth: true, per10kAED: 20 });
  });
});

describe('6. audit coverage', () => {
  it('walked = edges with a checked row; verified per group from the confidence rule', () => {
    expect(auditCoverage(ctx)).toEqual({
      simulated: false,
      scope: 'all_paths',
      edges: 7,
      lengthM: 580,
      walked: { edges: 2, lengthM: 220, shareByCount: 2 / 7, shareByLength: 220 / 580 }, // e1 + e3
      checkedFromDesk: { edges: 0, lengthM: 0, shareByCount: 0, shareByLength: 0 },
      verified: {
        // Only e1 was checked for everything; e3's check covered steps only.
        wheelchair: { edges: 1, lengthM: 100, shareByLength: 100 / 580 },
        blv: { edges: 1, lengthM: 100, shareByLength: 100 / 580 },
      },
    });
  });
});

describe('6. audit coverage over the campus network', () => {
  it('with a bbox, counts only main-network edges whose midpoint is inside it; routing still uses every path', () => {
    // A(0,0) — B(0,0.001) — C(0,0.002), plus a separate fragment D — E inside the box.
    // bbox east 0.0012: A-B's midpoint (lon 0.0005) is inside, B-C's (0.0015) outside; D-E is not in the main network.
    const at = (id: string, lat: number, lon: number) => GraphNode.parse({ id, lat, lon, x: 0, y: 0, kind: 'junction' });
    const c = buildMetricsContext({
      nodes: [at('A', 0, 0), at('B', 0, 0.001), at('C', 0, 0.002), at('D', 0.001, 0), at('E', 0.001, 0.0005)],
      edges: [edge('ab', 'A', 'B', 100), edge('bc', 'B', 'C', 100), edge('de', 'D', 'E', 50)],
      barriers: [], checks: [check('k', 'ab', [...Aspect.options])], places: [], trips: [], tripSets: [], config,
      bbox: { south: -0.0005, west: -0.0005, north: 0.0015, east: 0.0012 },
    });
    expect(auditCoverage(c)).toMatchObject({ scope: 'campus_network', edges: 1, lengthM: 100, walked: { shareByLength: 1 } });
    expect(c.g.edges).toHaveLength(3);
  });
});

describe('7. coverage along key trip routes', () => {
  // P —e1 100— Q —e2 200— R —e3 100— S        X —e4 50— Y (not connected)
  // e1 checked for everything (verified, both groups); e2 checked for steps only (estimated);
  // e3 and e4 untagged and unchecked (unknown).
  // Places: p at P, r at R, s at S (entrance unknown), x at X, q at Q (not step-free).
  // Trips: t1 p→s (weight 2), t2 p→r, t3 p→x (no route), t4 p→q (no usable entrance for wheelchair users).
  const c = buildMetricsContext({
    nodes: ['P', 'Q', 'R', 'S', 'X', 'Y'].map((id) => GraphNode.parse({ id, lat: 0, lon: 0, x: 0, y: 0, kind: 'junction' })),
    edges: [edge('e1', 'P', 'Q', 100, false), edge('e2', 'Q', 'R', 200, false), edge('e3', 'R', 'S', 100, false), edge('e4', 'X', 'Y', 50, false)],
    barriers: [],
    checks: [check('k1', 'e1', [...Aspect.options]), check('k2', 'e2', ['steps'])],
    places: [place('p', 'dorm', [['P', true]]), place('q', 'library', [['Q', false]]), place('r', 'classroom', [['R', true]]),
      place('s', 'clinic', [['S', null]]), place('x', 'other', [['X', true]])],
    trips: [{ id: 't1', from: 'p', to: 's', weight: 2 }, { id: 't2', from: 'p', to: 'r', weight: 1 },
      { id: 't3', from: 'p', to: 'x', weight: 1 }, { id: 't4', from: 'p', to: 'q', weight: 1 }],
    tripSets: [{ id: 'a', name: 'A', tripIds: ['t1', 't2'] }, { id: 'b', name: 'B', tripIds: ['t3', 't4'] }],
    config,
  });
  const rc = routeCoverage(c);

  it('shares of route length, weighted by trip weight, per group', () => {
    // Wheelchair: t1 = 2 × (100 v + 200 e + 100 u), t2 = 100 v + 200 e → 300 v, 600 e, 200 u of 1,100 m.
    expect(rc.sets[0]!.byProfile.wheelchair).toEqual({
      lengthM: 1100, share: { verified: 3 / 11, estimated: 6 / 11, unknown: 2 / 11 }, routed: 2, noRoute: ['t3', 't4'],
    });
    // Blind/low vision also reach q (100 m verified) → 400 v, 600 e, 200 u of 1,200 m.
    expect(rc.sets[0]!.byProfile.blv).toEqual({
      lengthM: 1200, share: { verified: 1 / 3, estimated: 1 / 2, unknown: 1 / 6 }, routed: 3, noRoute: ['t3'],
    });
  });

  it('per trip set; a set with no routes has zero length, not a share of nothing', () => {
    expect(rc.sets.map((s) => s.setId)).toEqual([null, 'a', 'b']);
    expect(rc.sets[2]!.byProfile.wheelchair).toEqual({ lengthM: 0, share: { verified: 0, estimated: 0, unknown: 0 }, routed: 0, noRoute: ['t3', 't4'] });
  });

  it('a blocked trip counts the route crossing the fewest blocks, the one a fix would open', () => {
    // A closure on e3 blocks t1 for both groups. Its record is evidence about e3 (estimated now).
    const blocked = buildMetricsContext({
      ...{ nodes: c.g.nodes, edges: c.g.edges, checks: c.checks, places: [...c.places.values()], trips: c.trips, tripSets: c.tripSets, config },
      barriers: [bar('cl', 'closure', { kind: 'edge_point', edgeId: 'e3', t: 0.5 }, B, B, 'no_fix')],
    });
    expect(evaluateTrips(blocked, { mode: 'optimistic' }).get('t1')!.wheelchair.outcome).toBe('no_route');
    expect(routeCoverage(blocked).sets[0]!.byProfile.wheelchair).toMatchObject({ lengthM: 1100, routed: 2, share: { verified: 3 / 11, estimated: 8 / 11, unknown: 0 } });
  });

  it('the walk plan: segments on key routes not yet verified, most-used first', () => {
    // Uses: e1 = 5 routes (verified, so not listed), e2 = 4, e3 = 2.
    expect(rc.toWalk).toEqual([
      { edgeId: 'e2', lengthM: 200, routes: 4, notVerifiedFor: ['wheelchair', 'blv'] },
      { edgeId: 'e3', lengthM: 100, routes: 2, notVerifiedFor: ['wheelchair', 'blv'] },
    ]);
    expect(rc.network).toEqual({ edges: 3, lengthM: 400, notVerified: { wheelchair: { edges: 2, lengthM: 300 }, blv: { edges: 2, lengthM: 300 } } });
  });
});

describe('6. audit coverage: desk checks are counted apart from walked ones', () => {
  it('an edge checked only from the desk is "checked from the desk", not walked, and not verified', () => {
    const desk: SegmentCheck = { ...check('d-e2', 'e2', [...Aspect.options]), status: 'estimated', basis: 'desk_audit' };
    const c = buildMetricsContext({ ...INPUT, checks: [...CHECKS, desk] });
    const cov = auditCoverage(c);
    expect(cov.walked.edges).toBe(2);
    expect(cov.checkedFromDesk).toEqual({ edges: 1, lengthM: 100, shareByCount: 1 / 7, shareByLength: 100 / 580 });
    expect(cov.verified.wheelchair.edges).toBe(1);
    expect(c.confidence.get('e2')).toEqual({ wheelchair: 'estimated', blv: 'estimated' });
  });
});
