import { describe, expect, it } from 'vitest';
import {
  crossingInfo,
  edgeKind,
  isSplitNode,
  nodeAttrs,
  parseIncline,
  parseLengthM,
  walkability,
  wayAttrs,
} from '../../src/core/osm-tags';

describe('parseLengthM (Key:width format)', () => {
  it.each([
    ['1.2', 1.2],
    ['2 m', 2],
    ['80 cm', 0.8],
    ['0.6 mi', 0.6 * 1609.344],
    [`16'3"`, 16 * 0.3048 + 3 * 0.0254], // 4.953 m
    [`6'`, 6 * 0.3048],
    ['2km', 2000], // wiki calls the missing space an error, but the meaning is unambiguous
  ])('%s → %f m', (raw, metres) => {
    expect(parseLengthM(raw)).toBeCloseTo(metres, 9);
  });

  it.each(['0,6', 'narrow', '-1', '0', '', `12' 6"`])('rejects %j', (raw) => {
    expect(parseLengthM(raw)).toBeUndefined();
  });
});

describe('parseIncline (Key:incline format)', () => {
  it('reads percent with or without a space, keeping the sign', () => {
    expect(parseIncline('15%')).toEqual({ kind: 'pct', pct: 15 });
    expect(parseIncline('-8 %')).toEqual({ kind: 'pct', pct: -8 });
  });

  it('converts degrees with tan: 10° → 17.63%', () => {
    const r = parseIncline('10°');
    expect(r?.kind).toBe('pct');
    expect(r?.kind === 'pct' && r.pct).toBeCloseTo(17.6327, 4);
  });

  it('keeps up/down as direction only', () => {
    expect(parseIncline('up')).toEqual({ kind: 'direction', dir: 'up' });
    expect(parseIncline('down')).toEqual({ kind: 'direction', dir: 'down' });
  });

  it.each(['yes', '5', '90°', 'steep'])('rejects %j (incline=yes is a documented tagging mistake)', (raw) => {
    expect(parseIncline(raw)).toBeUndefined();
  });
});

describe('walkability', () => {
  it.each([
    [{ highway: 'footway' }, true],
    [{ highway: 'service' }, true],
    [{ highway: 'path', access: 'private' }, true], // campus is private land; kept
    [{ highway: 'cycleway', access: 'no', foot: 'yes' }, true], // foot overrides access
    [{ highway: 'secondary', sidewalk: 'both' }, true],
    [{ highway: 'primary', 'sidewalk:right': 'yes' }, true],
    [{ highway: 'primary', foot: 'designated' }, true],
    [{ highway: 'residential', sidewalk: 'no' }, true], // walk on the road itself
    [{ highway: 'footway', indoor: 'no' }, true],
  ])('%j is walkable', (tags, ok) => {
    expect(walkability(tags).walkable).toBe(ok);
  });

  it.each([
    [{ highway: 'motorway' }, 'not_walkable_highway'],
    [{ highway: 'corridor' }, 'indoor_out_of_scope'],
    [{ highway: 'steps', indoor: 'room', level: '1' }, 'indoor_out_of_scope'],
    [{ highway: 'footway', indoor: 'yes' }, 'indoor_out_of_scope'],
    [{ highway: 'footway', foot: 'no' }, 'foot_no'],
    [{ highway: 'footway', foot: 'use_sidepath' }, 'foot_no'],
    [{ highway: 'path', access: 'no' }, 'access_no'],
    [{ highway: 'residential', sidewalk: 'separate' }, 'sidewalk_separate'],
    [{ highway: 'tertiary', 'sidewalk:left': 'separate', 'sidewalk:right': 'no' }, 'sidewalk_separate'],
    [{ highway: 'primary' }, 'main_road_no_sidewalk'],
    [{ highway: 'trunk', sidewalk: 'no' }, 'main_road_no_sidewalk'],
  ])('%j is excluded for %s', (tags, reason) => {
    expect(walkability(tags)).toEqual({ walkable: false, reason });
  });

  it('keeps a road with a separate sidewalk on one side only', () => {
    expect(walkability({ highway: 'tertiary', 'sidewalk:left': 'separate', 'sidewalk:right': 'yes' }).walkable).toBe(true);
  });
});

describe('crossingInfo', () => {
  it('maps deprecated crossing values to signals and markings', () => {
    expect(crossingInfo({ highway: 'crossing', crossing: 'traffic_signals' }, 'node')).toEqual({ kind: 'crossing', signals: true });
    expect(crossingInfo({ highway: 'crossing', crossing: 'zebra' }, 'node')).toEqual({ kind: 'crossing', signals: false, markings: 'zebra' });
    expect(crossingInfo({ highway: 'crossing', crossing: 'uncontrolled' }, 'node')).toEqual({ kind: 'crossing', signals: false, markings: 'yes' });
    expect(crossingInfo({ highway: 'crossing', crossing: 'unmarked' }, 'node')).toEqual({ kind: 'crossing', signals: false, markings: 'no' });
  });

  it('prefers current crossing:signals / crossing:markings over deprecated values', () => {
    expect(
      crossingInfo({ highway: 'crossing', crossing: 'uncontrolled', 'crossing:signals': 'yes', 'crossing:markings': 'lines' }, 'node'),
    ).toEqual({ kind: 'crossing', signals: true, markings: 'lines' });
  });

  it('handles informal and no', () => {
    expect(crossingInfo({ crossing: 'informal' }, 'node')).toEqual({ kind: 'informal', signals: false, markings: 'no' });
    expect(crossingInfo({ crossing: 'no' }, 'node')).toEqual({ kind: 'no' });
  });

  it('a bare highway=crossing node is a crossing with unknown signals and markings', () => {
    expect(crossingInfo({ highway: 'crossing' }, 'node')).toEqual({ kind: 'crossing' });
  });

  it('recognises crossing ways and ignores non-crossings', () => {
    expect(crossingInfo({ highway: 'footway', footway: 'crossing' }, 'way')).toEqual({ kind: 'crossing' });
    expect(crossingInfo({ highway: 'footway' }, 'way')).toBeUndefined();
    expect(crossingInfo({ highway: 'traffic_signals', crossing: 'separate' }, 'node')).toBeUndefined();
  });
});

describe('edgeKind', () => {
  it.each([
    [{ highway: 'steps' }, 'steps'],
    [{ highway: 'footway', footway: 'crossing' }, 'crossing'],
    [{ highway: 'footway', footway: 'sidewalk' }, 'footway'],
    [{ highway: 'cycleway' }, 'path'],
    [{ highway: 'track' }, 'path'],
    [{ highway: 'living_street' }, 'pedestrian'],
    [{ highway: 'service' }, 'service_road'],
    [{ highway: 'tertiary' }, 'road'],
    [{ highway: 'corridor' }, 'other'],
  ])('%j → %s', (tags, kind) => {
    expect(edgeKind(tags)).toBe(kind);
  });
});

describe('wayAttrs and nodeAttrs', () => {
  it('reads steps details; ramp=separate means these steps have no ramp of their own', () => {
    const { attrs, unrecognised } = wayAttrs({
      highway: 'steps', ramp: 'separate', 'handrail:left': 'yes', step_count: '7', 'ramp:wheelchair': 'no',
    });
    expect(attrs.ramp?.value).toBe(false);
    expect(attrs.handrail?.value).toBe(true);
    expect(attrs.stepCount?.value).toBe(7);
    expect(attrs.rampWheelchair?.value).toBe(false);
    expect(unrecognised).toEqual([]);
  });

  it('reports values it cannot read instead of guessing', () => {
    const { attrs, unrecognised } = wayAttrs({ highway: 'steps', smoothness: 'smooth', step_count: 'many', width: '0,6' });
    expect(attrs).toEqual({});
    expect(unrecognised).toEqual(
      expect.arrayContaining([
        { key: 'smoothness', value: 'smooth' },
        { key: 'step_count', value: 'many' },
        { key: 'width', value: '0,6' },
      ]),
    );
  });

  it('uses est_width only when width is absent', () => {
    expect(wayAttrs({ highway: 'footway', est_width: '1.5' }).attrs.widthM?.value).toBe(1.5);
    expect(wayAttrs({ highway: 'footway', width: '2', est_width: '1.5' }).attrs.widthM?.value).toBe(2);
  });

  it('marks every value as coming from OSM', () => {
    const { attrs } = wayAttrs({ highway: 'footway', surface: 'asphalt' });
    expect(attrs.surface).toEqual({ value: 'asphalt', source: 'osm' });
  });

  it('reads kerb, kerb height, tactile paving and sound on nodes', () => {
    const { attrs } = nodeAttrs({
      barrier: 'kerb', kerb: 'lowered', 'kerb:height': '2 cm', tactile_paving: 'yes', 'traffic_signals:sound': 'walk',
    });
    expect(attrs.kerb?.value).toBe('lowered');
    expect(attrs.kerbHeightM?.value).toBeCloseTo(0.02, 9);
    expect(attrs.tactilePaving?.value).toBe('yes');
    expect(attrs.audibleSignal?.value).toBe('walk');
    expect(attrs.barrier?.value).toBe('kerb');
  });
});

describe('isSplitNode', () => {
  it('splits at nodes that can carry a point barrier', () => {
    expect(isSplitNode({ kerb: 'raised' })).toBe(true);
    expect(isSplitNode({ highway: 'crossing' })).toBe(true);
    expect(isSplitNode({ barrier: 'bollard' })).toBe(true);
    expect(isSplitNode({ entrance: 'yes' })).toBe(true);
    expect(isSplitNode({ name: 'just a name' })).toBe(false);
    expect(isSplitNode(undefined)).toBe(false);
  });
});
