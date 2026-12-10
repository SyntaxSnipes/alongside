import { DisjointSets } from './disjoint-sets';
import { bboxCentre, makeProjection, polylineLengthM } from './geo';
import {
  edgeKind,
  isSplitNode,
  nodeAttrs,
  nodeKind,
  walkability,
  wayAttrs,
  MAIN_ROAD_HIGHWAYS,
  WALKABLE_HIGHWAYS,
  type ExclusionReason,
  type Tags,
  type UnrecognisedTag,
} from './osm-tags';
import type { BBox, GraphEdge, GraphFile, GraphNode, OverpassResponse } from './schema';
import { PACK_SCHEMA_VERSION } from './version';

// Turns a raw Overpass response into the walking graph. Pure: no network, no files.

/** Overpass QL for one import: walkable ways with all their nodes (tags included), then candidate places. */
export function overpassQuery(b: BBox, timeoutS = 120): string {
  const highways = [...WALKABLE_HIGHWAYS, ...MAIN_ROAD_HIGHWAYS].join('|');
  return [
    `[out:json][timeout:${timeoutS}][bbox:${b.south},${b.west},${b.north},${b.east}];`,
    `way["highway"~"^(${highways})$"]->.walk;`,
    `(.walk; .walk >;);`,
    `out body;`,
    `(`,
    `  nwr["entrance"];`,
    `  nwr["highway"="bus_stop"];`,
    `  nwr["public_transport"="platform"];`,
    `  nwr["amenity"~"^(library|clinic|doctors|hospital|parking|university|college|bus_station)$"];`,
    `  nwr["barrier"~"^(gate|lift_gate)$"];`,
    `  nwr["building"]["name"];`,
    `);`,
    `out tags center;`,
  ].join('\n');
}

export interface BuildGraphOptions {
  siteId: string;
  areaName: string;
  bbox: BBox;
  rawFile: string;
  importedAt: string;
}

export interface ComponentSummary {
  nodeCount: number;
  edgeCount: number;
  lengthM: number;
  exampleNodeId: string;
}

export interface ImportReport {
  waysFetched: number;
  waysUsed: number;
  excluded: Record<ExclusionReason | 'missing_nodes', number>;
  areaOutlines: number;
  selfLoopsSkipped: number;
  zeroLengthSkipped: number;
  nodes: number;
  edges: number;
  totalLengthM: number;
  /** Connected groups of edges, longest first. Fragments are dropped later, in build-pack. */
  components: ComponentSummary[];
  /** Tag values present but unreadable, with how many ways or nodes carried them. */
  unrecognised: { key: string; value: string; count: number }[];
}

/** A candidate place from OSM, to help the team write places.json. Not part of the graph. */
export interface Poi {
  osmType: 'node' | 'way' | 'relation';
  osmId: number;
  lat: number;
  lon: number;
  kind: string;
  name?: string;
  tags: Record<string, string>;
}

const POI_AMENITIES = new Set(['library', 'clinic', 'doctors', 'hospital', 'parking', 'university', 'college', 'bus_station']);

function poiKind(tags: Tags): string | undefined {
  if (tags['entrance'] !== undefined) return 'entrance';
  if (tags['highway'] === 'bus_stop') return 'bus_stop';
  if (tags['public_transport'] === 'platform') return tags['aerialway'] ? 'aerialway_platform' : 'platform';
  if (POI_AMENITIES.has(tags['amenity'] ?? '')) return `amenity:${tags['amenity']}`;
  if (tags['barrier'] === 'gate' || tags['barrier'] === 'lift_gate') return 'gate';
  if (tags['building'] !== undefined && tags['name'] !== undefined) return 'named_building';
  return undefined;
}

const nameOf = (tags: Tags | undefined) => tags?.['name:en'] ?? tags?.['name'];
const round = (v: number, dp: number) => Math.round(v * 10 ** dp) / 10 ** dp;

export function buildGraph(
  raw: OverpassResponse,
  opts: BuildGraphOptions,
): { graph: GraphFile; report: ImportReport; pois: Poi[] } {
  // 1. Index OSM nodes (an element can appear in both output blocks; merge its tags).
  const osmNodes = new Map<number, { lat: number; lon: number; tags: Record<string, string> | undefined }>();
  for (const el of raw.elements) {
    if (el.type !== 'node') continue;
    const prev = osmNodes.get(el.id);
    const tags = prev?.tags || el.tags ? { ...prev?.tags, ...el.tags } : undefined;
    osmNodes.set(el.id, { lat: el.lat, lon: el.lon, tags });
  }

  // 2. Walkable ways (only ways with a node list are graph candidates; others are POI outputs).
  const report: ImportReport = {
    waysFetched: 0,
    waysUsed: 0,
    excluded: { indoor_out_of_scope: 0, not_walkable_highway: 0, foot_no: 0, access_no: 0, sidewalk_separate: 0, main_road_no_sidewalk: 0, missing_nodes: 0 },
    areaOutlines: 0,
    selfLoopsSkipped: 0,
    zeroLengthSkipped: 0,
    nodes: 0,
    edges: 0,
    totalLengthM: 0,
    components: [],
    unrecognised: [],
  };
  const unrecognised = new Map<string, { key: string; value: string; count: number }>();
  const noteIssues = (issues: UnrecognisedTag[]) => {
    for (const { key, value } of issues) {
      const k = `${key}=${value}`;
      const entry = unrecognised.get(k) ?? { key, value, count: 0 };
      entry.count++;
      unrecognised.set(k, entry);
    }
  };

  const seenWays = new Set<number>();
  const ways: { id: number; nodes: number[]; tags: Tags }[] = [];
  for (const el of raw.elements) {
    if (el.type !== 'way' || !el.nodes || el.tags?.['highway'] === undefined || seenWays.has(el.id)) continue;
    seenWays.add(el.id);
    report.waysFetched++;
    const w = walkability(el.tags);
    if (!w.walkable) {
      report.excluded[w.reason]++;
      continue;
    }
    if (el.nodes.length < 2 || el.nodes.some((id) => !osmNodes.has(id))) {
      report.excluded.missing_nodes++;
      continue;
    }
    ways.push({ id: el.id, nodes: el.nodes, tags: el.tags });
  }

  // 3. A node becomes a graph node if it is a way end, shared by two walkable ways, or carries
  //    tags that describe a point barrier (kerb, crossing, gate, …).
  const usage = new Map<number, number>();
  for (const w of ways) for (const id of w.nodes) usage.set(id, (usage.get(id) ?? 0) + 1);

  const projection = makeProjection(bboxCentre(opts.bbox));
  const graphNodes = new Map<number, GraphNode>();
  const addNode = (osmId: number): string => {
    const id = `osm:n${osmId}`;
    if (graphNodes.has(osmId)) return id;
    const n = osmNodes.get(osmId)!;
    const tags = n.tags ?? {};
    const { attrs, unrecognised: issues } = nodeAttrs(tags);
    noteIssues(issues);
    const { x, y } = projection.toXY(n);
    const name = nameOf(tags);
    graphNodes.set(osmId, {
      id,
      lat: n.lat,
      lon: n.lon,
      x: round(x, 2),
      y: round(y, 2),
      ...(name !== undefined && { name }),
      kind: nodeKind(tags),
      osmId,
      osmTags: { ...tags },
      attrs,
    });
    return id;
  };

  // 4. Split each way into edges at graph nodes.
  const edges: GraphEdge[] = [];
  const edgeIds = new Set<string>();
  for (const w of ways) {
    noteIssues(wayAttrs(w.tags).unrecognised);
    const closed = w.nodes[0] === w.nodes[w.nodes.length - 1];
    if (closed && w.tags['area'] === 'yes') report.areaOutlines++;
    report.waysUsed++;

    let start = 0;
    for (let i = 1; i < w.nodes.length; i++) {
      const id = w.nodes[i]!;
      const isEnd = i === w.nodes.length - 1;
      if (!isEnd && (usage.get(id) ?? 0) < 2 && !isSplitNode(osmNodes.get(id)!.tags)) continue;

      const segment = w.nodes.slice(start, i + 1);
      start = i;
      const a = segment[0]!;
      const b = segment[segment.length - 1]!;
      if (a === b) {
        report.selfLoopsSkipped++;
        continue;
      }
      const geometry = segment.map((nid) => {
        const n = osmNodes.get(nid)!;
        return [n.lon, n.lat] as [number, number];
      });
      const lengthM = round(polylineLengthM(geometry), 3);
      if (lengthM <= 0) {
        report.zeroLengthSkipped++;
        continue;
      }
      let edgeId = `osm:w${w.id}:n${a}-n${b}`;
      for (let k = 2; edgeIds.has(edgeId); k++) edgeId = `osm:w${w.id}:n${a}-n${b}:${k}`;
      edgeIds.add(edgeId);
      edges.push({
        id: edgeId,
        from: addNode(a),
        to: addNode(b),
        lengthM,
        geometry,
        kind: edgeKind(w.tags),
        osmWayId: w.id,
        osmTags: { ...w.tags },
        attrs: wayAttrs(w.tags).attrs,
      });
    }
  }

  // 5. Connected components (reported only; build-pack drops fragments after manual edges merge).
  const sets = new DisjointSets();
  for (const e of edges) sets.union(e.from, e.to);
  const comps = new Map<string, ComponentSummary>();
  for (const n of graphNodes.values()) {
    const root = sets.find(n.id);
    const c = comps.get(root) ?? { nodeCount: 0, edgeCount: 0, lengthM: 0, exampleNodeId: n.id };
    c.nodeCount++;
    comps.set(root, c);
  }
  for (const e of edges) {
    const c = comps.get(sets.find(e.from))!;
    c.edgeCount++;
    c.lengthM = round(c.lengthM + e.lengthM, 3);
  }

  report.nodes = graphNodes.size;
  report.edges = edges.length;
  report.totalLengthM = round(edges.reduce((s, e) => s + e.lengthM, 0), 3);
  report.components = [...comps.values()].sort((p, q) => q.lengthM - p.lengthM);
  report.unrecognised = [...unrecognised.values()].sort((p, q) => q.count - p.count || p.key.localeCompare(q.key));

  // 6. Candidate places (entrances, stops, gates, named buildings, …) for places.json.
  const pois: Poi[] = [];
  const seenPoi = new Set<string>();
  for (const el of raw.elements) {
    if (el.type === 'count' || !el.tags) continue;
    const kind = poiKind(el.tags);
    if (!kind) continue;
    const key = `${el.type}/${el.id}`;
    if (seenPoi.has(key)) continue;
    const pos = el.type === 'node' ? { lat: el.lat, lon: el.lon } : el.center;
    if (!pos) continue;
    seenPoi.add(key);
    const name = nameOf(el.tags);
    pois.push({ osmType: el.type, osmId: el.id, lat: pos.lat, lon: pos.lon, kind, ...(name !== undefined && { name }), tags: { ...el.tags } });
  }
  pois.sort((p, q) => p.kind.localeCompare(q.kind) || p.osmId - q.osmId);

  const graph: GraphFile = {
    kind: 'butterflynav-graph',
    schemaVersion: PACK_SCHEMA_VERSION,
    meta: {
      siteId: opts.siteId,
      areaName: opts.areaName,
      bbox: opts.bbox,
      projection: projection.projection,
      osm: {
        extractTimestamp: raw.osm3s.timestamp_osm_base,
        attribution: '© OpenStreetMap contributors',
        license: 'ODbL-1.0',
      },
      importedAt: opts.importedAt,
      rawFile: opts.rawFile,
    },
    nodes: [...graphNodes.values()],
    edges,
  };
  return { graph, report, pois };
}
