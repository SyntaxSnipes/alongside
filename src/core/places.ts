import type { CoordConfidence, Place, StepFreeEntrance } from './schema';

// Place helpers shared by build-pack and the pages: what an entrance's step-free status means
// for the figures, and which place locations still need checking on campus.

/**
 * What the figures use. Only the team's own check decides: a university claim ("reported")
 * counts as not known, the same as "unknown" (approved 2026-12-10).
 */
export function accessibleFromStepFree(s: StepFreeEntrance): boolean | null {
  if (s === 'verified') return true;
  if (s === 'not_step_free') return false;
  return null;
}

/** The status shown for an entrance whose pack has no stepFreeEntrance (older packs, the sample). */
export function stepFreeOf(e: Place['entrances'][number]): StepFreeEntrance {
  if (e.stepFreeEntrance) return e.stepFreeEntrance;
  if (e.accessibleEntrance === true) return 'verified';
  if (e.accessibleEntrance === false) return 'not_step_free';
  return 'unknown';
}

export const STEP_FREE_WORDS: Record<StepFreeEntrance, string> = {
  unknown: 'step-free entrance not known',
  reported: 'step-free entrance reported by the university, not checked by the team',
  verified: 'step-free entrance checked by the team',
  not_step_free: 'entrance has a step (checked by the team)',
};

/**
 * One status for a whole place, from all its entrances: checked step-free if any entrance is,
 * else reported if any is, else "has a step" only when every entrance has one, else not known.
 */
export function placeStepFree(p: Pick<Place, 'entrances'>): StepFreeEntrance {
  const s = p.entrances.map(stepFreeOf);
  if (s.includes('verified')) return 'verified';
  if (s.includes('reported')) return 'reported';
  if (s.length > 0 && s.every((x) => x === 'not_step_free')) return 'not_step_free';
  return 'unknown';
}

/** Short wording for pills and search results. */
export const STEP_FREE_SHORT: Record<StepFreeEntrance, string> = {
  verified: 'Step-free entrance, checked',
  reported: 'Step-free entrance reported, not checked',
  not_step_free: 'Entrance has a step',
  unknown: 'Step-free entrance not known',
};

/** Locations assigned or estimated at a desk: show "Location to confirm" until the team checks them. */
const TO_CONFIRM: ReadonlySet<CoordConfidence> = new Set(['osm_node_assigned', 'osm_building_no_door', 'approx_20m', 'approx_30m', 'approx_40m', 'unverified_100m']);

export function locationToConfirm(p: Pick<Place, 'coordConfidence'>): boolean {
  return p.coordConfidence !== undefined && TO_CONFIRM.has(p.coordConfidence);
}

/** A guess (±100 m): shown loudly, because routes to and from it may be wrong. */
export function locationIsGuess(p: Pick<Place, 'coordConfidence'>): boolean {
  return p.coordConfidence === 'unverified_100m';
}

export const COORD_CONFIDENCE_WORDS: Record<CoordConfidence, string> = {
  osm_node: 'exact OpenStreetMap point',
  osm_indoor: 'OpenStreetMap indoor room, door within about 10 m',
  osm_node_assigned: 'OpenStreetMap entrance point; which building it belongs to was worked out from the campus map',
  osm_building_no_door: 'on the right OpenStreetMap building, but its door is not mapped: the route may reach the wrong side of the building',
  approx_20m: 'estimated, within about 20 m',
  approx_30m: 'estimated, within about 30 m',
  approx_40m: 'estimated, within about 40 m',
  unverified_100m: 'a guess (could be 100 m out): must be checked on campus',
};
