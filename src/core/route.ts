import type { Confidence, EdgeConfidence } from './confidence';
import { haversineM, type LatLonPoint } from './geo';
import { combineCost, costTerm, type CostTerm } from './profiles';
import type { Barrier, Effect, GraphEdge, GraphNode, ProfileId, ProfilesConfig } from './schema';
import type { Snap } from './snap';

// Offline, profile-specific routing: Dijkstra with a binary heap over a compact copy of the
// graph. Walking is undirected. A route pays each edge's cost and, on arriving at a node, that
// node's cost (OSM kerbs and crossings); the start node's own cost is not paid.

// ------------------------------------------------------------------ compact graph

export interface RoutingGraph {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  nodeIndex: ReadonlyMap<string, number>;
  edgeIndex: ReadonlyMap<string, number>;
  edgeFrom: Int32Array;
  edgeTo: Int32Array;
  edgeLength: Float64Array;
  /** Adjacency in compressed rows: node i's neighbours are adjNode[adjStart[i] .. adjStart[i+1]). */
  adjStart: Int32Array;
  adjEdge: Int32Array;
  adjNode: Int32Array;
  /** Sum of every edge length; used for the block cost when explaining a blocked trip. */
  totalLengthM: number;
}

export function buildRoutingGraph(graph: { nodes: readonly GraphNode[]; edges: readonly GraphEdge[] }): RoutingGraph {
  const { nodes, edges } = graph;
  const nodeIndex = new Map(nodes.map((n, i) => [n.id, i]));
  const edgeIndex = new Map(edges.map((e, i) => [e.id, i]));
  const edgeFrom = new Int32Array(edges.length);
  const edgeTo = new Int32Array(edges.length);
  const edgeLength = new Float64Array(edges.length);
  const degree = new Int32Array(nodes.length + 1);
  let totalLengthM = 0;
  edges.forEach((e, i) => {
    const a = nodeIndex.get(e.from);
    const b = nodeIndex.get(e.to);
    if (a === undefined || b === undefined) throw new Error(`edge ${e.id} has an end node that is not in the graph`);
    edgeFrom[i] = a;
    edgeTo[i] = b;
    edgeLength[i] = e.lengthM;
    totalLengthM += e.lengthM;
    degree[a]! += 1;
    degree[b]! += 1;
  });
  const adjStart = new Int32Array(nodes.length + 1);
  for (let i = 0; i < nodes.length; i++) adjStart[i + 1] = adjStart[i]! + degree[i]!;
  const fill = adjStart.slice(0, nodes.length);
  const adjEdge = new Int32Array(edges.length * 2);
  const adjNode = new Int32Array(edges.length * 2);
  for (let i = 0; i < edges.length; i++) {
    const a = edgeFrom[i]!;
    const b = edgeTo[i]!;
    adjEdge[fill[a]!] = i;
    adjNode[fill[a]!++] = b;
    adjEdge[fill[b]!] = i;
    adjNode[fill[b]!++] = a;
  }
  return { nodes, edges, nodeIndex, edgeIndex, edgeFrom, edgeTo, edgeLength, adjStart, adjEdge, adjNode, totalLengthM };
}

// ------------------------------------------------------------------ heap and search

/** Binary min-heap of (distance, node). Stale entries are skipped when popped (lazy deletion). */
class MinHeap {
  private readonly key: number[] = [];
  private readonly val: number[] = [];
  /** Key of the entry most recently popped. */
  lastKey = 0;

  get size(): number {
    return this.key.length;
  }

  push(k: number, v: number): void {
    const key = this.key;
    const val = this.val;
    let i = key.length;
    key.push(k);
    val.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (key[p]! <= k) break;
      key[i] = key[p]!;
      val[i] = val[p]!;
      i = p;
    }
    key[i] = k;
    val[i] = v;
  }

  pop(): number {
    const key = this.key;
    const val = this.val;
    const topV = val[0]!;
    this.lastKey = key[0]!;
    const k = key.pop()!;
    const v = val.pop()!;
    const n = key.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && key[r]! < key[l]! ? r : l;
        if (key[c]! >= k) break;
        key[i] = key[c]!;
        val[i] = val[c]!;
        i = c;
      }
      key[i] = k;
      val[i] = v;
    }
    return topV;
  }
}

interface Source {
  node: number;
  startCost: number;
}

interface SearchResult {
  dist: Float64Array;
  prevEdge: Int32Array;
  /** The first target reached, or -1 (also -1 when no targets were given). */
  target: number;
}

/**
 * Dijkstra from several sources. Infinity weights are skipped. With targets, stops at the
 * first target popped, which is the cheapest one to reach.
 */
function search(
  g: RoutingGraph,
  sources: readonly Source[],
  isTarget: Uint8Array | null,
  edgeW: Float64Array,
  nodeW: Float64Array | null,
): SearchResult {
  const n = g.nodes.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prevEdge = new Int32Array(n).fill(-1);
  const heap = new MinHeap();
  for (const s of sources) {
    if (s.startCost < dist[s.node]!) {
      dist[s.node] = s.startCost;
      heap.push(s.startCost, s.node);
    }
  }
  while (heap.size > 0) {
    const u = heap.pop();
    const d = heap.lastKey;
    if (d > dist[u]!) continue; // stale entry
    if (isTarget && isTarget[u] === 1) return { dist, prevEdge, target: u };
    for (let k = g.adjStart[u]!; k < g.adjStart[u + 1]!; k++) {
      const e = g.adjEdge[k]!;
      const v = g.adjNode[k]!;
      const nd = d + edgeW[e]! + (nodeW ? nodeW[v]! : 0);
      if (nd < dist[v]!) {
        dist[v] = nd;
        prevEdge[v] = e;
        heap.push(nd, v);
      }
    }
  }
  return { dist, prevEdge, target: -1 };
}

/** Walks prevEdge back from `end`; returns nodes and edges in travel order. */
function tracePath(g: RoutingGraph, prevEdge: Int32Array, end: number): { nodes: number[]; edges: number[] } {
  const nodes = [end];
  const edges: number[] = [];
  let at = end;
  while (prevEdge[at] !== -1) {
    const e = prevEdge[at]!;
    edges.push(e);
    at = g.edgeFrom[e] === at ? g.edgeTo[e]! : g.edgeFrom[e]!;
    nodes.push(at);
  }
  return { nodes: nodes.reverse(), edges: edges.reverse() };
}

function indicesOf(g: RoutingGraph, ids: readonly string[], what: string): number[] {
  if (ids.length === 0) throw new Error(`no ${what} nodes given`);
  return ids.map((id) => {
    const i = g.nodeIndex.get(id);
    if (i === undefined) throw new Error(`${what} node "${id}" is not in the graph`);
    return i;
  });
}

// ------------------------------------------------------------------ cost model

/**
 * passable: unknown edges cost their length (headline metrics; "treat unknown as passable").
 * penalty: unknown edges are multiplied by the configured unknown penalty ("avoid unknown").
 * blocked: unknown edges are removed (pessimistic end of the uncertainty range).
 */
export type UnknownMode = 'passable' | 'penalty' | 'blocked';

export interface BarrierTerm {
  barrierId: string;
  effect: Effect;
  term: CostTerm;
}

export interface CostModel {
  profile: ProfileId;
  unknownMode: UnknownMode;
  /** Barriers treated as fixed: their terms are left out. */
  fixed: ReadonlySet<string>;
  /** 1 = an edge this user marked blocked on the route page (never set for the figures). */
  personalBlocked: Uint8Array;
  edgeTerms: readonly (readonly BarrierTerm[])[];
  nodeTerms: readonly (readonly BarrierTerm[])[];
  /** Where each barrier with an effect for this profile applies (fixed ones included). */
  elements: ReadonlyMap<string, { edges: readonly number[]; nodes: readonly number[] }>;
  edgeUnknown: Uint8Array;
  /** What the search minimises: barrier costs plus the unknown-mode handling. */
  edgeCost: Float64Array;
  /** Barrier costs only; the passable test uses this. */
  edgeCostKnown: Float64Array;
  nodeCost: Float64Array;
  /** The configured unknown-segment multiplier ("penalty" mode). */
  unknownFactor: number;
  /** Barriers whose edge or node is not in this graph (build-pack reports them). */
  missing: string[];
}

export interface CostModelOptions {
  unknownMode: UnknownMode;
  /** Barriers treated as fixed (the ranking's "what if"). */
  fixed?: ReadonlySet<string>;
  /** Edge ids one user marked blocked on the route page on their device. Routing only; never in the figures. */
  personalBlocked?: ReadonlySet<string>;
}

/** Recomputes edge i's two costs from its (unfixed) terms. */
function setEdgeCost(g: RoutingGraph, m: CostModel, i: number): void {
  const terms = m.edgeTerms[i]!.map((x) => x.term);
  const len = g.edgeLength[i]!;
  if (m.personalBlocked[i] === 1) {
    m.edgeCostKnown[i] = Infinity;
    m.edgeCost[i] = Infinity;
    return;
  }
  const known = combineCost(len, terms);
  m.edgeCostKnown[i] = known;
  if (m.edgeUnknown[i] === 0 || m.unknownMode === 'passable') m.edgeCost[i] = known;
  else if (m.unknownMode === 'blocked') m.edgeCost[i] = Infinity;
  else m.edgeCost[i] = combineCost(len, [...terms, { kind: 'multiply', factor: m.unknownFactor }]);
}

function setNodeCost(m: CostModel, i: number): void {
  m.nodeCost[i] = combineCost(0, m.nodeTerms[i]!.map((x) => x.term));
}

export function buildCostModel(
  g: RoutingGraph,
  barriers: readonly Barrier[],
  confidence: ReadonlyMap<string, EdgeConfidence>,
  profile: ProfileId,
  config: ProfilesConfig,
  opts: CostModelOptions,
): CostModel {
  const fixed = opts.fixed ?? new Set<string>();
  const edgeTerms: BarrierTerm[][] = g.edges.map(() => []);
  const nodeTerms: BarrierTerm[][] = g.nodes.map(() => []);
  const elements = new Map<string, { edges: number[]; nodes: number[] }>();
  const missing: string[] = [];

  for (const b of barriers) {
    const effect = b.affects[profile];
    if (effect.kind === 'none') continue;
    const where = b.at.kind === 'stretch' ? 'stretch' : 'point';
    const t: BarrierTerm = { barrierId: b.id, effect, term: costTerm(effect, where, config) };
    const el = { edges: [] as number[], nodes: [] as number[] };
    const at = b.at;
    if (at.kind === 'node') {
      const i = g.nodeIndex.get(at.nodeId);
      if (i === undefined) missing.push(b.id);
      else el.nodes.push(i);
    } else {
      const ids = at.kind === 'edge_point' ? [at.edgeId] : at.edgeIds;
      for (const id of ids) {
        const i = g.edgeIndex.get(id);
        if (i === undefined) missing.push(b.id);
        else el.edges.push(i);
      }
    }
    elements.set(b.id, el);
    if (fixed.has(b.id)) continue;
    for (const i of el.edges) edgeTerms[i]!.push(t);
    for (const i of el.nodes) nodeTerms[i]!.push(t);
  }

  const edgeUnknown = new Uint8Array(g.edges.length);
  g.edges.forEach((e, i) => {
    edgeUnknown[i] = (confidence.get(e.id)?.[profile] ?? 'unknown') === 'unknown' ? 1 : 0;
  });
  const personalBlocked = new Uint8Array(g.edges.length);
  for (const id of opts.personalBlocked ?? []) {
    const i = g.edgeIndex.get(id);
    if (i !== undefined) personalBlocked[i] = 1;
  }
  const m: CostModel = {
    profile,
    unknownMode: opts.unknownMode,
    fixed,
    personalBlocked,
    edgeTerms,
    nodeTerms,
    elements,
    edgeUnknown,
    edgeCost: new Float64Array(g.edges.length),
    edgeCostKnown: new Float64Array(g.edges.length),
    nodeCost: new Float64Array(g.nodes.length),
    unknownFactor: config.penaltyLevels[config.unknownPenalty.level].multiplier,
    missing,
  };
  for (let i = 0; i < g.edges.length; i++) setEdgeCost(g, m, i);
  for (let i = 0; i < g.nodes.length; i++) setNodeCost(m, i);
  return m;
}

/**
 * A copy of `model` with more barriers fixed, recomputing only the edges and nodes they touch.
 * Same result as building the model again with the larger fixed set (tested), but much cheaper:
 * the ranking calls it for every candidate fix.
 */
export function withFixes(g: RoutingGraph, model: CostModel, barrierIds: Iterable<string>): CostModel {
  const fixed = new Set(model.fixed);
  const touchedEdges = new Set<number>();
  const touchedNodes = new Set<number>();
  for (const id of barrierIds) {
    if (fixed.has(id)) continue;
    fixed.add(id);
    const el = model.elements.get(id);
    if (!el) continue; // no effect for this profile
    for (const i of el.edges) touchedEdges.add(i);
    for (const i of el.nodes) touchedNodes.add(i);
  }
  const edgeTerms = model.edgeTerms.slice();
  const nodeTerms = model.nodeTerms.slice();
  for (const i of touchedEdges) edgeTerms[i] = edgeTerms[i]!.filter((t) => !fixed.has(t.barrierId));
  for (const i of touchedNodes) nodeTerms[i] = nodeTerms[i]!.filter((t) => !fixed.has(t.barrierId));
  const m: CostModel = {
    ...model,
    fixed,
    edgeTerms,
    nodeTerms,
    edgeCost: model.edgeCost.slice(),
    edgeCostKnown: model.edgeCostKnown.slice(),
    nodeCost: model.nodeCost.slice(),
  };
  for (const i of touchedEdges) setEdgeCost(g, m, i);
  for (const i of touchedNodes) setNodeCost(m, i);
  return m;
}

/**
 * Cheapest cost from any source node to the first target reached, using the model's search costs;
 * Infinity when unreachable. In "passable" and "blocked" modes this equals the barrier cost
 * (costKnown) used by the passable test.
 */
export function bestCost(g: RoutingGraph, model: CostModel, sources: readonly number[], isTarget: Uint8Array): number {
  const r = search(g, sources.map((node) => ({ node, startCost: 0 })), isTarget, model.edgeCost, model.nodeCost);
  return r.target === -1 ? Infinity : r.dist[r.target]!;
}

/** Distances from a set of nodes to every node, with the given edge weights and no node costs. */
export function distancesFrom(g: RoutingGraph, sources: readonly number[], edgeW: Float64Array): Float64Array {
  return search(g, sources.map((node) => ({ node, startCost: 0 })), null, edgeW, null).dist;
}

// ------------------------------------------------------------------ trips

export interface RouteSegment {
  edgeId: string;
  lengthM: number;
  /** Labels for both profiles, whichever profile the route was computed for. */
  confidence: EdgeConfidence;
}

export interface PassedBarrier {
  barrierId: string;
  effect: Effect;
}

export interface Route {
  nodeIds: string[];
  edgeIds: string[];
  lengthM: number;
  /** What the search minimised (includes the unknown-mode handling). */
  cost: number;
  /** Barrier costs only, without the unknown penalty. */
  costKnown: number;
  segments: RouteSegment[];
  /** Share of the route's length per label, for the route's profile. Sums to 1 (0s for an empty route). */
  shares: Record<Confidence, number>;
  /** Every barrier with an effect on this route (penalties, and blocks on an explanation route). */
  barriersPassed: PassedBarrier[];
  crossings: { nodeIds: string[]; edgeIds: string[] };
}

/**
 * passable: a route exists and its barrier cost ≤ detour ratio × baseline length.
 * too_long: a route exists but costs more than that.
 * no_route: blocks (or, in "blocked" mode, unknown edges) cut every route.
 * disconnected: no path at all, even ignoring barriers (a map problem, not an access problem).
 */
export type TripOutcome = 'passable' | 'too_long' | 'no_route' | 'disconnected';

export interface TripResult {
  profile: ProfileId;
  outcome: TripOutcome;
  passable: boolean;
  /** Shortest walking route ignoring every barrier; null when disconnected. */
  baselineLengthM: number | null;
  /** detourRatio × baseline length. */
  limitM: number | null;
  /** The best route under the cost model (absent for no_route and disconnected). */
  route?: Route;
  /** For no_route: the route crossing the fewest blocks, and what blocks it. */
  explanation?: { route: Route; barrierIds: string[]; unknownEdgeIds: string[]; personalEdgeIds: string[] };
}

const NO_LABEL: EdgeConfidence = { wheelchair: 'unknown', blv: 'unknown' };

function isCrossingNode(n: GraphNode): boolean {
  return n.kind === 'crossing_point' || n.attrs.crossing !== undefined;
}

function buildRoute(
  g: RoutingGraph,
  model: CostModel,
  confidence: ReadonlyMap<string, EdgeConfidence>,
  path: { nodes: number[]; edges: number[] },
): Route {
  let lengthM = 0;
  let cost = 0;
  let costKnown = 0;
  const byLabel: Record<Confidence, number> = { verified: 0, estimated: 0, unknown: 0 };
  const segments: RouteSegment[] = [];
  const passed = new Map<string, Effect>();
  for (const e of path.edges) {
    const edge = g.edges[e]!;
    const label = confidence.get(edge.id) ?? NO_LABEL;
    lengthM += edge.lengthM;
    cost += model.edgeCost[e]!;
    costKnown += model.edgeCostKnown[e]!;
    byLabel[label[model.profile]] += edge.lengthM;
    segments.push({ edgeId: edge.id, lengthM: edge.lengthM, confidence: label });
    for (const t of model.edgeTerms[e]!) passed.set(t.barrierId, t.effect);
  }
  for (const n of path.nodes.slice(1)) {
    cost += model.nodeCost[n]!;
    costKnown += model.nodeCost[n]!;
    for (const t of model.nodeTerms[n]!) passed.set(t.barrierId, t.effect);
  }
  const shares: Record<Confidence, number> =
    lengthM > 0
      ? { verified: byLabel.verified / lengthM, estimated: byLabel.estimated / lengthM, unknown: byLabel.unknown / lengthM }
      : { verified: 0, estimated: 0, unknown: 0 };
  return {
    nodeIds: path.nodes.map((n) => g.nodes[n]!.id),
    edgeIds: path.edges.map((e) => g.edges[e]!.id),
    lengthM,
    cost,
    costKnown,
    segments,
    shares,
    barriersPassed: [...passed].map(([barrierId, effect]) => ({ barrierId, effect })),
    crossings: {
      nodeIds: path.nodes.filter((n) => isCrossingNode(g.nodes[n]!)).map((n) => g.nodes[n]!.id),
      edgeIds: path.edges.filter((e) => g.edges[e]!.kind === 'crossing').map((e) => g.edges[e]!.id),
    },
  };
}

/** The cost of one block when explaining a blocked trip: more than any path without repeated nodes. */
export function blockCostM(g: RoutingGraph): number {
  return g.totalLengthM + 1;
}

/**
 * Explanation search: length plus blockCostM for every block (and, in "blocked" mode, every
 * unknown edge). Penalties are left out, so a path's non-block cost is its length, which is less
 * than the total length of the graph: one extra block always costs more than any detour, and
 * the route found crosses the fewest blocks, then is the shortest of those.
 */
function explainBlocked(
  g: RoutingGraph,
  model: CostModel,
  confidence: ReadonlyMap<string, EdgeConfidence>,
  sources: readonly Source[],
  isTarget: Uint8Array,
): TripResult['explanation'] {
  const B = blockCostM(g);
  const countBlocks = (terms: readonly BarrierTerm[]) => terms.filter((t) => t.term.kind === 'block').length;
  const edgeW = new Float64Array(g.edges.length);
  for (let e = 0; e < g.edges.length; e++) {
    const unknownBlock = model.unknownMode === 'blocked' && model.edgeUnknown[e] === 1 ? 1 : 0;
    edgeW[e] = g.edgeLength[e]! + B * (countBlocks(model.edgeTerms[e]!) + unknownBlock + model.personalBlocked[e]!);
  }
  const nodeW = new Float64Array(g.nodes.length);
  for (let n = 0; n < g.nodes.length; n++) nodeW[n] = B * countBlocks(model.nodeTerms[n]!);

  const r = search(g, sources, isTarget, edgeW, nodeW);
  if (r.target === -1) return undefined;
  const path = tracePath(g, r.prevEdge, r.target);
  const barrierIds = new Set<string>();
  for (const e of path.edges) for (const t of model.edgeTerms[e]!) if (t.term.kind === 'block') barrierIds.add(t.barrierId);
  for (const n of path.nodes.slice(1)) for (const t of model.nodeTerms[n]!) if (t.term.kind === 'block') barrierIds.add(t.barrierId);
  const unknownEdgeIds =
    model.unknownMode === 'blocked' ? path.edges.filter((e) => model.edgeUnknown[e] === 1).map((e) => g.edges[e]!.id) : [];
  const personalEdgeIds = path.edges.filter((e) => model.personalBlocked[e] === 1).map((e) => g.edges[e]!.id);
  return { route: buildRoute(g, model, confidence, path), barrierIds: [...barrierIds], unknownEdgeIds, personalEdgeIds };
}

/**
 * Routes one trip for one profile, from any of `from` to any of `to` (a place's entrances).
 * The passable test compares the route's barrier cost, without the unknown penalty, with
 * detourRatio × the baseline length.
 */
export function routeTrip(
  g: RoutingGraph,
  model: CostModel,
  confidence: ReadonlyMap<string, EdgeConfidence>,
  from: readonly string[],
  to: readonly string[],
  detourRatio: number,
): TripResult {
  const sources = indicesOf(g, from, 'start').map((node) => ({ node, startCost: 0 }));
  const isTarget = new Uint8Array(g.nodes.length);
  for (const t of indicesOf(g, to, 'end')) isTarget[t] = 1;
  const base = { profile: model.profile };

  let baseline = search(g, sources, isTarget, g.edgeLength, null);
  if (baseline.target === -1) {
    return { ...base, outcome: 'disconnected', passable: false, baselineLengthM: null, limitM: null };
  }
  // For one user of the route page, paths they marked blocked do not exist: the shortest path they are
  // compared with leaves them out too, so their own block is never blamed on a barrier.
  if (model.personalBlocked.includes(1)) {
    const w = g.edgeLength.slice();
    model.personalBlocked.forEach((x, i) => {
      if (x === 1) w[i] = Infinity;
    });
    const own = search(g, sources, isTarget, w, null);
    if (own.target === -1) {
      const explanation = explainBlocked(g, model, confidence, sources, isTarget);
      const len = baseline.dist[baseline.target]!;
      return { ...base, outcome: 'no_route', passable: false, baselineLengthM: len, limitM: detourRatio * len, ...(explanation && { explanation }) };
    }
    baseline = own;
  }
  const baselineLengthM = baseline.dist[baseline.target]!;
  const limitM = detourRatio * baselineLengthM;

  const r = search(g, sources, isTarget, model.edgeCost, model.nodeCost);
  if (r.target === -1) {
    const explanation = explainBlocked(g, model, confidence, sources, isTarget);
    return { ...base, outcome: 'no_route', passable: false, baselineLengthM, limitM, ...(explanation && { explanation }) };
  }
  const route = buildRoute(g, model, confidence, tracePath(g, r.prevEdge, r.target));
  // A tiny tolerance so floating-point sums of equal values compare as equal.
  const passable = route.costKnown <= limitM + 1e-9;
  return { ...base, outcome: passable ? 'passable' : 'too_long', passable, baselineLengthM, limitM, route };
}

// ------------------------------------------------------------------ stretches

export interface StretchEnd {
  snap: Snap;
  /** The recorded point (for the straight-line distance). */
  point: LatLonPoint;
}

export interface ResolvedStretch {
  edgeIds: string[];
  /** Walking distance between the two snapped points along the path. */
  pathLengthM: number;
  straightLineM: number;
  /** pathLengthM > bentRatio × straightLineM: probably a bend that should have been two rows. */
  bent: boolean;
}

/**
 * The edges between two snapped points, by the shortest path by length, including the partial
 * edges at each end. undefined when the two points are not connected.
 */
export function resolveStretch(g: RoutingGraph, a: StretchEnd, b: StretchEnd, bentRatio: number): ResolvedStretch | undefined {
  const ia = g.edgeIndex.get(a.snap.edgeId);
  const ib = g.edgeIndex.get(b.snap.edgeId);
  if (ia === undefined || ib === undefined) throw new Error('stretch end snapped to an edge that is not in the graph');
  const straightLineM = haversineM(a.point, b.point);
  const finish = (edgeIds: string[], pathLengthM: number): ResolvedStretch => ({
    edgeIds,
    pathLengthM,
    straightLineM,
    bent: pathLengthM > bentRatio * straightLineM,
  });

  const lenA = g.edgeLength[ia]!;
  const lenB = g.edgeLength[ib]!;
  if (ia === ib) return finish([g.edges[ia]!.id], Math.abs(a.snap.t - b.snap.t) * lenA);

  const sources = [
    { node: g.edgeFrom[ia]!, startCost: a.snap.t * lenA },
    { node: g.edgeTo[ia]!, startCost: (1 - a.snap.t) * lenA },
  ];
  const r = search(g, sources, null, g.edgeLength, null);
  const viaFrom = r.dist[g.edgeFrom[ib]!]! + b.snap.t * lenB;
  const viaTo = r.dist[g.edgeTo[ib]!]! + (1 - b.snap.t) * lenB;
  const best = Math.min(viaFrom, viaTo);
  if (!Number.isFinite(best)) return undefined;
  const end = viaFrom <= viaTo ? g.edgeFrom[ib]! : g.edgeTo[ib]!;
  const middle = tracePath(g, r.prevEdge, end).edges;
  const ids = [ia, ...middle, ib].map((e) => g.edges[e]!.id);
  return finish([...new Set(ids)], best);
}
