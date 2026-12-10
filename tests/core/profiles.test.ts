import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { combineCost, costTerm, effectFor, fixFor, loadProfiles, resolveEffects, type Profiles } from '../../src/core/profiles';
import { BarrierType, type Effect, type ProfileId } from '../../src/core/schema';

const readJson = (f: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, '../../data', f), 'utf8'));
const configJson = readJson('profiles.json') as Record<string, unknown>;
const costsJson = readJson('unit-costs.json') as { costs: Record<string, unknown>[] };

function load(cfg: unknown = configJson, costs: unknown = costsJson): Profiles {
  const r = loadProfiles(cfg, costs);
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.profiles;
}
const P = load();
const clone = <T>(x: T): T => structuredClone(x);
const B: Effect = { kind: 'block' };
const N: Effect = { kind: 'none' };
const pen = (level: 'low' | 'medium' | 'high'): Effect => ({ kind: 'penalty', level });

describe('loadProfiles', () => {
  it('accepts the shipped data/profiles.json and data/unit-costs.json', () => {
    expect(loadProfiles(configJson, costsJson)).toMatchObject({ ok: true });
  });

  it('refuses a config missing a barrier type', () => {
    const cfg = clone(configJson) as { effects: Record<string, unknown> };
    delete cfg.effects['closure'];
    const r = loadProfiles(cfg, costsJson);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toContain('closure');
  });

  it('refuses a profile listed twice or not at all', () => {
    const cfg = clone(configJson) as { profiles: { id: string }[] };
    cfg.profiles[1]!.id = 'wheelchair';
    const r = loadProfiles(cfg, costsJson);
    expect(r.ok ? [] : r.errors).toEqual([
      'profile "wheelchair" must be listed exactly once (found 2)',
      'profile "blv" must be listed exactly once (found 0)',
    ]);
  });

  it('refuses a default fix pointing at an unknown cost key', () => {
    const cfg = clone(configJson) as { defaultFix: Record<string, { unitCostKey: string }> };
    cfg.defaultFix['steps_no_ramp']!.unitCostKey = 'rammp';
    const r = loadProfiles(cfg, costsJson);
    expect(r.ok ? [] : r.errors).toEqual(['defaultFix.steps_no_ramp: no unit cost with key "rammp"']);
  });

  it('refuses a max ramp gradient that is not below the block gradient', () => {
    const cfg = clone(configJson) as { thresholds: { maxRampGradientPct: { value: number } } };
    cfg.thresholds.maxRampGradientPct.value = 12;
    const r = loadProfiles(cfg, costsJson);
    expect(r.ok ? [] : r.errors).toEqual(['thresholds: maxRampGradientPct must be below blockGradientPct']);
  });

  it('refuses duplicate cost keys', () => {
    const costs = clone(costsJson);
    costs.costs.push(clone(costs.costs[0]!));
    const r = loadProfiles(configJson, costs);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toContain('duplicate cost key "dropped_kerb"');
  });
});

describe('the effect matrix (defaults, before any measurement)', () => {
  // The approved table, cell by cell. A change to data/profiles.json must change this too.
  const expected: Record<BarrierType, Record<ProfileId, Effect>> = {
    kerb_not_dropped: { wheelchair: B, blv: N },
    dropped_kerb_no_tactile: { wheelchair: N, blv: pen('medium') },
    steps_no_ramp: { wheelchair: B, blv: pen('low') },
    slope_steep: { wheelchair: pen('medium'), blv: N },
    broken_paving: { wheelchair: pen('medium'), blv: pen('medium') },
    narrow_or_obstruction: { wheelchair: B, blv: pen('medium') },
    head_height_obstruction: { wheelchair: N, blv: pen('high') },
    signal_no_audible: { wheelchair: N, blv: pen('high') },
    uncontrolled_crossing: { wheelchair: pen('medium'), blv: pen('high') },
    no_shoreline: { wheelchair: N, blv: pen('medium') },
    tactile_missing_or_damaged: { wheelchair: N, blv: pen('medium') },
    closure: { wheelchair: B, blv: B },
    other: { wheelchair: N, blv: N },
  };
  it.each(BarrierType.options)('%s', (type) => {
    expect(resolveEffects(type, {}, P.config)).toEqual({ affects: expected[type], overridden: false });
  });

  it('every cell has a note saying where it came from', () => {
    for (const row of Object.values(P.config.effects)) for (const cell of Object.values(row)) expect(cell.note.length).toBeGreaterThan(10);
  });
});

describe('effectFor: rules that use measurements', () => {
  const slope = P.config.effects.slope_steep.wheelchair;
  it.each([
    [undefined, pen('medium')],
    [0, N],
    [8.32, N],
    [8.33, pen('medium')], // exactly the maximum ramp gradient: over the limit
    [11.99, pen('medium')],
    [12, B], // exactly the block gradient: blocks
    [-12, B], // downhill counts the same
    [-5, N],
  ])('gradient %s %% → %j', (g, effect) => {
    expect(effectFor(slope, g === undefined ? {} : { gradientPct: g }, P.config)).toEqual(effect);
  });

  it.each([
    [undefined, B],
    [89, B],
    [89.9, B],
    [90, N], // exactly the minimum clear width: passes
    [150, N],
  ])('clear width %s cm → wheelchair %j', (w, effect) => {
    expect(effectFor(P.config.effects.narrow_or_obstruction.wheelchair, w === undefined ? {} : { clearWidthCm: w }, P.config)).toEqual(
      effect,
    );
  });

  it('blind or low vision keeps the collision penalty however wide the path is', () => {
    expect(effectFor(P.config.effects.narrow_or_obstruction.blv, { clearWidthCm: 300 }, P.config)).toEqual(pen('medium'));
  });

  it('steps for BLV: none only when handrail and tactile warning are both known present', () => {
    const cell = P.config.effects.steps_no_ramp.blv;
    expect(effectFor(cell, { handrail: true, tactileWarning: true }, P.config)).toEqual(N);
    expect(effectFor(cell, { handrail: true }, P.config)).toEqual(pen('low'));
    expect(effectFor(cell, { handrail: true, tactileWarning: false }, P.config)).toEqual(pen('low'));
    expect(effectFor(cell, {}, P.config)).toEqual(pen('low'));
  });

  it('a per-record override wins over the matrix and is reported', () => {
    expect(resolveEffects('other', {}, P.config, { wheelchair: B })).toEqual({ affects: { wheelchair: B, blv: N }, overridden: true });
  });
});

describe('cost terms: point barriers add metres, stretch barriers multiply', () => {
  const t = (e: Effect, where: 'point' | 'stretch') => costTerm(e, where, P.config);

  it('maps each level to its configured numbers', () => {
    expect(t(pen('low'), 'point')).toEqual({ kind: 'add', metres: 25 });
    expect(t(pen('medium'), 'point')).toEqual({ kind: 'add', metres: 75 });
    expect(t(pen('high'), 'point')).toEqual({ kind: 'add', metres: 200 });
    expect(t(pen('low'), 'stretch')).toEqual({ kind: 'multiply', factor: 1.25 });
    expect(t(pen('medium'), 'stretch')).toEqual({ kind: 'multiply', factor: 2 });
    expect(t(pen('high'), 'stretch')).toEqual({ kind: 'multiply', factor: 3 });
    expect(t(B, 'point')).toEqual({ kind: 'block' });
    expect(t(N, 'stretch')).toEqual({ kind: 'none' });
  });

  it('worked by hand', () => {
    // 5 m edge, medium kerb point: 5 + 75 = 80. Under ×3 it would have been only 15.
    expect(combineCost(5, [t(pen('medium'), 'point')])).toBe(80);
    // 40 m edge, medium broken paving stretch: 40 × 2 = 80.
    expect(combineCost(40, [t(pen('medium'), 'stretch')])).toBe(80);
    // 100 m edge with a low stretch and a high point: 100 × 1.25 + 200 = 325.
    expect(combineCost(100, [t(pen('low'), 'stretch'), t(pen('high'), 'point')])).toBe(325);
    expect(combineCost(100, [t(N, 'point')])).toBe(100);
    expect(combineCost(100, [t(pen('low'), 'point'), t(B, 'stretch')])).toBe(Infinity);
  });

  it('penalty size decides whether a trip counts as passable (cost ≤ detourRatio × baseline)', () => {
    // A 300 m trip whose only route has one point barrier: the limit is 1.5 × 300 = 450.
    const limit = P.config.thresholds.detourRatio.value * 300;
    expect(combineCost(300, [t(pen('medium'), 'point')])).toBe(375); // passable
    expect(combineCost(300, [t(pen('high'), 'point')])).toBe(500); // counts as blocked
    expect(375 <= limit && 500 > limit).toBe(true);
  });
});

describe('fixFor', () => {
  it('an "each" fix costs one unit', () => {
    expect(fixFor('kerb_not_dropped', P)).toEqual({
      description: 'Dropped kerb with tactile paving',
      unitCostKey: 'dropped_kerb',
      unit: 'each',
      quantity: 1,
      quantityAssumed: false,
      costAED: 6000,
      costSource: expect.stringContaining('placeholder: unsourced'),
    });
  });

  it('a per-metre fix uses the measured length, then the end-to-end distance, else assumes 1', () => {
    expect(fixFor('no_shoreline', P, { measuredLengthM: 12, endToEndM: 30 })).toMatchObject({ quantity: 12, quantityAssumed: false });
    expect(fixFor('no_shoreline', P, { endToEndM: 30 })).toMatchObject({ quantity: 30, quantityAssumed: false });
    expect(fixFor('no_shoreline', P)).toMatchObject({ quantity: 1, quantityAssumed: true });
  });

  it('a fix with no known cost keeps costAED null ("needs a cost"), whatever the quantity', () => {
    expect(fixFor('no_shoreline', P, { measuredLengthM: 12 })).toMatchObject({ costAED: null, costSource: 'needs a cost' });
    expect(fixFor('signal_no_audible', P)).toMatchObject({ costAED: null });
  });

  it('a per-metre price is multiplied by the quantity and rounded to whole dirhams', () => {
    const costs = clone(costsJson);
    costs.costs.find((c) => c['key'] === 'shoreline_guide')!['costAED'] = 100.4;
    expect(fixFor('no_shoreline', load(configJson, costs), { measuredLengthM: 12.5 })).toMatchObject({ costAED: 1255 });
  });

  it('a closure has no capital fix', () => {
    expect(fixFor('closure', P)).toBeNull();
  });
});

describe('honesty guard on the shipped data files', () => {
  it('every unit cost with a number is labelled a placeholder; every missing one says "needs a cost"', () => {
    for (const c of P.costs.values()) {
      if (c.costAED === null) expect(c.source).toBe('needs a cost');
      else expect(c.source).toMatch(/^placeholder: unsourced/);
    }
  });

  it('data/sources.md lists every unit cost key', () => {
    const sources = readFileSync(join(import.meta.dirname, '../../data/sources.md'), 'utf8');
    for (const key of P.costs.keys()) expect(sources).toContain(`| ${key} |`);
  });

  it('every threshold and penalty level is labelled a placeholder until data/sources.md has a source', () => {
    const sources = [
      ...Object.values(P.config.thresholds).map((t) => t.source),
      ...Object.values(P.config.penaltyLevels).map((l) => l.source),
      P.config.unknownPenalty.source,
    ];
    for (const s of sources) expect(s).toMatch(/^placeholder: unsourced/);
  });
});
