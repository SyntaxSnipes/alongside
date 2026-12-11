import { describe, expect, it } from 'vitest';
import { accessibleFromStepFree, locationIsGuess, locationToConfirm, placeStepFree, stepFreeOf } from '../../src/core/places';
import { CoordConfidence } from '../../src/core/schema';

describe('step-free entrance status', () => {
  it("only the team's own check decides the figures: reported counts as not known", () => {
    expect(accessibleFromStepFree('verified')).toBe(true);
    expect(accessibleFromStepFree('not_step_free')).toBe(false);
    expect(accessibleFromStepFree('reported')).toBeNull();
    expect(accessibleFromStepFree('unknown')).toBeNull();
  });

  it('packs without a status fall back on the figures flag', () => {
    expect(stepFreeOf({ nodeId: 'n', accessibleEntrance: true })).toBe('verified');
    expect(stepFreeOf({ nodeId: 'n', accessibleEntrance: false })).toBe('not_step_free');
    expect(stepFreeOf({ nodeId: 'n', accessibleEntrance: null })).toBe('unknown');
    expect(stepFreeOf({ nodeId: 'n', accessibleEntrance: null, stepFreeEntrance: 'reported' })).toBe('reported');
  });
});

describe('one step-free status per place', () => {
  const e = (s: 'verified' | 'reported' | 'not_step_free' | 'unknown') => ({ nodeId: 'n', accessibleEntrance: null, stepFreeEntrance: s });
  it('a checked step-free door wins, then a reported one; "has a step" needs every door to have one', () => {
    expect(placeStepFree({ entrances: [e('not_step_free'), e('verified')] })).toBe('verified');
    expect(placeStepFree({ entrances: [e('unknown'), e('reported')] })).toBe('reported');
    expect(placeStepFree({ entrances: [e('not_step_free'), e('not_step_free')] })).toBe('not_step_free');
    expect(placeStepFree({ entrances: [e('not_step_free'), e('unknown')] })).toBe('unknown');
  });
  it('reads packs that only have the figures flag (the sample site)', () => {
    expect(placeStepFree({ entrances: [{ nodeId: 'n', accessibleEntrance: true }] })).toBe('verified');
    expect(placeStepFree({ entrances: [{ nodeId: 'n', accessibleEntrance: false }] })).toBe('not_step_free');
  });
});

describe('location to confirm', () => {
  it('flags assigned and estimated locations, not exact OSM points', () => {
    const flagged = CoordConfidence.options.filter((c) => locationToConfirm({ coordConfidence: c }));
    expect(flagged).toEqual(['osm_node_assigned', 'osm_building_no_door', 'approx_20m', 'approx_30m', 'approx_40m', 'unverified_100m']);
    expect(locationToConfirm({})).toBe(false);
  });

  it('only the ±100 m guess is flagged loudly', () => {
    expect(CoordConfidence.options.filter((c) => locationIsGuess({ coordConfidence: c }))).toEqual(['unverified_100m']);
  });
});
