import type { Aspect, BarrierType } from './schema';

// The fixed list of barrier types used by the audit form, the CSV template and the guide.
// Auditors record what they see and measure; whether it blocks or slows each group is
// decided later from data/profiles.json, so a corrected threshold never means re-auditing.
// Definitions are the team's own plain-language wording, not taken from a standard
// (see docs/OPEN_QUESTIONS.md).

/** Measurement columns in templates/audit.csv. */
export type MeasureField = 'gradient_pct' | 'clear_width_cm' | 'height_cm' | 'step_count' | 'length_m';

export interface BarrierTypeInfo {
  id: BarrierType;
  /** Short label for lists and buttons. */
  label: string;
  /** What counts, in words an auditor can apply on the spot. */
  definition: string;
  /** Measurements worth recording for this type (all optional). */
  record: readonly MeasureField[];
  /** What to note in free text. */
  noteHint?: string;
  /** What an auditor checks; links the type to the verified/estimated/unknown rule. */
  aspects: readonly Aspect[];
  /** A point (one GPS fix), a stretch (from → to), or either. */
  where: 'point' | 'stretch' | 'either';
  notesRequired: boolean;
}

export const BARRIER_TYPES: readonly BarrierTypeInfo[] = [
  {
    id: 'kerb_not_dropped',
    label: 'Kerb not dropped',
    definition: 'A kerb at a crossing or path end that is not lowered to road level.',
    record: ['height_cm'],
    noteHint: 'height_cm = kerb height from road to top of kerb.',
    aspects: ['kerb'],
    where: 'point',
    notesRequired: false,
  },
  {
    id: 'dropped_kerb_no_tactile',
    label: 'Dropped kerb, no tactile paving',
    definition: 'A lowered kerb with no raised tactile paving to warn that the road starts.',
    record: [],
    aspects: ['kerb', 'tactile'],
    where: 'point',
    notesRequired: false,
  },
  {
    id: 'steps_no_ramp',
    label: 'Steps with no ramp',
    definition: 'One or more steps with no ramp or lift on that route.',
    record: ['step_count'],
    noteHint: 'Handrail yes/no; tactile warning at top and bottom yes/no.',
    aspects: ['steps'],
    where: 'point',
    notesRequired: false,
  },
  {
    id: 'slope_steep',
    label: 'Steep slope',
    definition: 'A noticeably steep stretch of path.',
    record: ['gradient_pct', 'length_m'],
    noteHint: 'Measure the steepest part. Landings or rest spots yes/no.',
    aspects: ['slope'],
    where: 'stretch',
    notesRequired: false,
  },
  {
    id: 'broken_paving',
    label: 'Broken or uneven paving',
    definition: 'Cracked, lifted, missing or uneven paving, holes, or loose gravel.',
    record: ['length_m'],
    aspects: ['surface'],
    where: 'stretch',
    notesRequired: false,
  },
  {
    id: 'narrow_or_obstruction',
    label: 'Narrow path or obstruction',
    definition: 'The path is narrowed by its edges or by an object (bollard, bin, parked car, plant).',
    record: ['clear_width_cm'],
    noteHint: 'clear_width_cm = narrowest clear gap. Say what the object is.',
    aspects: ['width', 'obstruction'],
    where: 'point',
    notesRequired: false,
  },
  {
    id: 'head_height_obstruction',
    label: 'Head-height obstruction',
    definition: 'Something sticking out above the ground that a cane would miss (branch, sign, open window).',
    record: ['height_cm'],
    noteHint: 'height_cm = clear headroom from the ground to the lowest point of the object.',
    aspects: ['head_height'],
    where: 'point',
    notesRequired: false,
  },
  {
    id: 'signal_no_audible',
    label: 'Signal with no audible cue',
    definition: 'A signalled crossing with no sound or vibration telling you when to cross.',
    record: [],
    noteHint: 'Push button yes/no; locating tone only (helps find the pole) yes/no.',
    aspects: ['crossing_signal'],
    where: 'point',
    notesRequired: false,
  },
  {
    id: 'uncontrolled_crossing',
    label: 'Uncontrolled road crossing',
    definition: 'Crossing a road where vehicles drive, with no signal.',
    record: [],
    noteHint: 'Zebra markings yes/no; speed humps yes/no.',
    aspects: ['crossing_signal'],
    where: 'point',
    notesRequired: false,
  },
  {
    id: 'no_shoreline',
    label: 'No guiding edge',
    definition: 'An open area with no wall, kerb or grass edge to follow with a cane.',
    record: ['length_m'],
    aspects: ['shoreline'],
    where: 'stretch',
    notesRequired: false,
  },
  {
    id: 'tactile_missing_or_damaged',
    label: 'Tactile paving missing or damaged',
    definition: 'Tactile paving that is missing, worn or placed wrongly at a hazard (steps, crossing, platform edge).',
    record: [],
    noteHint: 'Which hazard; missing, worn or wrongly placed.',
    aspects: ['tactile'],
    where: 'point',
    notesRequired: false,
  },
  {
    id: 'closure',
    label: 'Construction or closure',
    definition: 'Construction, fencing or a locked gate blocking the path.',
    record: [],
    noteHint: 'Expected end date if posted; whether a signed diversion exists.',
    aspects: ['obstruction'],
    where: 'either',
    notesRequired: false,
  },
  {
    id: 'other',
    label: 'Other',
    definition: 'Anything else that blocks or slows someone. Describe it in notes.',
    record: [],
    aspects: [],
    where: 'either',
    notesRequired: true,
  },
];

const BY_ID = new Map(BARRIER_TYPES.map((t) => [t.id, t]));

export function barrierTypeInfo(id: BarrierType): BarrierTypeInfo {
  const t = BY_ID.get(id);
  if (!t) throw new Error(`unknown barrier type "${id}"`);
  return t;
}
