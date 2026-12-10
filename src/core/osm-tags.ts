import type { CrossingInfo, EdgeAttrs, EdgeKind, NodeAttrs } from './schema';
import { AudibleSignal, Kerb, Smoothness, TactilePaving, WheelchairTag } from './schema';

// Reads OSM tags into ButterflyNAV attributes. Facts only: deciding what is a barrier,
// and for whom, happens later from data/profiles.json. Tag meanings follow the OSM wiki
// pages read on 2026-12-10, listed in docs/DECISIONS.md.

export type Tags = Readonly<Record<string, string>>;

/** A tag value that was present but could not be read (reported, never silently dropped). */
export interface UnrecognisedTag {
  key: string;
  value: string;
}

const osm = <T>(value: T) => ({ value, source: 'osm' as const });

// ---------------------------------------------------------------- walkability

/** Walkable whatever their sidewalk tagging (campus roads are usually walked on directly). */
export const WALKABLE_HIGHWAYS: ReadonlySet<string> = new Set([
  'footway', 'path', 'pedestrian', 'steps', 'cycleway', 'living_street',
  'service', 'residential', 'unclassified', 'tertiary', 'tertiary_link', 'track',
]);
/** Walkable only with a sidewalk or explicit foot access. Motorways are never fetched. */
export const MAIN_ROAD_HIGHWAYS: ReadonlySet<string> = new Set([
  'primary', 'primary_link', 'secondary', 'secondary_link', 'trunk', 'trunk_link',
]);
const ROAD_HIGHWAYS = new Set([
  'service', 'residential', 'unclassified', 'tertiary', 'tertiary_link', 'living_street', ...MAIN_ROAD_HIGHWAYS,
]);

export type ExclusionReason =
  | 'indoor_out_of_scope'
  | 'not_walkable_highway'
  | 'foot_no'
  | 'access_no'
  | 'sidewalk_separate'
  | 'main_road_no_sidewalk';

export type Walkability = { walkable: true } | { walkable: false; reason: ExclusionReason };

const NO_ACCESS = new Set(['no', 'use_sidepath']);
const FOOT_ALLOWED = new Set(['yes', 'designated', 'permissive']);
const SIDEWALK_PRESENT = new Set(['both', 'left', 'right', 'yes', 'lane']);

/** True if the road's sidewalks are all mapped as separate footways (so the road itself is skipped). */
function sidewalksAllSeparate(tags: Tags): boolean {
  if (tags['sidewalk'] === 'separate' || tags['sidewalk:both'] === 'separate') return true;
  const left = tags['sidewalk:left'];
  const right = tags['sidewalk:right'];
  const sepOrNone = (v: string | undefined) => v === 'separate' || v === 'no';
  return (left === 'separate' || right === 'separate') && sepOrNone(left) && sepOrNone(right);
}

function hasSidewalk(tags: Tags): boolean {
  return (
    SIDEWALK_PRESENT.has(tags['sidewalk'] ?? '') ||
    ['sidewalk:both', 'sidewalk:left', 'sidewalk:right'].some((k) => SIDEWALK_PRESENT.has(tags[k] ?? ''))
  );
}

/**
 * Can a pedestrian use this way? foot=* overrides access=* (Key:access hierarchy).
 * access=private/permissive/customers/destination are kept: a campus is private land
 * whose students and staff are the intended users.
 * Indoor ways (highway=corridor, or any indoor=* other than "no") are out of scope for the
 * pilot: routes end at building entrances.
 */
export function walkability(tags: Tags): Walkability {
  const hw = tags['highway'] ?? '';
  const indoor = tags['indoor'];
  if (hw === 'corridor' || (indoor !== undefined && indoor !== 'no')) {
    return { walkable: false, reason: 'indoor_out_of_scope' };
  }
  const isMain = MAIN_ROAD_HIGHWAYS.has(hw);
  if (!WALKABLE_HIGHWAYS.has(hw) && !isMain) return { walkable: false, reason: 'not_walkable_highway' };

  const foot = tags['foot'];
  if (foot !== undefined && NO_ACCESS.has(foot)) return { walkable: false, reason: 'foot_no' };
  if (foot === undefined && NO_ACCESS.has(tags['access'] ?? '')) return { walkable: false, reason: 'access_no' };

  if (ROAD_HIGHWAYS.has(hw) && sidewalksAllSeparate(tags)) return { walkable: false, reason: 'sidewalk_separate' };
  if (isMain && !hasSidewalk(tags) && !FOOT_ALLOWED.has(foot ?? '')) {
    return { walkable: false, reason: 'main_road_no_sidewalk' };
  }
  return { walkable: true };
}

// ---------------------------------------------------------------- value parsers

const LENGTH_UNITS_M: Record<string, number> = { m: 1, cm: 0.01, mm: 0.001, km: 1000, mi: 1609.344, ft: 0.3048 };

/**
 * Key:width format: metres by default, or "<number> <unit>", or feet'inches" like 16'3".
 * Decimal comma ("0,6") is a documented error and is rejected. Returns undefined if unreadable.
 */
export function parseLengthM(raw: string): number | undefined {
  const s = raw.trim();
  const feet = /^(\d+(?:\.\d+)?)'(?:(\d+(?:\.\d+)?)")?$/.exec(s);
  if (feet) {
    const m = Number(feet[1]) * 0.3048 + Number(feet[2] ?? 0) * 0.0254;
    return m > 0 ? m : undefined;
  }
  const num = /^(\d+(?:\.\d+)?)\s*(m|cm|mm|km|mi|ft)?$/.exec(s);
  if (!num) return undefined;
  const m = Number(num[1]) * LENGTH_UNITS_M[num[2] ?? 'm']!;
  return m > 0 ? m : undefined;
}

export type InclineReading = { kind: 'pct'; pct: number } | { kind: 'direction'; dir: 'up' | 'down' } | undefined;

/**
 * Key:incline: "15%", "-8 %", "10°" (converted with tan), or "up"/"down" (direction only).
 * Positive = uphill in the way's drawing direction. "yes" and bare numbers are invalid.
 */
export function parseIncline(raw: string): InclineReading {
  const s = raw.trim();
  if (s === 'up' || s === 'down') return { kind: 'direction', dir: s };
  const pct = /^([+-]?\d+(?:\.\d+)?)\s*%$/.exec(s);
  if (pct) return { kind: 'pct', pct: Number(pct[1]) };
  const deg = /^([+-]?\d+(?:\.\d+)?)\s*°$/.exec(s);
  if (deg) {
    const d = Number(deg[1]);
    if (Math.abs(d) >= 90) return undefined;
    return { kind: 'pct', pct: Math.tan((d * Math.PI) / 180) * 100 };
  }
  return undefined;
}

function parseYesNo(raw: string): boolean | undefined {
  if (raw === 'yes') return true;
  if (raw === 'no') return false;
  return undefined;
}

// ---------------------------------------------------------------- crossings

const DEPRECATED_UNSIGNALLED = new Set(['uncontrolled', 'marked', 'unmarked', 'zebra']);

/**
 * Crossing information from current tags (crossing:signals, crossing:markings) with the
 * deprecated crossing=traffic_signals|uncontrolled|marked|unmarked|zebra values mapped across.
 * Returns undefined if the element is not a crossing.
 */
export function crossingInfo(tags: Tags, element: 'node' | 'way'): CrossingInfo | undefined {
  const c = tags['crossing'];
  const tagged = c !== undefined && c !== 'separate';
  const isCrossing =
    element === 'node'
      ? tags['highway'] === 'crossing' || tagged
      : tags['footway'] === 'crossing' || tags['cycleway'] === 'crossing' || tags['path'] === 'crossing' || tagged;
  if (!isCrossing) return undefined;
  if (c === 'no') return { kind: 'no' };

  const kind = c === 'informal' ? 'informal' : 'crossing';
  let signals: boolean | undefined = parseYesNo(tags['crossing:signals'] ?? '');
  if (signals === undefined) {
    if (c === 'traffic_signals') signals = true;
    else if ((c !== undefined && DEPRECATED_UNSIGNALLED.has(c)) || kind === 'informal') signals = false;
  }
  let markings: string | undefined = tags['crossing:markings'];
  if (markings === undefined) {
    if (c === 'zebra') markings = 'zebra';
    else if (c === 'marked' || c === 'uncontrolled') markings = 'yes';
    else if (c === 'unmarked' || kind === 'informal') markings = 'no';
  }
  return { kind, ...(signals !== undefined && { signals }), ...(markings !== undefined && { markings }) };
}

// ---------------------------------------------------------------- attributes

function readEnum<T extends string>(
  tags: Tags,
  key: string,
  allowed: { safeParse(v: unknown): { success: boolean; data?: T } },
  issues: UnrecognisedTag[],
): T | undefined {
  const raw = tags[key];
  if (raw === undefined) return undefined;
  const r = allowed.safeParse(raw);
  if (r.success) return r.data;
  issues.push({ key, value: raw });
  return undefined;
}

function readLength(tags: Tags, keys: readonly string[], issues: UnrecognisedTag[]): number | undefined {
  for (const key of keys) {
    const raw = tags[key];
    if (raw === undefined) continue;
    const m = parseLengthM(raw);
    if (m === undefined) issues.push({ key, value: raw });
    return m;
  }
  return undefined;
}

export function edgeKind(tags: Tags): EdgeKind {
  const hw = tags['highway'] ?? '';
  if (hw === 'steps') return 'steps';
  const crossing = crossingInfo(tags, 'way');
  if (crossing && crossing.kind !== 'no') return 'crossing';
  if (hw === 'footway') return 'footway';
  if (hw === 'path' || hw === 'cycleway' || hw === 'track') return 'path';
  if (hw === 'pedestrian' || hw === 'living_street') return 'pedestrian';
  if (hw === 'service') return 'service_road';
  if (ROAD_HIGHWAYS.has(hw)) return 'road';
  return 'other';
}

export function wayAttrs(tags: Tags): { attrs: EdgeAttrs; unrecognised: UnrecognisedTag[] } {
  const issues: UnrecognisedTag[] = [];
  const attrs: EdgeAttrs = {};

  const surface = tags['surface']?.trim();
  if (surface) attrs.surface = osm(surface);

  const smoothness = readEnum(tags, 'smoothness', Smoothness, issues);
  if (smoothness) attrs.smoothness = osm(smoothness);

  const width = readLength(tags, ['width', 'est_width'], issues);
  if (width !== undefined) attrs.widthM = osm(width);

  const rawIncline = tags['incline'];
  if (rawIncline !== undefined) {
    const inc = parseIncline(rawIncline);
    if (inc?.kind === 'pct') attrs.inclinePct = osm(inc.pct);
    else if (inc === undefined) issues.push({ key: 'incline', value: rawIncline });
    // up/down give direction only; kept in osmTags, no gradient to store.
  }

  const wheelchair = readEnum(tags, 'wheelchair', WheelchairTag, issues);
  if (wheelchair) attrs.wheelchair = osm(wheelchair);

  const tactile = readEnum(tags, 'tactile_paving', TactilePaving, issues);
  if (tactile) attrs.tactilePaving = osm(tactile);

  const crossing = crossingInfo(tags, 'way');
  if (crossing) attrs.crossing = osm(crossing);

  const sound = readEnum(tags, 'traffic_signals:sound', AudibleSignal, issues);
  if (sound) attrs.audibleSignal = osm(sound);

  if (tags['highway'] === 'steps') {
    // ramp=separate: the ramp is its own way in the graph, so these steps themselves have none.
    const ramp = tags['ramp'];
    if (ramp === 'yes') attrs.ramp = osm(true);
    else if (ramp === 'no' || ramp === 'separate') attrs.ramp = osm(false);
    else if (ramp !== undefined) issues.push({ key: 'ramp', value: ramp });

    const rampWc = tags['ramp:wheelchair'];
    if (rampWc !== undefined) {
      const v = parseYesNo(rampWc);
      if (v === undefined) issues.push({ key: 'ramp:wheelchair', value: rampWc });
      else attrs.rampWheelchair = osm(v);
    }

    const sides = ['handrail', 'handrail:left', 'handrail:right', 'handrail:center'].map((k) => tags[k]);
    if (sides.some((v) => v === 'yes')) attrs.handrail = osm(true);
    else if (tags['handrail'] === 'no') attrs.handrail = osm(false);

    const steps = tags['step_count'];
    if (steps !== undefined) {
      const n = Number(steps);
      if (Number.isInteger(n) && n > 0) attrs.stepCount = osm(n);
      else issues.push({ key: 'step_count', value: steps });
    }
  }
  return { attrs, unrecognised: issues };
}

export function nodeAttrs(tags: Tags): { attrs: NodeAttrs; unrecognised: UnrecognisedTag[] } {
  const issues: UnrecognisedTag[] = [];
  const attrs: NodeAttrs = {};

  const kerb = readEnum(tags, 'kerb', Kerb, issues);
  if (kerb) attrs.kerb = osm(kerb);

  const height = readLength(tags, ['kerb:height'], issues);
  if (height !== undefined) attrs.kerbHeightM = osm(height);

  const tactile = readEnum(tags, 'tactile_paving', TactilePaving, issues);
  if (tactile) attrs.tactilePaving = osm(tactile);

  const crossing = crossingInfo(tags, 'node');
  if (crossing) attrs.crossing = osm(crossing);

  const sound = readEnum(tags, 'traffic_signals:sound', AudibleSignal, issues);
  if (sound) attrs.audibleSignal = osm(sound);

  const barrier = tags['barrier']?.trim();
  if (barrier) attrs.barrier = osm(barrier);

  return { attrs, unrecognised: issues };
}

export function nodeKind(tags: Tags): 'junction' | 'entrance' | 'crossing_point' {
  if (crossingInfo(tags, 'node')) return 'crossing_point';
  if (tags['entrance'] !== undefined) return 'entrance';
  return 'junction';
}

const SPLIT_KEYS = [
  'kerb', 'kerb:height', 'barrier', 'crossing', 'crossing:signals', 'crossing:markings',
  'tactile_paving', 'traffic_signals:sound', 'entrance',
];
const SPLIT_HIGHWAYS = new Set(['crossing', 'traffic_signals', 'elevator']);

/** Nodes that must become graph nodes even mid-way, so point barriers get their own nodeId. */
export function isSplitNode(tags: Tags | undefined): boolean {
  if (!tags) return false;
  return SPLIT_KEYS.some((k) => tags[k] !== undefined) || SPLIT_HIGHWAYS.has(tags['highway'] ?? '');
}
