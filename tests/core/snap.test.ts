import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EARTH_RADIUS_M } from '../../src/core/geo';
import { buildGraph } from '../../src/core/osm-graph';
import { OverpassResponse } from '../../src/core/schema';
import { buildSnapIndex } from '../../src/core/snap';

// Uses the fixture graph drawn in tests/core/osm-graph.test.ts. 0.001° ≈ u = 111.195 m.
const U = ((EARTH_RADIUS_M * Math.PI) / 180) * 0.001;
const raw = OverpassResponse.parse(JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures/overpass-tiny.json'), 'utf8')));
const { graph } = buildGraph(raw, {
  siteId: 'fixture',
  areaName: 'Fixture',
  bbox: { south: -0.003, west: -0.001, north: 0.006, east: 0.005 },
  rawFile: 'fixture',
  importedAt: '2026-12-10T00:00:00Z',
});
const index = buildSnapIndex(graph.edges, graph.meta.projection);

describe('buildSnapIndex.nearest', () => {
  it('snaps a point 0.0001° north of the middle of edge 1-2: distance u/10, t = 0.5', () => {
    const s = index.nearest({ lat: 0.0001, lon: 0.0005 }, 25);
    expect(s?.edgeId).toBe('osm:w100:n1-n2');
    expect(s?.t).toBeCloseTo(0.5, 6);
    expect(s?.distanceM).toBeCloseTo(U / 10, 3); // 11.120 m
  });

  it('measures t along a bent edge using all its segments (6 → 21 → 10)', () => {
    // 0.0001° east of the edge, 0.8 of the way from node 6 (lat .002) to node 10 (lat .003).
    const s = index.nearest({ lat: 0.0028, lon: 0.0021 }, 25);
    expect(s?.edgeId).toBe('osm:w105:n6-n10');
    expect(s?.t).toBeCloseTo(0.8, 6);
    expect(s?.distanceM).toBeCloseTo(U / 10, 2);
  });

  it('clamps to the end of an edge when the point is past it', () => {
    // West of node 1, the start of edge 1-2 and of nothing else nearby.
    const s = index.nearest({ lat: 0, lon: -0.0001 }, 25);
    expect(s?.edgeId).toBe('osm:w100:n1-n2');
    expect(s?.t).toBe(0);
    expect(s?.distanceM).toBeCloseTo(U / 10, 2);
  });

  it('returns nothing beyond the maximum distance', () => {
    expect(index.nearest({ lat: 0.0001, lon: 0.0005 }, 10)).toBeUndefined();
    expect(index.nearest({ lat: 0.05, lon: 0.05 }, 25)).toBeUndefined();
  });

  it('gives distance 0 for a point on a node', () => {
    expect(index.nearest({ lat: 0, lon: 0.002 }, 25)?.distanceM).toBeCloseTo(0, 9);
  });
});
