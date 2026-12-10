import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildMetricsContext, fixCandidates, fixImpact, type MetricsContext } from '../../src/core/metrics';
import { BLOCK, NONE, bar, edgeOf, node, pen, placeOf, randomSite as randomSiteWith, rng } from './helpers/random-site';
import { loadProfiles } from '../../src/core/profiles';
import { bruteForceBest, gainEvaluator, rankFixes, unlockCurve } from '../../src/core/rank';
import { buildCostModel, withFixes } from '../../src/core/route';
import type { Effect } from '../../src/core/schema';

const readJson = (p: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, '../..', p), 'utf8'));
const loaded = loadProfiles(readJson('data/profiles.json'), readJson('data/unit-costs.json'));
if (!loaded.ok) throw new Error(loaded.errors.join('\n'));
const config = loaded.profiles.config;


/**
 * Separate corridors P_i —100 m— Q_i, one trip t_i from P_i to Q_i with the given weight, and
 * barriers on corridor edges. A fix only matters to its own corridor, so gains are easy to work out.
 */
function corridors(spec: { weight: number; barriers: [string, Effect, Effect, number][] }[]): MetricsContext {
  const nodes = spec.flatMap((_, i) => [node(`P${i}`), node(`Q${i}`)]);
  const edges = spec.map((_, i) => edgeOf(`e${i}`, `P${i}`, `Q${i}`, 100));
  const places = spec.flatMap((_, i) => [placeOf(`p${i}`, [[`P${i}`, true]]), placeOf(`q${i}`, [[`Q${i}`, true]])]);
  const trips = spec.map((c, i) => ({ id: `t${i}`, from: `p${i}`, to: `q${i}`, weight: c.weight }));
  const barriers = spec.flatMap((c, i) =>
    c.barriers.map(([id, wc, blv, cost]) => bar(id, { kind: 'edge_point', edgeId: `e${i}`, t: 0.5 }, wc, blv, cost)),
  );
  return buildMetricsContext({ nodes, edges, barriers, checks: [], places, trips, tripSets: [], config });
}

describe('greedy ranking on hand-built corridors', () => {
  it('ranks by trips unlocked per dirham and stays within the budget', () => {
    // a: 3 trips for 6,000 (0.0005/AED); b: 4 for 10,000 (0.0004); c: 1 for 5,000 (0.0002).
    const ctx = corridors([
      { weight: 3, barriers: [['a', BLOCK, NONE, 6000]] },
      { weight: 4, barriers: [['b', BLOCK, NONE, 10000]] },
      { weight: 1, barriers: [['c', BLOCK, NONE, 5000]] },
    ]);
    const r = rankFixes(ctx, { budgetAED: 12000 });
    expect(r.plan.map((s) => [s.barrierIds, s.costAED, s.unlocked, s.cumulativeCostAED])).toEqual([
      [['a'], 6000, 3, 6000],
      [['c'], 5000, 1, 11000], // b no longer fits in the 6,000 left
    ]);
    expect(r.spentAED).toBe(11000);
    expect(r.unlocked).toEqual({ optimistic: 4, pessimistic: 4 });
    expect(r.more.map((s) => [s.barrierIds, s.withinBudget])).toEqual([[['b'], false]]);
    expect(r.blockedToday.optimistic).toBe(8); // 3 + 4 + 1, wheelchair only
    expect(r.plan[0]).toMatchObject({ perAED: 3 / 6000, per10kAED: 5, helpsBoth: false, viaPairCheck: false });
  });

  it('greedy can miss the best plan: the gap is reported, not hidden', () => {
    // Budget 10,000: greedy takes a (3 trips, best ratio) and then nothing fits; b alone gives 4.
    const ctx = corridors([
      { weight: 3, barriers: [['a', BLOCK, NONE, 6000]] },
      { weight: 4, barriers: [['b', BLOCK, NONE, 10000]] },
    ]);
    expect(rankFixes(ctx, { budgetAED: 10000 }).unlocked.optimistic).toBe(3);
    expect(bruteForceBest(ctx, { budgetAED: 10000 })).toEqual({ barrierIds: ['b'], unlocked: 4, costAED: 10000, subsetsChecked: 2 });
  });

  it('pair check: two fixes that only help together are taken as one step', () => {
    const ctx = corridors([{ weight: 1, barriers: [['x', BLOCK, NONE, 3000], ['y', BLOCK, NONE, 4000]] }]);
    const r = rankFixes(ctx, { budgetAED: 10000 });
    expect(r.plan.map((s) => [s.barrierIds, s.costAED, s.unlocked, s.viaPairCheck])).toEqual([[['x', 'y'], 7000, 1, true]]);
  });

  it('a fix for both groups counts both, shows the gain per group, and is flagged', () => {
    // both: 2 (wheelchair + BLV trip) for 5,000 = 0.0004/AED; wc: 1 for 2,000 = 0.0005/AED.
    const ctx = corridors([
      { weight: 1, barriers: [['both', BLOCK, BLOCK, 5000]] },
      { weight: 1, barriers: [['wc', BLOCK, NONE, 2000]] },
    ]);
    const r = rankFixes(ctx, { budgetAED: 100000 });
    expect(r.plan.map((s) => [s.barrierIds[0], s.unlocked, s.helpsBoth])).toEqual([
      ['wc', 1, false],
      ['both', 2, true],
    ]);
    expect(r.plan[1]!.byProfile.wheelchair.unlocked).toEqual(['t0']);
    expect(r.plan[1]!.byProfile.blv.unlocked).toEqual(['t0']);
  });

  it('on a tie in gain per dirham, the bigger gain goes first', () => {
    // small: 1 for 2,000; big: 2 for 4,000: same ratio.
    const ctx = corridors([
      { weight: 1, barriers: [['small', BLOCK, NONE, 2000]] },
      { weight: 2, barriers: [['big', BLOCK, NONE, 4000]] },
    ]);
    expect(rankFixes(ctx, { budgetAED: 100000 }).plan.map((s) => s.barrierIds[0])).toEqual(['big', 'small']);
  });

  it('a penalty can block a trip too: removing it unlocks the trip', () => {
    // 100 m + high point penalty 200 m = 300 > 150.
    const ctx = corridors([{ weight: 1, barriers: [['h', pen('high'), NONE, 1000]] }]);
    expect(rankFixes(ctx, { budgetAED: 5000 }).plan.map((s) => s.barrierIds)).toEqual([['h']]);
  });

  it('the curve runs from (0, 0) through the plan and the later steps', () => {
    const ctx = corridors([
      { weight: 3, barriers: [['a', BLOCK, NONE, 6000]] },
      { weight: 4, barriers: [['b', BLOCK, NONE, 10000]] },
    ]);
    expect(unlockCurve(rankFixes(ctx, { budgetAED: 6000 }))).toEqual([
      { costAED: 0, unlocked: 0 },
      { costAED: 6000, unlocked: 3 },
      { costAED: 16000, unlocked: 7 },
    ]);
  });

  it('brute force refuses more than 16 candidates', () => {
    const ctx = corridors(Array.from({ length: 17 }, (_, i) => ({ weight: 1, barriers: [[`b${i}`, BLOCK, NONE, 1000]] })));
    expect(() => bruteForceBest(ctx, { budgetAED: 1000 })).toThrow('limited to 16 candidates (got 17)');
  });
});

const randomSite = (seed: number, nBarriers: number) => randomSiteWith(seed, nBarriers, config);

describe('ranking checks on 60 seeded random sites', () => {
  it('withFixes gives the same cost model as rebuilding with the larger fixed set', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const ctx = randomSite(seed, 8);
      const ids = ctx.barriers.filter((_, i) => i % 3 === 0).map((b) => b.id);
      for (const p of ['wheelchair', 'blv'] as const) {
        for (const unknownMode of ['passable', 'penalty', 'blocked'] as const) {
          const base = buildCostModel(ctx.g, ctx.barriers, ctx.confidence, p, config, { unknownMode });
          const fast = withFixes(ctx.g, base, ids);
          const slow = buildCostModel(ctx.g, ctx.barriers, ctx.confidence, p, config, { unknownMode, fixed: new Set(ids) });
          expect([...fast.edgeCost]).toEqual([...slow.edgeCost]);
          expect([...fast.edgeCostKnown]).toEqual([...slow.edgeCostKnown]);
          expect([...fast.nodeCost]).toEqual([...slow.nodeCost]);
        }
      }
    }
  });

  it('the fast gain (lower-bound filter) equals full re-evaluation of every trip, in both modes', () => {
    let nonZero = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const ctx = randomSite(seed, 8);
      const cands = fixCandidates(ctx).map((b) => b.id);
      const r = rng(seed * 7);
      for (const mode of ['optimistic', 'pessimistic'] as const) {
        const fast = gainEvaluator(ctx, mode);
        for (let k = 0; k < 4; k++) {
          const subset = cands.filter(() => r() < 0.4);
          const expected = fixImpact(ctx, subset, mode).unlocked;
          expect(fast(subset)).toBe(expected);
          if (expected > 0) nonZero++;
        }
      }
    }
    expect(nonZero).toBeGreaterThan(50); // the check is not passing vacuously
  });

  it('greedy never beats brute force, and every step passes its internal full re-check', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const ctx = randomSite(seed, 8);
      const budgetAED = 15000 + (seed % 4) * 10000;
      const greedy = rankFixes(ctx, { budgetAED }); // throws if any step's fast gain ≠ full evaluation
      const best = bruteForceBest(ctx, { budgetAED });
      expect(greedy.spentAED).toBeLessThanOrEqual(budgetAED);
      expect(greedy.unlocked.optimistic).toBeLessThanOrEqual(best.unlocked);
    }
  });
});
