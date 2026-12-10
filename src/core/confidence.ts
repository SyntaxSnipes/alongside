import { barrierTypeInfo } from './barrier-types';
import type { Aspect, Barrier, GraphEdge, GraphNode, ProfileId, ProfilesConfig, SegmentCheck } from './schema';

// The rule, in one sentence (docs/METHOD.md): a path is verified for a group when a teammate
// checked it for everything that group cares about; estimated when we know at least one of those
// things, from the audit or the map; unknown when we know none of them.

export type Confidence = 'verified' | 'estimated' | 'unknown';
export type EdgeConfidence = Record<ProfileId, Confidence>;

export interface ConfidenceInput {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  barriers: readonly Barrier[];
  checks: readonly SegmentCheck[];
  config: ProfilesConfig;
}

/** Aspects an OSM-tagged edge tells us something about (estimated, never verified). */
export function edgeTagAspects(e: GraphEdge): Set<Aspect> {
  const a = e.attrs;
  const out = new Set<Aspect>();
  if (a.surface || a.smoothness) out.add('surface');
  if (a.widthM) out.add('width');
  if (a.inclinePct) out.add('slope');
  if (e.kind === 'steps' || a.ramp || a.rampWheelchair || a.handrail || a.stepCount) out.add('steps');
  if (a.tactilePaving) out.add('tactile');
  if (crossingKnown(a.crossing?.value, a.audibleSignal !== undefined)) out.add('crossing_signal');
  return out;
}

/** Aspects an OSM-tagged node tells us something about. */
export function nodeTagAspects(n: GraphNode): Set<Aspect> {
  const a = n.attrs;
  const out = new Set<Aspect>();
  if (a.kerb || a.kerbHeightM) out.add('kerb');
  if (a.tactilePaving) out.add('tactile');
  if (crossingKnown(a.crossing?.value, a.audibleSignal !== undefined)) out.add('crossing_signal');
  return out;
}

/** Whether a crossing's signal situation is known: signals tagged, informal, or audible signal tagged. */
function crossingKnown(c: { kind: string; signals?: boolean } | undefined, audibleTagged: boolean): boolean {
  if (audibleTagged) return true;
  if (!c) return false;
  return c.kind === 'informal' || c.signals !== undefined;
}

function isCrossingNode(n: GraphNode | undefined): boolean {
  return n !== undefined && (n.kind === 'crossing_point' || n.attrs.crossing !== undefined);
}

/** Edges a barrier sits on: its edge, every edge touching its node, or its stretch. */
function barrierEdges(b: Barrier, edgesAtNode: ReadonlyMap<string, readonly string[]>): readonly string[] {
  switch (b.at.kind) {
    case 'edge_point':
      return [b.at.edgeId];
    case 'node':
      return edgesAtNode.get(b.at.nodeId) ?? [];
    case 'stretch':
      return b.at.edgeIds;
  }
}

/** Confidence for every edge and every profile, keyed by edge id. */
export function edgeConfidence(input: ConfidenceInput): Map<string, EdgeConfidence> {
  const nodeById = new Map(input.nodes.map((n) => [n.id, n]));
  const edgesAtNode = new Map<string, string[]>();
  for (const e of input.edges) {
    for (const end of [e.from, e.to]) {
      const list = edgesAtNode.get(end);
      if (list) list.push(e.id);
      else edgesAtNode.set(end, [e.id]);
    }
  }

  // Facts by edge: verified (walked and checked, or a verified audit barrier) and estimated.
  const verified = new Map<string, Set<Aspect>>();
  const estimated = new Map<string, Set<Aspect>>();
  const add = (m: Map<string, Set<Aspect>>, edgeId: string, aspects: Iterable<Aspect>) => {
    let s = m.get(edgeId);
    if (!s) m.set(edgeId, (s = new Set()));
    for (const a of aspects) s.add(a);
  };
  // A check from the desk (imagery, memory) is evidence, but never makes a path verified.
  for (const c of input.checks) add(c.status === 'estimated' ? estimated : verified, c.edgeId, c.aspects);
  for (const b of input.barriers) {
    const aspects = barrierTypeInfo(b.type).aspects;
    const target = b.verification.status === 'verified' ? verified : b.verification.status === 'estimated' ? estimated : undefined;
    if (!target) continue;
    for (const edgeId of barrierEdges(b, edgesAtNode)) add(target, edgeId, aspects);
  }

  const out = new Map<string, EdgeConfidence>();
  for (const e of input.edges) {
    const from = nodeById.get(e.from);
    const to = nodeById.get(e.to);
    const tagged = edgeTagAspects(e);
    for (const n of [from, to]) if (n) for (const a of nodeTagAspects(n)) tagged.add(a);
    const atCrossing = e.kind === 'crossing' || e.attrs.crossing !== undefined || isCrossingNode(from) || isCrossingNode(to);
    const v = verified.get(e.id) ?? new Set<Aspect>();
    const est = estimated.get(e.id) ?? new Set<Aspect>();

    const label = {} as EdgeConfidence;
    for (const p of input.config.profiles) {
      // crossing_signal only matters where there is a crossing to know about.
      const relevant = p.caresAbout.filter((a) => a !== 'crossing_signal' || atCrossing);
      // A profile with nothing relevant here (only possible for a crossing-only profile) is
      // verified only if someone actually checked the edge.
      if (relevant.length === 0) label[p.id] = v.size > 0 ? 'verified' : 'unknown';
      else if (relevant.every((a) => v.has(a))) label[p.id] = 'verified';
      else if (
        relevant.some((a) => v.has(a) || est.has(a) || tagged.has(a)) ||
        (p.id === 'wheelchair' && e.attrs.wheelchair !== undefined)
      ) {
        label[p.id] = 'estimated';
      } else label[p.id] = 'unknown';
    }
    out.set(e.id, label);
  }
  return out;
}
