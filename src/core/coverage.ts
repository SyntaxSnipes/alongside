import { DisjointSets } from './disjoint-sets';
import type { BBox, EdgeAttrs, EdgeKind, GraphEdge, GraphNode } from './schema';

// How much accessibility information OSM already holds for a site, before any audit.
// These are the numbers the written submission quotes to show why the audit is needed.

export interface Share {
  edges: number;
  edgeShare: number;
  lengthM: number;
  lengthShare: number;
}

export interface CoverageReport {
  edges: number;
  totalLengthM: number;
  byKind: Partial<Record<EdgeKind, { edges: number; lengthM: number }>>;
  /** Share of ALL edges carrying each attribute. */
  edgeAttributes: Record<keyof EdgeAttrs, Share>;
  /** Edges with at least one attribute other than surface (surface alone says little about access). */
  anyAccessibilityAttribute: Share;
  crossings: { edges: number; signalsKnown: number; audibleSignalKnown: number; tactilePavingKnown: number };
  steps: { edges: number; rampKnown: number; handrailKnown: number };
  nodes: {
    total: number;
    withKerb: number;
    withTactilePaving: number;
    crossingNodes: number;
    crossingNodesSignalsKnown: number;
    crossingNodesAudibleSignalKnown: number;
  };
}

const ATTR_KEYS = [
  'surface', 'smoothness', 'widthM', 'inclinePct', 'wheelchair', 'tactilePaving', 'crossing',
  'audibleSignal', 'ramp', 'rampWheelchair', 'handrail', 'stepCount',
] as const satisfies readonly (keyof EdgeAttrs)[];

const round = (v: number, dp: number) => Math.round(v * 10 ** dp) / 10 ** dp;

export function coverageReport(nodes: readonly GraphNode[], edges: readonly GraphEdge[]): CoverageReport {
  const totalLengthM = edges.reduce((s, e) => s + e.lengthM, 0);
  const share = (subset: readonly GraphEdge[]): Share => {
    const lengthM = subset.reduce((s, e) => s + e.lengthM, 0);
    return {
      edges: subset.length,
      edgeShare: edges.length ? round(subset.length / edges.length, 4) : 0,
      lengthM: round(lengthM, 1),
      lengthShare: totalLengthM ? round(lengthM / totalLengthM, 4) : 0,
    };
  };

  const byKind: CoverageReport['byKind'] = {};
  for (const e of edges) {
    const k = (byKind[e.kind] ??= { edges: 0, lengthM: 0 });
    k.edges++;
    k.lengthM = round(k.lengthM + e.lengthM, 1);
  }

  const edgeAttributes = Object.fromEntries(
    ATTR_KEYS.map((key) => [key, share(edges.filter((e) => e.attrs[key] !== undefined))]),
  ) as Record<keyof EdgeAttrs, Share>;

  const crossingEdges = edges.filter((e) => e.kind === 'crossing');
  const stepEdges = edges.filter((e) => e.kind === 'steps');
  const crossingNodes = nodes.filter((n) => n.attrs.crossing !== undefined);

  return {
    edges: edges.length,
    totalLengthM: round(totalLengthM, 1),
    byKind,
    edgeAttributes,
    anyAccessibilityAttribute: share(
      edges.filter((e) => ATTR_KEYS.some((k) => k !== 'surface' && e.attrs[k] !== undefined)),
    ),
    crossings: {
      edges: crossingEdges.length,
      signalsKnown: crossingEdges.filter((e) => e.attrs.crossing?.value.signals !== undefined).length,
      audibleSignalKnown: crossingEdges.filter((e) => e.attrs.audibleSignal !== undefined).length,
      tactilePavingKnown: crossingEdges.filter((e) => e.attrs.tactilePaving !== undefined).length,
    },
    steps: {
      edges: stepEdges.length,
      rampKnown: stepEdges.filter((e) => e.attrs.ramp !== undefined).length,
      handrailKnown: stepEdges.filter((e) => e.attrs.handrail !== undefined).length,
    },
    nodes: {
      total: nodes.length,
      withKerb: nodes.filter((n) => n.attrs.kerb !== undefined).length,
      withTactilePaving: nodes.filter((n) => n.attrs.tactilePaving !== undefined).length,
      crossingNodes: crossingNodes.length,
      crossingNodesSignalsKnown: crossingNodes.filter((n) => n.attrs.crossing?.value.signals !== undefined).length,
      crossingNodesAudibleSignalKnown: crossingNodes.filter((n) => n.attrs.audibleSignal !== undefined).length,
    },
  };
}

/**
 * The part of the graph that describes the site itself, for quoting: edges in the largest
 * connected network whose midpoint (average of the two end nodes) lies inside the bbox.
 * Excludes the tails of roads that run past the bbox edge and disconnected outside fragments.
 */
export function campusNetwork(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  bbox: BBox,
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const sets = new DisjointSets();
  for (const e of edges) sets.union(e.from, e.to);
  const lengthByRoot = new Map<string, number>();
  for (const e of edges) {
    const r = sets.find(e.from);
    lengthByRoot.set(r, (lengthByRoot.get(r) ?? 0) + e.lengthM);
  }
  let mainRoot: string | undefined;
  for (const [r, len] of lengthByRoot) if (mainRoot === undefined || len > lengthByRoot.get(mainRoot)!) mainRoot = r;

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const inside = (lat: number, lon: number) =>
    lat >= bbox.south && lat <= bbox.north && lon >= bbox.west && lon <= bbox.east;
  const kept = edges.filter((e) => {
    if (sets.find(e.from) !== mainRoot) return false;
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    return a !== undefined && b !== undefined && inside((a.lat + b.lat) / 2, (a.lon + b.lon) / 2);
  });
  const used = new Set(kept.flatMap((e) => [e.from, e.to]));
  return { nodes: nodes.filter((n) => used.has(n.id)), edges: kept };
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/** Plain-text table for the terminal and for pasting into the written submission. */
export function formatCoverageTable(c: CoverageReport): string {
  const lines = [
    `Walkable edges: ${c.edges}, total length ${(c.totalLengthM / 1000).toFixed(2)} km`,
    '',
    'Attribute          Edges   % edges   % length',
    ...ATTR_KEYS.map((k) => {
      const s = c.edgeAttributes[k];
      return `${k.padEnd(18)} ${String(s.edges).padStart(5)}   ${pct(s.edgeShare).padStart(7)}   ${pct(s.lengthShare).padStart(8)}`;
    }),
    `${'any (not surface)'.padEnd(18)} ${String(c.anyAccessibilityAttribute.edges).padStart(5)}   ${pct(c.anyAccessibilityAttribute.edgeShare).padStart(7)}   ${pct(c.anyAccessibilityAttribute.lengthShare).padStart(8)}`,
    '',
    `Crossing edges: ${c.crossings.edges} (signals known ${c.crossings.signalsKnown}, audible signal known ${c.crossings.audibleSignalKnown}, tactile known ${c.crossings.tactilePavingKnown})`,
    `Step edges: ${c.steps.edges} (ramp known ${c.steps.rampKnown}, handrail known ${c.steps.handrailKnown})`,
    `Nodes: ${c.nodes.total} (kerb tagged ${c.nodes.withKerb}, tactile paving tagged ${c.nodes.withTactilePaving}, crossing nodes ${c.nodes.crossingNodes}, of which signals known ${c.nodes.crossingNodesSignalsKnown}, audible known ${c.nodes.crossingNodesAudibleSignalKnown})`,
  ];
  return lines.join('\n');
}
