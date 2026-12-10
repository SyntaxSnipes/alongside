import { describe, expect, it } from 'vitest';
import { EARTH_RADIUS_M, bboxCentre, haversineM, makeProjection, polylineLengthM } from '../../src/core/geo';

const DEG = (EARTH_RADIUS_M * Math.PI) / 180; // metres per degree along a great circle = 111 195.08 m

describe('haversineM', () => {
  it('one degree of latitude along a meridian is R·π/180', () => {
    expect(haversineM({ lat: 25, lon: 55 }, { lat: 26, lon: 55 })).toBeCloseTo(DEG, 6);
  });

  it('0.001° of longitude on the equator is R·π/180·0.001 (≈ 111.195 m)', () => {
    expect(haversineM({ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 })).toBeCloseTo(DEG * 0.001, 9);
  });

  it('is symmetric and zero for the same point', () => {
    const a = { lat: 25.31, lon: 55.49 };
    const b = { lat: 25.305, lon: 55.497 };
    expect(haversineM(a, b)).toBeCloseTo(haversineM(b, a), 9);
    expect(haversineM(a, a)).toBe(0);
  });

  it('polyline length is the sum of its segments', () => {
    const pts: [number, number][] = [[0, 0], [0.001, 0], [0.001, 0.001]];
    expect(polylineLengthM(pts)).toBeCloseTo(2 * DEG * 0.001, 6);
  });
});

describe('makeProjection (equirectangular)', () => {
  // The confirmed pilot bounding box (AUS campus plus ~150 m).
  const bbox = { south: 25.3027, west: 55.4832, north: 25.3193, east: 55.5007 };
  const proj = makeProjection(bboxCentre(bbox));

  it('maps the origin to (0, 0) and round-trips', () => {
    const o = bboxCentre(bbox);
    expect(proj.toXY(o)).toEqual({ x: 0, y: 0 });
    const p = { lat: 25.31, lon: 55.49 };
    const back = proj.toLatLon(proj.toXY(p));
    expect(back.lat).toBeCloseTo(p.lat, 12);
    expect(back.lon).toBeCloseTo(p.lon, 12);
  });

  it('x is east and y is north', () => {
    const o = bboxCentre(bbox);
    expect(proj.toXY({ lat: o.lat, lon: o.lon + 0.001 }).x).toBeGreaterThan(0);
    expect(proj.toXY({ lat: o.lat + 0.001, lon: o.lon }).y).toBeGreaterThan(0);
  });

  it('straight-line distance in projected metres matches haversine across the pilot box', () => {
    // 11 × 11 grid over the box; compare every grid point with every other.
    const pts: { lat: number; lon: number }[] = [];
    for (let i = 0; i <= 10; i++) {
      for (let j = 0; j <= 10; j++) {
        pts.push({
          lat: bbox.south + ((bbox.north - bbox.south) * i) / 10,
          lon: bbox.west + ((bbox.east - bbox.west) * j) / 10,
        });
      }
    }
    let maxAbsErrorM = 0;
    let maxRelError = 0;
    for (const a of pts) {
      for (const b of pts) {
        const h = haversineM(a, b);
        if (h === 0) continue;
        const pa = proj.toXY(a);
        const pb = proj.toXY(b);
        const e = Math.abs(Math.hypot(pa.x - pb.x, pa.y - pb.y) - h);
        maxAbsErrorM = Math.max(maxAbsErrorM, e);
        maxRelError = Math.max(maxRelError, e / h);
      }
    }
    // Recorded so the number can be quoted; see docs/METHOD.md.
    console.info(`projection error over pilot box: max ${maxAbsErrorM.toFixed(3)} m, max relative ${(maxRelError * 100).toFixed(4)}%`);
    expect(maxAbsErrorM).toBeLessThan(0.5);
  });
});
