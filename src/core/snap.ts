import { makeProjection, type LatLonPoint } from './geo';
import type { GraphEdge, Projection } from './schema';

// Finds the path segment nearest to a recorded point, in local metres.

export interface Snap {
  edgeId: string;
  /** Position along the edge by length: 0 = `from` end, 1 = `to` end. */
  t: number;
  /** Straight-line distance from the point to the edge, in metres. */
  distanceM: number;
}

interface Segment {
  edgeId: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Projected length of the edge before this segment, and of the whole edge. */
  before: number;
  edgeLength: number;
}

export interface SnapIndex {
  nearest(p: LatLonPoint, maxM: number): Snap | undefined;
}

/**
 * Projects every edge's geometry once, then answers nearest-edge queries by checking
 * every segment. That is O(segments) per query, fine for a campus (a few thousand edges,
 * a few hundred audit rows); timed by scripts/import-audit.ts.
 */
export function buildSnapIndex(edges: readonly GraphEdge[], projection: Projection): SnapIndex {
  const proj = makeProjection({ lat: projection.originLat, lon: projection.originLon });
  const segments: Segment[] = [];
  for (const e of edges) {
    const pts = e.geometry.map(([lon, lat]) => proj.toXY({ lat, lon }));
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    let before = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      segments.push({ edgeId: e.id, ax: a.x, ay: a.y, bx: b.x, by: b.y, before, edgeLength: total });
      before += Math.hypot(b.x - a.x, b.y - a.y);
    }
  }

  return {
    nearest(p, maxM) {
      const { x, y } = proj.toXY(p);
      let best: Snap | undefined;
      for (const s of segments) {
        const dx = s.bx - s.ax;
        const dy = s.by - s.ay;
        const len2 = dx * dx + dy * dy;
        // Fraction along this segment of the closest point, clamped to the segment.
        const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / len2));
        const d = Math.hypot(x - (s.ax + u * dx), y - (s.ay + u * dy));
        if (d <= maxM && (best === undefined || d < best.distanceM)) {
          const along = s.before + u * Math.sqrt(len2);
          best = { edgeId: s.edgeId, t: s.edgeLength === 0 ? 0 : along / s.edgeLength, distanceM: d };
        }
      }
      return best;
    },
  };
}
