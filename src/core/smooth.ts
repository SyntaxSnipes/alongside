import type { XY } from './dashboard';

// Drawing the live position smoothly (pure). Navigation still moves once a tick (live-nav.ts);
// these only decide where the dot is drawn between two ticks or two GPS readings.

/** Seconds a GPS reading takes to glide into place. */
export const GPS_TWEEN_S = 1;
/** Time constant of the heading's turn: about 95% of a corner is done after three of these. */
export const HEADING_TAU_S = 0.15;

/**
 * The simulator's distance along the route, one frame later. It moves at the walking speed from
 * the last tick's position towards the next one, and never leaves that stretch: so the dot is
 * never behind the instructions, and never more than one tick ahead (also when the timer stalls).
 */
export function simAlong(shownM: number, tickM: number, mps: number, dtS: number): number {
  return Math.min(tickM + mps, Math.max(tickM, shownM + mps * dtS));
}

/** The point a fraction f (0 to 1) of the way from a to b. */
export function between(a: XY, b: XY, f: number): XY {
  const k = Math.max(0, Math.min(1, f));
  return [a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])];
}

/** Turn from one compass heading towards another the short way round, easing out. */
export function easeHeading(fromDeg: number, toDeg: number, dtS: number, tauS = HEADING_TAU_S): number {
  const diff = ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
  const next = Math.abs(diff) < 0.5 ? toDeg : fromDeg + diff * (1 - Math.exp(-dtS / tauS));
  return ((next % 360) + 360) % 360;
}
