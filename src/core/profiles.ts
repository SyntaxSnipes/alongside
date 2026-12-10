import {
  ProfileId,
  ProfilesConfig,
  UnitCostsFile,
  formatZodError,
  type BarrierType,
  type Effect,
  type EffectEntry,
  type FixUnit,
  type UnitCost,
} from './schema';

// Turns facts about a barrier into a per-group effect, a fix and a cost, using
// data/profiles.json and data/unit-costs.json. Every number comes from those files;
// nothing here is a threshold or a price.

/** Validated config plus a cost lookup. */
export interface Profiles {
  config: ProfilesConfig;
  costs: ReadonlyMap<string, UnitCost>;
}

export type LoadResult = { ok: true; profiles: Profiles } | { ok: false; errors: string[] };

/**
 * Validates both files and the links between them: each profile listed exactly once,
 * every default fix pointing at a known cost key, and maxRamp < block gradient.
 */
export function loadProfiles(configJson: unknown, costsJson: unknown): LoadResult {
  const errors: string[] = [];
  const cfg = ProfilesConfig.safeParse(configJson);
  if (!cfg.success) errors.push(`profiles config:\n${formatZodError(cfg.error)}`);
  const costs = UnitCostsFile.safeParse(costsJson);
  if (!costs.success) errors.push(`unit costs:\n${formatZodError(costs.error)}`);
  if (!cfg.success || !costs.success) return { ok: false, errors };

  const config = cfg.data;
  const costMap = new Map(costs.data.costs.map((c) => [c.key, c]));

  for (const id of ProfileId.options) {
    const n = config.profiles.filter((p) => p.id === id).length;
    if (n !== 1) errors.push(`profile "${id}" must be listed exactly once (found ${n})`);
  }
  for (const [type, fix] of Object.entries(config.defaultFix)) {
    if (fix && !costMap.has(fix.unitCostKey)) {
      errors.push(`defaultFix.${type}: no unit cost with key "${fix.unitCostKey}"`);
    }
  }
  const t = config.thresholds;
  if (!(t.maxRampGradientPct.value < t.blockGradientPct.value)) {
    errors.push('thresholds: maxRampGradientPct must be below blockGradientPct');
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, profiles: { config, costs: costMap } };
}

/** What is known at the barrier, from an audit measurement or OSM tags. Missing = unknown. */
export interface EffectFacts {
  /** Signed or unsigned; the rule uses the absolute value. */
  gradientPct?: number;
  clearWidthCm?: number;
  handrail?: boolean;
  tactileWarning?: boolean;
}

function plain(entry: EffectEntry): Effect {
  return entry.kind === 'penalty' ? { kind: 'penalty', level: entry.level } : { kind: entry.kind };
}

/** One matrix cell, refined by its rule when the needed fact is known. */
export function effectFor(entry: EffectEntry, facts: EffectFacts, config: ProfilesConfig): Effect {
  const t = config.thresholds;
  switch (entry.rule) {
    case 'gradient': {
      if (facts.gradientPct === undefined) return plain(entry);
      const g = Math.abs(facts.gradientPct);
      if (g < t.maxRampGradientPct.value) return { kind: 'none' };
      if (g >= t.blockGradientPct.value) return { kind: 'block' };
      return plain(entry);
    }
    case 'clear_width':
      if (facts.clearWidthCm !== undefined && facts.clearWidthCm >= t.minClearWidthCm.value) return { kind: 'none' };
      return plain(entry);
    case 'handrail_and_tactile':
      if (facts.handrail === true && facts.tactileWarning === true) return { kind: 'none' };
      return plain(entry);
    case undefined:
      return plain(entry);
  }
}

export interface ResolvedEffects {
  affects: Record<ProfileId, Effect>;
  /** True when at least one group's effect came from a per-record override. */
  overridden: boolean;
}

/** Effects for every group: override first, then the matrix cell and its rule. */
export function resolveEffects(
  type: BarrierType,
  facts: EffectFacts,
  config: ProfilesConfig,
  override?: Partial<Record<ProfileId, Effect>>,
): ResolvedEffects {
  const row = config.effects[type];
  let overridden = false;
  const affects = {} as Record<ProfileId, Effect>;
  for (const id of ProfileId.options) {
    const o = override?.[id];
    if (o) overridden = true;
    affects[id] = o ?? effectFor(row[id], facts, config);
  }
  return { affects, overridden };
}

// ------------------------------------------------------------------ routing cost terms

/** How one barrier changes the cost of using its edge or node, for one group. */
export type CostTerm =
  | { kind: 'none' }
  | { kind: 'block' }
  /** Point barrier: fixed metres added once. */
  | { kind: 'add'; metres: number }
  /** Stretch barrier: edge length multiplied. */
  | { kind: 'multiply'; factor: number };

export function costTerm(effect: Effect, where: 'point' | 'stretch', config: ProfilesConfig): CostTerm {
  if (effect.kind !== 'penalty') return { kind: effect.kind };
  const level = config.penaltyLevels[effect.level];
  return where === 'point' ? { kind: 'add', metres: level.addM } : { kind: 'multiply', factor: level.multiplier };
}

/**
 * Cost of walking an edge: length × every multiplier + every added amount.
 * Infinity when any term blocks. Example: a 5 m edge with a medium point penalty
 * (75 m) costs 80; a 40 m edge with a medium stretch penalty (×2) costs 80.
 */
export function combineCost(lengthM: number, terms: readonly CostTerm[]): number {
  let factor = 1;
  let added = 0;
  for (const t of terms) {
    if (t.kind === 'block') return Infinity;
    if (t.kind === 'multiply') factor *= t.factor;
    if (t.kind === 'add') added += t.metres;
  }
  return lengthM * factor + added;
}

// ------------------------------------------------------------------ fixes and costs

export interface FixQuantityFacts {
  /** Measured length of the barrier, if recorded. */
  measuredLengthM?: number;
  /** Straight-line distance between the recorded ends of a stretch. */
  endToEndM?: number;
}

export interface Fix {
  description: string;
  unitCostKey: string;
  unit: FixUnit;
  quantity: number;
  quantityAssumed: boolean;
  costAED: number | null;
  costSource: string;
}

function quantityFor(unit: FixUnit, facts: FixQuantityFacts): { quantity: number; assumed: boolean } {
  if (unit === 'each' || unit === 'lump_sum') return { quantity: 1, assumed: false };
  if (unit === 'm') {
    const len = facts.measuredLengthM ?? facts.endToEndM;
    if (len !== undefined && len > 0) return { quantity: len, assumed: false };
  }
  // m2 (no area is ever recorded) or an unmeasured length.
  return { quantity: 1, assumed: true };
}

/** The default fix for a barrier type, or null when it has no capital fix (closure). */
export function fixFor(type: BarrierType, profiles: Profiles, facts: FixQuantityFacts = {}): Fix | null {
  const def = profiles.config.defaultFix[type];
  if (!def) return null;
  const cost = profiles.costs.get(def.unitCostKey);
  if (!cost) throw new Error(`no unit cost "${def.unitCostKey}" (loadProfiles should have caught this)`);
  const { quantity, assumed } = quantityFor(cost.unit, facts);
  return {
    description: def.description,
    unitCostKey: def.unitCostKey,
    unit: cost.unit,
    quantity,
    quantityAssumed: assumed,
    costAED: cost.costAED === null ? null : Math.round(cost.costAED * quantity),
    costSource: cost.source,
  };
}
