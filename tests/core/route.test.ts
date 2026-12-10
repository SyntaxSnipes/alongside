import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EdgeConfidence } from '../../src/core/confidence';
import { EARTH_RADIUS_M } from '../../src/core/geo';
import { buildGraph } from '../../src/core/osm-graph';
import { loadProfiles } from '../../src/core/profiles';
import {
  blockCostM,
  buildCostModel,
  buildRoutingGraph,
  resolveStretch,
  routeTrip,
  type CostModelOptions,
  type RoutingGraph,
} from '../../src/core/route';
import { GraphEdge, GraphNode, OverpassResponse, type Barrier, type BarrierPlacement, type Effect, type ProfileId } from '../../src/core/schema';

const readJson = (p: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, '../..', p), 'utf8'));
const loaded = loadProfiles(readJson('data/profiles.json'), readJson('data/unit-costs.json'));
if (!loaded.ok) throw new Error(loaded.errors.join('\n'));
const cfg = loaded.profiles.config;

// ------------------------------------------------------------------ toy graph
//
//        B                   three ways from A to C:
//   100 / \ 100              short:  A-B-C     100 + 100       = 200 m (the baseline)
//      A   C                 medium: A-D-C     120 + 120       = 240 m (1.2 × baseline)
//   120 \ / 120              long:   A-E-F-C   200 + 200 + 200 = 600 m (3 × baseline)
//        D
//   A -200- E -200- F -200- C      total length 1,040 m; passable limit 1.5 × 200 = 300 m.

function graphOf(edges: [string, string, string, number][], extraNodes: string[] = []) {
  const ids = [...new Set([...edges.flatMap(([, a, b]) => [a, b]), ...extraNodes])];
  const nodes = ids.map((id, i) => GraphNode.parse({ id, lat: 0, lon: i * 0.001, x: 0, y: 0, kind: 'junction' }));
  const es = edges.map(([id, from, to, lengthM]) =>
    GraphEdge.parse({ id, from, to, lengthM, geometry: [[0, 0], [0.001, 0]], kind: 'footway' }),
  );
  return { nodes, edges: es };
}
const TOY: [string, string, string, number][] = [
  ['e1', 'A', 'B', 100],
  ['e2', 'B', 'C', 100],
  ['e3', 'A', 'D', 120],
  ['e4', 'D', 'C', 120],
  ['e5', 'A', 'E', 200],
  ['e6', 'E', 'F', 200],
  ['e7', 'F', 'C', 200],
];
const G = buildRoutingGraph(graphOf(TOY));

const labels = (g: RoutingGraph, unknown: string[] = []) =>
  new Map<string, EdgeConfidence>(
    g.edges.map((e) => [e.id, unknown.includes(e.id) ? { wheelchair: 'unknown', blv: 'unknown' } : { wheelchair: 'estimated', blv: 'estimated' }]),
  );
const KNOWN = labels(G);

const B: Effect = { kind: 'block' };
const N: Effect = { kind: 'none' };
const pen = (level: 'low' | 'medium' | 'high'): Effect => ({ kind: 'penalty', level });
const onEdge = (edgeId: string): BarrierPlacement => ({ kind: 'edge_point', edgeId, t: 0.5 });
const atNode = (nodeId: string): BarrierPlacement => ({ kind: 'node', nodeId });
const over = (...edgeIds: string[]): BarrierPlacement => ({ kind: 'stretch', edgeIds, resolved: true });
function bar(id: string, at: BarrierPlacement, wheelchair: Effect, blv: Effect = N): Barrier {
  return {
    id,
    type: 'other',
    notes: 'test',
    at,
    location: { recorded: { lat: 0, lon: 0, method: 'osm' }, snapDistanceM: 0 },
    affects: { wheelchair, blv },
    affectsOverridden: false,
    fix: null,
    verification: { status: 'estimated', basis: 'osm_tags' },
    provenance: 'osm',
  };
}

function trip(
  barriers: Barrier[],
  opts: CostModelOptions = { unknownMode: 'passable' },
  conf: ReadonlyMap<string, EdgeConfidence> = KNOWN,
  g: RoutingGraph = G,
  from = ['A'],
  to = ['C'],
  profile: ProfileId = 'wheelchair',
) {
  return routeTrip(g, buildCostModel(g, barriers, conf, profile, cfg, opts), conf, from, to, 1.5);
}

describe('routeTrip on the toy graph (worked by hand)', () => {
  it('no barriers: the short way, cost = length = baseline', () => {
    const r = trip([]);
    expect(r).toMatchObject({ outcome: 'passable', passable: true, baselineLengthM: 200, limitM: 300 });
    expect(r.route).toMatchObject({ nodeIds: ['A', 'B', 'C'], edgeIds: ['e1', 'e2'], lengthM: 200, cost: 200, costKnown: 200 });
  });

  it('a block removes the edge: 240 m via D, still passable (≤ 300)', () => {
    const r = trip([bar('x', onEdge('e2'), B)]);
    expect(r.route?.edgeIds).toEqual(['e3', 'e4']);
    expect(r.passable).toBe(true);
  });

  it('blocks on both short ways leave only 600 m: too long (> 300)', () => {
    const r = trip([bar('x', onEdge('e2'), B), bar('y', over('e4'), B)]);
    expect(r.route?.edgeIds).toEqual(['e5', 'e6', 'e7']);
    expect(r).toMatchObject({ outcome: 'too_long', passable: false });
  });

  it('a point penalty adds metres once: low 25 → 225 stays; medium 75 → 275 > 240, goes via D', () => {
    expect(trip([bar('x', onEdge('e1'), pen('low'))]).route).toMatchObject({ edgeIds: ['e1', 'e2'], cost: 225 });
    expect(trip([bar('x', onEdge('e1'), pen('medium'))]).route).toMatchObject({ edgeIds: ['e3', 'e4'], cost: 240 });
  });

  it('a node barrier is paid on arriving there: low at B → 225 stays; medium → via D', () => {
    expect(trip([bar('x', atNode('B'), pen('low'))]).route).toMatchObject({ edgeIds: ['e1', 'e2'], cost: 225 });
    expect(trip([bar('x', atNode('B'), pen('medium'))]).route?.edgeIds).toEqual(['e3', 'e4']);
    expect(trip([bar('x', atNode('B'), B)]).route?.edgeIds).toEqual(['e3', 'e4']);
  });

  it("the start node's own cost is not paid", () => {
    expect(trip([bar('x', atNode('A'), pen('high'))]).route).toMatchObject({ edgeIds: ['e1', 'e2'], cost: 200 });
  });

  it('a stretch multiplies length: low ×1.25 on e1 → 225 stays; medium ×2 → 300 > 240, via D', () => {
    expect(trip([bar('x', over('e1'), pen('low'))]).route).toMatchObject({ edgeIds: ['e1', 'e2'], cost: 225 });
    expect(trip([bar('x', over('e1'), pen('medium'))]).route?.edgeIds).toEqual(['e3', 'e4']);
  });

  it('a stretch over two edges multiplies both, and is listed once', () => {
    // (100 + 100) × 1.25 = 250 would lose to 240 via D, so D is blocked here.
    const r = trip([bar('x', over('e1', 'e2'), pen('low')), bar('d', atNode('D'), B)]);
    expect(r.route).toMatchObject({ edgeIds: ['e1', 'e2'], cost: 250 });
    expect(r.route?.barriersPassed).toEqual([{ barrierId: 'x', effect: pen('low') }]);
  });

  it('a fixed barrier is ignored', () => {
    expect(trip([bar('x', onEdge('e2'), B)], { unknownMode: 'passable', fixed: new Set(['x']) }).route?.edgeIds).toEqual(['e1', 'e2']);
  });

  it('each profile uses its own effect', () => {
    const b = [bar('x', onEdge('e2'), B, N)];
    expect(trip(b, undefined, KNOWN, G, ['A'], ['C'], 'wheelchair').route?.edgeIds).toEqual(['e3', 'e4']);
    expect(trip(b, undefined, KNOWN, G, ['A'], ['C'], 'blv').route?.edgeIds).toEqual(['e1', 'e2']);
  });

  it('lists the penalties passed and the route shares by label', () => {
    const conf = labels(G, ['e1']);
    // Short: 200 + 25 (x on e2) + 25 (y at C) = 250; via D: 240 + 25 (y at C) = 265 → short.
    const r = trip([bar('x', onEdge('e2'), pen('low')), bar('y', atNode('C'), pen('low'))], undefined, conf);
    expect(r.route?.barriersPassed).toEqual([
      { barrierId: 'x', effect: pen('low') },
      { barrierId: 'y', effect: pen('low') },
    ]);
    expect(r.route?.shares).toEqual({ verified: 0, estimated: 0.5, unknown: 0.5 });
    expect(r.route?.segments[0]).toEqual({ edgeId: 'e1', lengthM: 100, confidence: { wheelchair: 'unknown', blv: 'unknown' } });
  });

  it('routes from any start node to the nearest of several end nodes', () => {
    // E→F is 200 m; A→B is 100 m: the nearest pair wins.
    const r = trip([], undefined, KNOWN, G, ['E', 'A'], ['F', 'B']);
    expect(r.route?.edgeIds).toEqual(['e1']);
    expect(r.baselineLengthM).toBe(100);
  });

  it('says "disconnected" when no path exists even ignoring barriers', () => {
    const g = buildRoutingGraph(graphOf([['e1', 'A', 'B', 10]], ['Z']));
    expect(trip([], undefined, labels(g), g, ['A'], ['Z'])).toMatchObject({ outcome: 'disconnected', baselineLengthM: null });
  });

  it('refuses a node id that is not in the graph', () => {
    expect(() => trip([], undefined, KNOWN, G, ['nope'])).toThrow('start node "nope" is not in the graph');
  });
});

describe('the passable boundary: cost ≤ 1.5 × baseline', () => {
  const single = (len: number) => buildRoutingGraph(graphOf([['e', 'A', 'B', len]]));
  it('50 m + low point (25 m) = 75 = exactly 1.5 × 50: passable', () => {
    const g = single(50);
    expect(trip([bar('x', onEdge('e'), pen('low'))], undefined, labels(g), g, ['A'], ['B'])).toMatchObject({ passable: true });
  });
  it('49.99 m + 25 m = 74.99 > 74.985: not passable', () => {
    const g = single(49.99);
    expect(trip([bar('x', onEdge('e'), pen('low'))], undefined, labels(g), g, ['A'], ['B'])).toMatchObject({
      outcome: 'too_long',
      passable: false,
    });
  });
});

describe('unknown segments: three modes', () => {
  // e1 and e2 unknown; every other edge estimated.
  const conf = labels(G, ['e1', 'e2']);

  it('passable: unknown edges cost their length → short way', () => {
    expect(trip([], { unknownMode: 'passable' }, conf).route?.edgeIds).toEqual(['e1', 'e2']);
  });

  it('penalty: ×1.25 makes the short way 250 > 240 → via D', () => {
    const r = trip([], { unknownMode: 'penalty' }, conf);
    expect(r.route).toMatchObject({ edgeIds: ['e3', 'e4'], cost: 240 });
  });

  it('blocked: unknown edges removed → via D; with e3 unknown too, only the 600 m way is left', () => {
    expect(trip([], { unknownMode: 'blocked' }, conf).route?.edgeIds).toEqual(['e3', 'e4']);
    expect(trip([], { unknownMode: 'blocked' }, labels(G, ['e1', 'e2', 'e3'])).outcome).toBe('too_long');
  });

  it('the passable test leaves out the unknown penalty (decision 1)', () => {
    // Every edge unknown; D blocked; a medium point penalty (75 m) on e1. The limit is 1.5 × 200 = 300.
    // Short way: with the penalty (100 + 100) × 1.25 + 75 = 325; without it 200 + 75 = 275.
    const r = trip(
      [bar('x', onEdge('e1'), pen('medium')), bar('d', atNode('D'), B)],
      { unknownMode: 'penalty' },
      labels(G, TOY.map(([id]) => id)),
    );
    expect(r.route).toMatchObject({ edgeIds: ['e1', 'e2'], cost: 325, costKnown: 275 });
    expect(r.passable).toBe(true); // 275 ≤ 300; counting the penalty (325) would wrongly say blocked
  });
});

describe('explaining a blocked trip (decision 3: block cost = total length + 1 m)', () => {
  it('the block cost is the total edge length plus 1 m', () => {
    expect(blockCostM(G)).toBe(1041);
  });

  it('picks the route with fewer blocks even when it is much longer', () => {
    // Short (200 m) and medium (240 m) ways have two blocks each; the long way (600 m) has one.
    const r = trip([
      bar('b1', onEdge('e1'), B),
      bar('b2', onEdge('e2'), B),
      bar('b3', onEdge('e3'), B),
      bar('b4', atNode('C'), N), // no effect: not a block
      bar('b5', over('e4'), B),
      bar('b6', onEdge('e6'), B),
    ]);
    expect(r).toMatchObject({ outcome: 'no_route', passable: false, baselineLengthM: 200 });
    expect(r.explanation?.route.edgeIds).toEqual(['e5', 'e6', 'e7']);
    expect(r.explanation?.barrierIds).toEqual(['b6']);
  });

  it('still holds on a graph longer than 10 km, where a fixed 10 km block cost would fail', () => {
    // The same shape ×100: short 20 km (2 blocks), long 60 km (1 block), total 104 km.
    const big = buildRoutingGraph(graphOf(TOY.map(([id, a, b, len]) => [id, a, b, len * 100])));
    const r = trip(
      [bar('b1', onEdge('e1'), B), bar('b2', onEdge('e2'), B), bar('b3', onEdge('e3'), B), bar('b5', onEdge('e4'), B), bar('b6', onEdge('e6'), B)],
      undefined,
      labels(big),
      big,
    );
    expect(r.explanation?.route.edgeIds).toEqual(['e5', 'e6', 'e7']);
    // With a fixed 10 km per block: short = 20 + 2 × 10 = 40 km beats long = 60 + 10 = 70 km (two blocks shown).
    // With total + 1 m: short = 20 + 2 × 104.001 = 228.002 km; long = 60 + 104.001 = 164.001 km (one block).
    expect(blockCostM(big)).toBe(104_001);
  });

  it('among routes with equally few blocks, picks the shortest; node blocks count too', () => {
    const r = trip([bar('n', atNode('B'), B), bar('d', atNode('D'), B), bar('f', atNode('F'), B)]);
    expect(r.explanation?.route.edgeIds).toEqual(['e1', 'e2']);
    expect(r.explanation?.barrierIds).toEqual(['n']);
  });

  it('in "blocked" mode, names the unknown edges that cut the trip', () => {
    const r = trip([], { unknownMode: 'blocked' }, labels(G, ['e2', 'e4', 'e6']));
    expect(r.outcome).toBe('no_route');
    expect(r.explanation).toMatchObject({ barrierIds: [], unknownEdgeIds: ['e2'] });
  });
});

// ------------------------------------------------------------------ heap vs a plain, slow Dijkstra

/** mulberry32: a small seeded generator, so the random graphs are the same on every run. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** O(V²) Dijkstra with the same cost rule (edge cost + arrival node cost), by linear scan. */
function slowCost(g: RoutingGraph, edgeW: Float64Array, nodeW: Float64Array, s: number, t: number): number {
  const n = g.nodes.length;
  const dist = new Array<number>(n).fill(Infinity);
  const done = new Array<boolean>(n).fill(false);
  dist[s] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i]! < Infinity && (u === -1 || dist[i]! < dist[u]!)) u = i;
    if (u === -1) return Infinity;
    if (u === t) return dist[u]!;
    done[u] = true;
    g.edges.forEach((e, i) => {
      const a = g.nodeIndex.get(e.from)!;
      const b = g.nodeIndex.get(e.to)!;
      if (a !== u && b !== u) return;
      const v = a === u ? b : a;
      dist[v] = Math.min(dist[v]!, dist[u]! + edgeW[i]! + nodeW[v]!);
    });
  }
}

describe('heap Dijkstra matches a plain linear-scan Dijkstra', () => {
  it('on 200 seeded random graphs with random barriers', () => {
    const levels = ['low', 'medium', 'high'] as const;
    let compared = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const n = 6 + Math.floor(r() * 20);
      const edges: [string, string, string, number][] = [];
      for (let i = 0; i < n * 2; i++) {
        const a = Math.floor(r() * n);
        const b = Math.floor(r() * n);
        if (a !== b) edges.push([`e${i}`, `n${a}`, `n${b}`, 1 + Math.floor(r() * 100)]);
      }
      if (edges.length === 0) continue;
      const g = buildRoutingGraph(graphOf(edges));
      const barriers: Barrier[] = [];
      g.edges.forEach((e, i) => {
        const x = r();
        const eff: Effect = x < 0.1 ? B : x < 0.4 ? pen(levels[Math.floor(r() * 3)]!) : N;
        if (eff.kind !== 'none') barriers.push(bar(`b${i}`, r() < 0.5 ? onEdge(e.id) : over(e.id), eff));
      });
      g.nodes.forEach((nd, i) => {
        if (r() < 0.15) barriers.push(bar(`n${i}`, atNode(nd.id), r() < 0.2 ? B : pen(levels[Math.floor(r() * 3)]!)));
      });
      const conf = labels(g);
      const model = buildCostModel(g, barriers, conf, 'wheelchair', cfg, { unknownMode: 'passable' });
      const s = 0;
      const t = g.nodes.length - 1;
      const expected = slowCost(g, model.edgeCost, model.nodeCost, s, t);
      const got = routeTrip(g, model, conf, [g.nodes[s]!.id], [g.nodes[t]!.id], 1.5);
      if (expected === Infinity) expect(got.route).toBeUndefined();
      else expect(got.route?.cost).toBeCloseTo(expected, 6);
      compared++;
    }
    expect(compared).toBeGreaterThan(190);
  });
});

// ------------------------------------------------------------------ stretches on the OSM fixture

describe('resolveStretch on the fixture graph', () => {
  // Edges 1-2, 2-3, 3-4 run east along lat 0, each 0.001° (u = 111.195 m) long; steps 3-5 run north from node 3.
  const U = ((EARTH_RADIUS_M * Math.PI) / 180) * 0.001;
  const raw = OverpassResponse.parse(readJson('tests/fixtures/overpass-tiny.json'));
  const { graph } = buildGraph(raw, {
    siteId: 'fixture',
    areaName: 'Fixture',
    bbox: { south: -0.003, west: -0.001, north: 0.006, east: 0.005 },
    rawFile: 'fixture',
    importedAt: '2026-12-10T00:00:00Z',
  });
  const g = buildRoutingGraph(graph);
  const end = (edgeId: string, t: number, lat: number, lon: number) => ({ snap: { edgeId, t, distanceM: 0 }, point: { lat, lon } });

  it('both ends on one edge: that edge, partial length', () => {
    const r = resolveStretch(g, end('osm:w100:n1-n2', 0.2, 0, 0.0002), end('osm:w100:n1-n2', 0.8, 0, 0.0008), 2);
    expect(r?.edgeIds).toEqual(['osm:w100:n1-n2']);
    expect(r?.pathLengthM).toBeCloseTo(0.6 * U, 1);
    expect(r?.bent).toBe(false);
  });

  it('a straight stretch over three edges: half + whole + half = 2u, not bent', () => {
    const r = resolveStretch(g, end('osm:w100:n1-n2', 0.5, 0, 0.0005), end('osm:w101:n3-n4', 0.5, 0, 0.0025), 2);
    expect(r?.edgeIds).toEqual(['osm:w100:n1-n2', 'osm:w100:n2-n3', 'osm:w101:n3-n4']);
    expect(r?.pathLengthM).toBeCloseTo(2 * U, 1);
    expect(r?.straightLineM).toBeCloseTo(2 * U, 1);
    expect(r?.bent).toBe(false);
  });

  it('a stretch that turns a corner is flagged as bent when the path is over the ratio × straight line', () => {
    // From the middle of 1-2 to 90 % up the steps: path 0.5u + u + 0.9u = 2.4u, straight line √(1.5² + 0.9²)u ≈ 1.75u.
    const a = end('osm:w100:n1-n2', 0.5, 0, 0.0005);
    const b = end('osm:w102:n3-n5', 0.9, 0.0009, 0.002);
    expect(resolveStretch(g, a, b, 2)?.bent).toBe(false); // 2.4 < 3.5
    expect(resolveStretch(g, a, b, 1.2)).toMatchObject({ bent: true, edgeIds: ['osm:w100:n1-n2', 'osm:w100:n2-n3', 'osm:w102:n3-n5'] });
  });

  it('two ends in different connected groups: undefined', () => {
    expect(resolveStretch(g, end('osm:w100:n1-n2', 0.5, 0, 0.0005), end('osm:w109:n12-n14', 0.5, 0.004, 0.004), 2)).toBeUndefined();
  });
});
