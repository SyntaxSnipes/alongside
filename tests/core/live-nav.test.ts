import { describe, expect, it } from 'vitest';
import type { XY } from '../../src/core/dashboard';
import type { NavResult } from '../../src/core/directions';
import { advance, bearingDeg, initialLive, leadIn, liveConfig, mapProjection, project, routeLine, simulatedFix, wrongTurnPoint, type LiveState, type RouteLine } from '../../src/core/live-nav';
import { chooseZoom, ESRI_IMAGERY, imageryKey, tileBounds, tilesFor, tileXY } from '../../src/core/tiles';

// An L-shaped route, worked by hand. Map coordinates: x east, y south (screen-down), metres.
//   A(0,0) --e1 100 m east--> B(100,0) --e2 50 m south--> C(100,50)
// e2's geometry is stored the other way round (C to B), as OSM ways often are.
// Steps: 0 "Start at A, head east" (e1), 1 "Turn right" (e2), 2 "Arrive".
const model = {
  edgeById: new Map<string, XY[]>([
    ['e1', [[0, 0], [50, 0], [100, 0]]],
    ['e2', [[100, 50], [100, 0]]],
  ]),
  nodeXY: new Map<string, XY>([
    ['A', [0, 0]],
    ['B', [100, 0]],
    ['C', [100, 50]],
  ]),
};
const step = (kind: string, edgeIds: string[]) => ({ kind, edgeIds }) as unknown as NavResult['steps'][number];
const nav = {
  route: { edgeIds: ['e1', 'e2'], nodeIds: ['A', 'B', 'C'] },
  steps: [step('walk', ['e1']), step('walk', ['e2']), step('arrive', [])],
} as unknown as NavResult;
const line: RouteLine = routeLine(nav, model);
const cfg = liveConfig(); // offRoute 20 m on 2 fixes, maxAccuracy 30 m, stepReach 8 m, arrive 10 m, backtrack 30 m
const at = (s: LiveState, xy: XY, accuracyM: number | null = 5) => advance(line, s, { xy, accuracyM }, cfg);

describe('route line', () => {
  it('joins edges in travel order, reversing one stored backwards', () => {
    expect(line.points).toEqual([
      [0, 0],
      [50, 0],
      [100, 0],
      [100, 50],
    ]);
    expect(line.cum).toEqual([0, 50, 100, 150]);
    expect(line.lengthM).toBe(150);
    expect(line.stepStartM).toEqual([0, 100, 150]);
  });

  it('after a reroute, starts with the walk from the position to the first junction', () => {
    // The person is 30% of the way along a 40 m edge stored A' (-40,0) to A (0,0): 12 m from A', 28 m from A.
    const lead = leadIn([[-40, 0], [-20, 0], [0, 0]], 0.3, false);
    expect(lead).toEqual([[-28, 0], [-20, 0], [0, 0]]);
    expect(leadIn([[-40, 0], [-20, 0], [0, 0]], 0.3, true)).toEqual([[-28, 0], [-40, 0]]);
    const withLead = routeLine(nav, model, lead);
    expect(withLead.lengthM).toBe(178);
    expect(withLead.stepStartM).toEqual([0, 128, 178]); // step 0 includes the 28 m lead-in
    expect(advance(withLead, initialLive(), { xy: [-25, 3], accuracyM: 5 }, cfg)).toMatchObject({ offRoute: false, offRouteCount: 0, step: 0, toNextM: 125 });
  });

  it('projects a fix onto the nearest point of the line', () => {
    expect(project(line, [30, 4])).toEqual({ alongM: 30, offsetM: 4, point: [30, 0] });
    expect(project(line, [103, 20])).toEqual({ alongM: 120, offsetM: 3, point: [100, 20] });
  });
});

describe('step advance', () => {
  it('stays on step 0 along the first leg and counts down to the turn', () => {
    const s = at(initialLive(), [50, 2]);
    expect(s).toMatchObject({ step: 0, alongM: 50, toNextM: 50, offRoute: false });
  });

  it('moves to the next step on reaching its start (within 8 m)', () => {
    expect(at(initialLive(), [91, 0]).step).toBe(0); // 9 m short: not yet
    const s = at(initialLive(), [92, 0]); // 8 m short: reached
    expect(s.step).toBe(1);
    expect(s.toNextM).toBe(58); // 150 - 92
  });

  it('never goes back a step when GPS jitters backwards', () => {
    const s1 = at(at(initialLive(), [50, 0]), [101, 5]);
    expect(s1.step).toBe(1);
    const s2 = at(s1, [97, 0]); // jitter: back on the first leg
    expect(s2.step).toBe(1);
  });

  it('arrives within 10 m of the end, on the last step', () => {
    const s = at(at(at(initialLive(), [50, 0]), [100, 20]), [100, 41]);
    expect(s).toMatchObject({ arrived: true, step: 2, toNextM: null });
  });

  it('a fix near an earlier part of the route cannot pull progress back more than 30 m', () => {
    // Fold the route back on itself: out 100 m east, back west along y = 10.
    const out = routeLine(
      { route: { edgeIds: ['o', 'b'], nodeIds: ['P', 'Q', 'R'] }, steps: [step('walk', ['o']), step('walk', ['b']), step('arrive', [])] } as unknown as NavResult,
      { edgeById: new Map<string, XY[]>([['o', [[0, 0], [100, 0]]], ['b', [[100, 0], [100, 10], [0, 10]]]]), nodeXY: new Map<string, XY>([['P', [0, 0]], ['Q', [100, 0]], ['R', [0, 10]]]) },
    );
    let s = advance(out, initialLive(), { xy: [100, 5], accuracyM: 5 }, cfg); // at the turn, along 105
    s = advance(out, s, { xy: [60, 10], accuracyM: 5 }, cfg); // coming back: along 150
    expect(s.alongM).toBe(150);
    s = advance(out, s, { xy: [40, 6], accuracyM: 5 }, cfg); // 4 m from the way back, 6 m from the way out
    expect(s.alongM).toBe(170); // matched to the way back (along 170), not the way out (along 40)
  });
});

describe('off-route detection', () => {
  it('needs two fixes in a row more than 20 m from the route', () => {
    const s1 = at(at(initialLive(), [50, 0]), [50, 25]);
    expect(s1).toMatchObject({ offRouteCount: 1, offRoute: false, alongM: 50 });
    const s2 = at(s1, [55, 26]);
    expect(s2).toMatchObject({ offRouteCount: 2, offRoute: true, step: 0 });
  });

  it('does not count a fix within 20 m, and resets once back on the route', () => {
    expect(at(initialLive(), [50, 20]).offRouteCount).toBe(0); // exactly 20 m: still on the route
    const s = at(at(initialLive(), [50, 25]), [60, 3]);
    expect(s).toMatchObject({ offRouteCount: 0, offRoute: false, alongM: 60 });
  });

  it('ignores fixes less accurate than 30 m: no reroute, no step change', () => {
    const s1 = at(initialLive(), [50, 0]);
    const s2 = at(at(s1, [50, 60], 45), [50, 60], 45);
    expect(s2).toMatchObject({ offRouteCount: 0, offRoute: false, alongM: 50, poorFix: true });
    expect(at(s1, [95, 0], 31).step).toBe(0);
    expect(at(s1, [50, 40], null).offRouteCount).toBe(1); // unknown accuracy is used
  });

  it('does not move the step on while off the route', () => {
    // 8 m before the turn along the route, but 25 m north of it (26.2 m from the second leg).
    const s = at(at(initialLive(), [92, -25]), [92, -25]);
    expect(s).toMatchObject({ step: 0, offRoute: true });
  });
});

describe('walk simulator', () => {
  it('moves along the route at the given speed, facing the way it goes', () => {
    expect(simulatedFix(line, 0, 1)).toMatchObject({ xy: [0, 0], headingDeg: 90, done: false });
    expect(simulatedFix(line, 125, 1)).toMatchObject({ xy: [100, 25], headingDeg: 180, done: false });
    expect(simulatedFix(line, 200, 1)).toMatchObject({ xy: [100, 50], done: true });
  });

  it('feeds the step logic: a simulated walk reaches every step in order', () => {
    let s = initialLive();
    const seen: number[] = [];
    for (let t = 0; t <= 160; t += 2) {
      s = advance(line, s, simulatedFix(line, t, 1), cfg);
      if (seen.at(-1) !== s.step) seen.push(s.step);
    }
    expect(seen).toEqual([0, 1, 2]);
    expect(s.arrived).toBe(true);
  });
});

describe('simulated wrong turn', () => {
  it('jumps to the nearest point of an off-route path that is clearly off the route', () => {
    // A side path from (50,0) straight north to (50,-60). Its midpoint (50,-30) is exactly 30 m off:
    // not clearly off (needs more than 20 + 10 m), so the far end is chosen.
    const edges = [
      { id: 'e1', points: model.edgeById.get('e1')! },
      { id: 'side', points: [[50, 0], [50, -60]] as XY[] },
    ];
    expect(wrongTurnPoint(line, edges, new Set(['e1', 'e2']), [50, 0], cfg)).toEqual([50, -60]);
    expect(wrongTurnPoint(line, edges, new Set(['e1', 'e2']), [50, 0], cfg, 40)).toBeNull(); // too far away
  });
});

describe('helpers', () => {
  it('bearings: north 0, east 90, south 180, west 270 (y is screen-down)', () => {
    expect(bearingDeg([0, 0], [0, -1])).toBe(0);
    expect(bearingDeg([0, 0], [1, 0])).toBe(90);
    expect(bearingDeg([0, 0], [0, 1])).toBe(180);
    expect(bearingDeg([0, 0], [-1, 0])).toBe(270);
  });

  it('map projection round-trips and puts north up', () => {
    const p = mapProjection({ originLat: 25.31, originLon: 55.49 });
    const xy = p.toXY(25.311, 55.49);
    expect(xy[0]).toBeCloseTo(0, 6);
    expect(xy[1]).toBeCloseTo(-111.2, 0); // 0.001° north ≈ 111.2 m, drawn upwards
    const back = p.toLatLon(xy);
    expect(back.lat).toBeCloseTo(25.311, 9);
    expect(back.lon).toBeCloseTo(55.49, 9);
  });
});

describe('satellite tiles', () => {
  it('tile maths: the world at zoom 1 is 2 × 2 tiles meeting at 0°, 0°', () => {
    expect(tileXY(0, 0, 1)).toEqual({ x: 1, y: 1 });
    const b = tileBounds(1, 1, 1);
    expect(b.west).toBe(0);
    expect(b.east).toBe(180);
    expect(b.north).toBeCloseTo(0, 9);
    expect(b.south).toBeCloseTo(-85.0511, 3);
  });

  it('builds Esri URLs as tile/z/y/x with the key as token, and keeps its attribution', () => {
    expect(ESRI_IMAGERY.url(18, 170, 110, 'k&1')).toBe('https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/18/110/170?token=k%261');
    // The map's tile template gives the same URL once MapLibre fills in z, y and x.
    expect(ESRI_IMAGERY.template('k&1').replace('{z}', '18').replace('{y}', '110').replace('{x}', '170')).toBe(ESRI_IMAGERY.url(18, 170, 110, 'k&1'));
    expect(ESRI_IMAGERY.attribution).toBe('Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community');
  });

  it('offers the layer only with a non-blank API key', () => {
    expect(imageryKey(undefined)).toBeNull();
    expect(imageryKey('')).toBeNull();
    expect(imageryKey('   ')).toBeNull();
    expect(imageryKey(' AAPK123 ')).toBe('AAPK123');
  });

  it('chooses a zoom for the view and caps the tile count', () => {
    // 200 m across 400 px at 25.3° N is 0.5 m per pixel: zoom 18 (0.54 m per tile pixel).
    expect(chooseZoom(200, 400, 25.3)).toBe(18);
    expect(chooseZoom(20_000, 400, 25.3)).toBe(15); // never below the layer's range
    const box = { north: 25.312, south: 25.31, west: 55.49, east: 55.492 };
    const t = tilesFor(box, 18);
    expect(t.length).toBeGreaterThan(0);
    expect(t.length).toBeLessThanOrEqual(36);
    expect(new Set(t.map((x) => x.z)).size).toBe(1);
    expect(tilesFor({ north: 25.4, south: 25.2, west: 55.4, east: 55.6 }, 19, 36).length).toBeLessThanOrEqual(36);
  });
});
