import { describe, expect, it } from 'vitest';
import { between, easeHeading, simAlong } from '../../src/core/smooth';

describe('simAlong: the simulator between two ticks', () => {
  it('moves at the walking speed from the last tick', () => {
    expect(simAlong(100, 100, 20, 0.25)).toBe(105);
    expect(simAlong(105, 100, 20, 0.25)).toBe(110);
  });
  it('waits at the next tick position if the timer is late', () => {
    expect(simAlong(118, 100, 20, 5)).toBe(120);
  });
  it('catches up when the tick has moved past it, and comes back after a restart', () => {
    expect(simAlong(100, 120, 20, 0.016)).toBe(120);
    expect(simAlong(300, 0, 1, 0.016)).toBe(1);
  });
});

describe('between', () => {
  it('interpolates and stays within the two points', () => {
    expect(between([0, 0], [10, -20], 0.5)).toEqual([5, -10]);
    expect(between([0, 0], [10, 0], 2)).toEqual([10, 0]);
    expect(between([0, 0], [10, 0], -1)).toEqual([0, 0]);
  });
});

describe('easeHeading', () => {
  it('turns the short way through north', () => {
    const h = easeHeading(350, 10, 0.1);
    expect(h > 350 || h < 10).toBe(true);
    const back = easeHeading(10, 350, 0.1);
    expect(back < 10 || back > 350).toBe(true);
  });
  it('gets there without overshooting', () => {
    let h = 0;
    for (let i = 0; i < 60; i++) {
      const next = easeHeading(h, 90, 1 / 60);
      expect(next).toBeGreaterThanOrEqual(h);
      expect(next).toBeLessThanOrEqual(90);
      h = next;
    }
    expect(h).toBe(90);
  });
});
