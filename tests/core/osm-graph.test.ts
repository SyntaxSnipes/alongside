import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { campusNetwork, coverageReport } from '../../src/core/coverage';
import { EARTH_RADIUS_M } from '../../src/core/geo';
import { buildGraph, overpassQuery } from '../../src/core/osm-graph';
import { GraphFile, OverpassResponse, formatZodError } from '../../src/core/schema';

/*
  Fixture layout (tests/fixtures/overpass-tiny.json), lat/lon in thousandths of a degree.
  Near the equator, 0.001° in either direction is u = R·π/180·0.001 ≈ 111.195 m.

     lat
      5 |                   17
      4 |           15 ---- 16          110 path (private, 10°), 111 cycleway (access=no, foot=yes),
      3 |           10                  112 path access=no → EXCLUDED
    2.5 |           21 (plain mid node, no split)
      2 |           6 (kerb=raised)     105 footway 6-21-10 (wheelchair=limited, width 16'3")
    1.5 |      8 -- 7 -- 9              104 service 8-7-9; 7 = signalled crossing node
      1 |           5        11         103 crossing 5-7-6; 102 steps 3-5; 106 4-11 foot=no → EXCLUDED
      0 | 1 -- 2 -- 3 -- 4 -- 18        100 footway 1-2-3 (2 = bollard → split); 101 sidewalk 3-4 (-8%);
     -1 | 12   13                       113 footway 4-18 (bad width and incline values)
     -2 | 14                            107 primary 1-12 → EXCLUDED; 108 residential 2-13 sidewalk=separate
        +--------------------- lon         → EXCLUDED; 109 secondary 12-14 sidewalk=both (isolated fragment)
          0    1    2    3    4

  Hand count:
    graph nodes = 1,2,3,4,5,6,7,8,9,10,12,14,15,16,18 = 15   (21 is geometry only; 11,13,17 only on excluded ways)
    edges: 1-2, 2-3 | 3-4 | 3-5 | 5-7, 7-6 | 8-7, 7-9 | 6-10 | 12-14 | 10-15 | 15-16 | 4-18 = 13
    length: nine edges of u, four of u/2 → 11u ≈ 1223.146 m
    components: main (13 nodes, 12 edges, 10u) and fragment 12-14 (2 nodes, 1 edge, u)
*/

const U = ((EARTH_RADIUS_M * Math.PI) / 180) * 0.001;
const fixture = OverpassResponse.parse(
  JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures/overpass-tiny.json'), 'utf8')),
);
const opts = {
  siteId: 'fixture',
  areaName: 'Fixture',
  bbox: { south: -0.003, west: -0.001, north: 0.006, east: 0.005 },
  rawFile: 'tests/fixtures/overpass-tiny.json',
  importedAt: '2026-12-10T00:00:00Z',
};
const { graph, report, pois } = buildGraph(fixture, opts);
const edge = (id: string) => {
  const e = graph.edges.find((x) => x.id === id);
  if (!e) throw new Error(`no edge ${id}`);
  return e;
};
const node = (id: string) => {
  const n = graph.nodes.find((x) => x.id === id);
  if (!n) throw new Error(`no node ${id}`);
  return n;
};

describe('buildGraph on the fixture', () => {
  it('produces a graph that passes schema validation', () => {
    const r = GraphFile.safeParse(graph);
    expect(r.success ? 'ok' : formatZodError(r.error)).toBe('ok');
  });

  it('has the hand-counted nodes and edges', () => {
    expect(graph.nodes.map((n) => n.id).sort()).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 15, 16, 18].map((n) => `osm:n${n}`).sort(),
    );
    expect(graph.edges.map((e) => e.id).sort()).toEqual(
      [
        'osm:w100:n1-n2', 'osm:w100:n2-n3', 'osm:w101:n3-n4', 'osm:w102:n3-n5',
        'osm:w103:n5-n7', 'osm:w103:n7-n6', 'osm:w104:n8-n7', 'osm:w104:n7-n9',
        'osm:w105:n6-n10', 'osm:w109:n12-n14', 'osm:w110:n10-n15', 'osm:w111:n15-n16', 'osm:w113:n4-n18',
      ].sort(),
    );
  });

  it('computes lengths with haversine (u and u/2) and keeps mid-way geometry', () => {
    expect(edge('osm:w100:n1-n2').lengthM).toBeCloseTo(U, 2);
    expect(edge('osm:w103:n5-n7').lengthM).toBeCloseTo(U / 2, 2);
    const e = edge('osm:w105:n6-n10');
    expect(e.lengthM).toBeCloseTo(U, 2);
    expect(e.geometry).toEqual([[0.002, 0.002], [0.002, 0.0025], [0.002, 0.003]]);
    expect(report.totalLengthM).toBeCloseTo(11 * U, 1);
  });

  it('splits at a tagged node (bollard) but not at a plain unshared node', () => {
    expect(graph.edges.filter((e) => e.osmWayId === 100)).toHaveLength(2);
    expect(graph.edges.filter((e) => e.osmWayId === 105)).toHaveLength(1);
    expect(node('osm:n2').attrs.barrier?.value).toBe('bollard');
  });

  it('reports excluded ways by reason', () => {
    expect(report.waysFetched).toBe(14);
    expect(report.waysUsed).toBe(10);
    expect(report.excluded).toEqual({
      indoor_out_of_scope: 0, not_walkable_highway: 0, foot_no: 1, access_no: 1, sidewalk_separate: 1, main_road_no_sidewalk: 1, missing_nodes: 0,
    });
  });

  it('finds the main network and the isolated fragment, longest first', () => {
    expect(report.components).toHaveLength(2);
    const [main, fragment] = report.components;
    expect(main).toMatchObject({ nodeCount: 13, edgeCount: 12 });
    expect(main!.lengthM).toBeCloseTo(10 * U, 1);
    expect(fragment).toMatchObject({ nodeCount: 2, edgeCount: 1 });
    expect(fragment!.lengthM).toBeCloseTo(U, 2);
  });

  it('reads tag-derived attributes onto edges', () => {
    expect(edge('osm:w100:n1-n2').attrs.widthM?.value).toBe(1.2);
    expect(edge('osm:w101:n3-n4').attrs.inclinePct?.value).toBe(-8); // downhill from n3 to n4
    expect(edge('osm:w102:n3-n5')).toMatchObject({ kind: 'steps', attrs: { ramp: { value: false }, handrail: { value: true }, stepCount: { value: 12 } } });
    expect(edge('osm:w102:n3-n5').attrs.inclinePct).toBeUndefined(); // incline=up has no gradient
    expect(edge('osm:w103:n5-n7')).toMatchObject({ kind: 'crossing', attrs: { crossing: { value: { kind: 'crossing', signals: true } } } });
    expect(edge('osm:w105:n6-n10').attrs.widthM?.value).toBeCloseTo(4.953, 9);
    expect(edge('osm:w105:n6-n10').attrs.wheelchair?.value).toBe('limited');
    expect(edge('osm:w110:n10-n15').attrs.inclinePct?.value).toBeCloseTo(17.6327, 4);
    expect(edge('osm:w109:n12-n14').kind).toBe('road');
    expect(edge('osm:w111:n15-n16').kind).toBe('path');
  });

  it('reads point attributes onto nodes', () => {
    expect(node('osm:n7')).toMatchObject({
      kind: 'crossing_point',
      attrs: {
        crossing: { value: { kind: 'crossing', signals: true, markings: 'zebra' } },
        audibleSignal: { value: 'locate' },
        tactilePaving: { value: 'partial' },
      },
    });
    expect(node('osm:n6').attrs.kerb?.value).toBe('raised');
  });

  it('counts unreadable tag values instead of dropping them silently', () => {
    expect(report.unrecognised).toEqual(
      expect.arrayContaining([
        { key: 'width', value: '0,6', count: 1 },
        { key: 'incline', value: 'yes', count: 1 },
      ]),
    );
    expect(report.unrecognised).toHaveLength(2);
  });

  it('projects nodes to metres around the bbox centre', () => {
    // bbox centre = (0.0015, 0.002); node 7 sits exactly there.
    expect(node('osm:n7')).toMatchObject({ x: 0, y: 0 });
    expect(node('osm:n6').y).toBeCloseTo(U / 2, 1);
  });

  it('lists candidate places without adding them to the graph', () => {
    expect(pois.map((p) => [p.kind, p.name])).toEqual([
      ['bus_stop', 'Stop A'],
      ['entrance', 'Library'],
      ['named_building', 'Engineering'],
    ]);
    expect(graph.nodes.some((n) => n.osmId === 19 || n.osmId === 20)).toBe(false);
  });

  it('carries OSM attribution and the extract timestamp', () => {
    expect(graph.meta.osm).toEqual({
      extractTimestamp: '2026-12-01T00:00:00Z',
      attribution: '© OpenStreetMap contributors',
      license: 'ODbL-1.0',
    });
  });
});

describe('coverageReport on the fixture', () => {
  const c = coverageReport(graph.nodes, graph.edges);

  it('counts edges by kind', () => {
    expect(c.edges).toBe(13);
    expect(Object.fromEntries(Object.entries(c.byKind).map(([k, v]) => [k, v.edges]))).toEqual({
      footway: 5, crossing: 2, steps: 1, service_road: 2, road: 1, path: 2,
    });
  });

  it('counts edges carrying each attribute', () => {
    const n = (k: keyof typeof c.edgeAttributes) => c.edgeAttributes[k].edges;
    expect([n('surface'), n('smoothness'), n('widthM'), n('inclinePct'), n('wheelchair'), n('crossing'), n('tactilePaving')])
      .toEqual([3, 2, 3, 2, 1, 2, 0]);
    expect(c.edgeAttributes.surface.edgeShare).toBeCloseTo(3 / 13, 4);
    // 1-2, 2-3, 3-4, 3-5, 5-7, 7-6, 6-10, 10-15
    expect(c.anyAccessibilityAttribute.edges).toBe(8);
  });

  it('summarises crossings, steps and nodes', () => {
    expect(c.crossings).toEqual({ edges: 2, signalsKnown: 2, audibleSignalKnown: 0, tactilePavingKnown: 0 });
    expect(c.steps).toEqual({ edges: 1, rampKnown: 1, handrailKnown: 1 });
    expect(c.nodes).toEqual({
      total: 15, withKerb: 1, withTactilePaving: 1, crossingNodes: 1, crossingNodesSignalsKnown: 1, crossingNodesAudibleSignalKnown: 1,
    });
  });

  it('returns zero shares (not NaN) for an empty graph', () => {
    expect(coverageReport([], []).edgeAttributes.surface).toEqual({ edges: 0, edgeShare: 0, lengthM: 0, lengthShare: 0 });
  });
});

describe('campusNetwork', () => {
  it('keeps the largest connected network and drops the outside fragment', () => {
    const c = campusNetwork(graph.nodes, graph.edges, opts.bbox);
    expect(c.edges).toHaveLength(12);
    expect(c.edges.some((e) => e.id === 'osm:w109:n12-n14')).toBe(false);
    expect(c.nodes).toHaveLength(13);
  });

  it('drops edges whose midpoint is outside the bbox', () => {
    // north = 0.0034: edge 10-15 has midpoint lat 0.0035 and 15-16 has 0.004, so both go.
    const c = campusNetwork(graph.nodes, graph.edges, { ...opts.bbox, north: 0.0034 });
    expect(c.edges.map((e) => e.id)).not.toContain('osm:w110:n10-n15');
    expect(c.edges.map((e) => e.id)).not.toContain('osm:w111:n15-n16');
    expect(c.edges).toHaveLength(10);
    expect(c.nodes.map((n) => n.id)).not.toContain('osm:n15');
  });
});

describe('GraphFile validation', () => {
  it('rejects an edge pointing at a missing node, with a readable path', () => {
    const broken = { ...graph, edges: [{ ...graph.edges[0]!, to: 'osm:n999' }] };
    const r = GraphFile.safeParse(broken);
    expect(r.success).toBe(false);
    if (!r.success) expect(formatZodError(r.error)).toContain('no node "osm:n999"');
  });
});

describe('overpassQuery', () => {
  it('embeds the bbox in south,west,north,east order and asks for node tags', () => {
    const q = overpassQuery({ south: 25.3027, west: 55.4832, north: 25.3193, east: 55.5007 });
    expect(q).toContain('[bbox:25.3027,55.4832,25.3193,55.5007]');
    expect(q).toContain('out body;');
    expect(q).not.toContain('motorway');
  });
});
