import type { ProfilesConfig } from '../../../src/core/schema';
import { buildMetricsContext, type MetricsContext } from '../../../src/core/metrics';
import { GraphEdge, GraphNode, Place, type Barrier, type BarrierPlacement, type Effect } from '../../../src/core/schema';

// Seeded random sites for the ranking tests and scripts/bench-rank.ts (greedy vs brute-force gap).

export const BLOCK: Effect = { kind: 'block' };
export const NONE: Effect = { kind: 'none' };
export const pen = (level: 'low' | 'medium' | 'high'): Effect => ({ kind: 'penalty', level });

export function bar(id: string, at: BarrierPlacement, wheelchair: Effect, blv: Effect, costAED: number | null): Barrier {
  return {
    id, type: 'other', notes: 'test', at,
    location: { recorded: { lat: 0, lon: 0, method: 'csv' }, snapDistanceM: 0 },
    affects: { wheelchair, blv }, affectsOverridden: false,
    fix: { description: 'fix', unitCostKey: 'k', unit: 'each', quantity: 1, quantityAssumed: false, costAED, costSource: 'placeholder: unsourced' },
    verification: { status: 'verified', date: '2026-12-11', auditor: 'MA' }, provenance: 'audit',
  };
}
const surface = { surface: { value: 'asphalt', source: 'osm' } };
export const node = (id: string) => GraphNode.parse({ id, lat: 0, lon: 0, x: 0, y: 0, kind: 'junction' });
export const edgeOf = (id: string, from: string, to: string, lengthM: number, tagged = true) =>
  GraphEdge.parse({ id, from, to, lengthM, geometry: [[0, 0], [0.001, 0]], kind: 'footway', attrs: tagged ? surface : {} });
export const placeOf = (id: string, entrances: [string, boolean | null][]) =>
  Place.parse({ id, name: id, category: 'other', entrances: entrances.map(([nodeId, accessibleEntrance]) => ({ nodeId, accessibleEntrance })), provenance: 'audit' });

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A small random site: a random graph (some edges untagged, so unknown), places, trips and barriers. */
export function randomSite(seed: number, nBarriers: number, config: ProfilesConfig): MetricsContext {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const n = 8 + Math.floor(r() * 10);
  const nodes = Array.from({ length: n }, (_, i) => node(`n${i}`));
  const edges: GraphEdge[] = [];
  for (let i = 1; i < n; i++) edges.push(edgeOf(`s${i}`, `n${Math.floor(r() * i)}`, `n${i}`, 10 + Math.floor(r() * 90), r() > 0.2));
  for (let i = 0; i < n; i++) {
    const a = Math.floor(r() * n);
    const b = Math.floor(r() * n);
    if (a !== b) edges.push(edgeOf(`x${i}`, `n${a}`, `n${b}`, 10 + Math.floor(r() * 90), r() > 0.2));
  }
  const access = [true, true, null, false] as const;
  const places = Array.from({ length: 5 }, (_, i) =>
    placeOf(`p${i}`, Array.from({ length: 1 + Math.floor(r() * 2) }, () => [`n${Math.floor(r() * n)}`, pick(access)] as [string, boolean | null])),
  );
  const trips = Array.from({ length: 8 }, (_, i) => {
    const a = Math.floor(r() * 5);
    return { id: `t${i}`, from: `p${a}`, to: `p${(a + 1 + Math.floor(r() * 4)) % 5}`, weight: 1 + Math.floor(r() * 3) };
  });
  const effects: Effect[] = [BLOCK, BLOCK, pen('low'), pen('medium'), pen('high'), NONE];
  const barriers = Array.from({ length: nBarriers }, (_, i) => {
    const e = pick(edges);
    const x = r();
    const at: BarrierPlacement =
      x < 0.4 ? { kind: 'edge_point', edgeId: e.id, t: 0.5 } : x < 0.7 ? { kind: 'node', nodeId: pick(nodes).id } : { kind: 'stretch', edgeIds: [e.id], resolved: true };
    return bar(`b${i}`, at, pick(effects), pick(effects), 1000 * (1 + Math.floor(r() * 20)));
  });
  return buildMetricsContext({ nodes, edges, barriers, checks: [], places, trips, tripSets: [], config });
}
