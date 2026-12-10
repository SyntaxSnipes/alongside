import type { BBox, Projection } from './schema';

/** Mean Earth radius in metres (IUGG mean radius R1), used for haversine and the local projection. */
export const EARTH_RADIUS_M = 6_371_008.8;

const RAD = Math.PI / 180;

export interface LatLonPoint {
  lat: number;
  lon: number;
}

/** Great-circle distance in metres between two points (haversine formula). */
export function haversineM(a: LatLonPoint, b: LatLonPoint): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Length in metres of a polyline given as [lon, lat] points. */
export function polylineLengthM(points: readonly (readonly [number, number])[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1]!;
    const q = points[i]!;
    total += haversineM({ lon: p[0], lat: p[1] }, { lon: q[0], lat: q[1] });
  }
  return total;
}

export function bboxCentre(b: BBox): LatLonPoint {
  return { lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2 };
}

export interface LocalProjection {
  projection: Projection;
  /** Metres east (x) and north (y) of the origin. */
  toXY(p: LatLonPoint): { x: number; y: number };
  toLatLon(xy: { x: number; y: number }): LatLonPoint;
}

/**
 * Equirectangular projection around an origin: x = R·Δlon·cos(lat0), y = R·Δlat.
 * Accurate for areas a few km across, which is all a site pack covers; the error is
 * measured against haversine in tests/core/geo.test.ts.
 */
export function makeProjection(origin: LatLonPoint): LocalProjection {
  const k = EARTH_RADIUS_M * RAD;
  const cos0 = Math.cos(origin.lat * RAD);
  return {
    projection: { method: 'equirectangular', originLat: origin.lat, originLon: origin.lon },
    toXY: (p) => ({ x: (p.lon - origin.lon) * k * cos0, y: (p.lat - origin.lat) * k }),
    toLatLon: ({ x, y }) => ({ lat: origin.lat + y / k, lon: origin.lon + x / (k * cos0) }),
  };
}
