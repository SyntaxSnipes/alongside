import {
  evaluateTrips,
  fixCandidates,
  tripsBlocked,
  usableEntrances,
  type MetricsContext,
  type ProfileGain,
  type Range,
  type RangeMode,
  type TripEvals,
} from './metrics';
import { bestCost, buildCostModel, distancesFrom, withFixes, type CostModel } from './route';
import { ProfileId, type Barrier, type Trip } from './schema';

// Fix ranking: the reference prototype's greedy (best gain per dirham, with a pair check when
// no single fix helps on its own), extended to two groups. Objective: weighted trips made
// passable, summed over groups (trip weight × group weight), the same as metrics' "unlocked".
//
// Speed: a fix can only unlock a trip if some route through the fix could fit within the
// trip's limit even with every candidate fixed. That lower bound is computed once per trip, so
// each candidate re-routes only the blocked trips it could possibly open. Exact, not a heuristic:
// tested against full re-evaluation.

/** One trip for one group, prepared for repeated routing. */
interface Slot {
  trip: Trip;
  profile: ProfileId;
  /** Trip weight × group weight. */
  weight: number;
  sources: number[];
  isTarget: Uint8Array;
  /** detourRatio × baseline length; Infinity-free: slots with no baseline are never possible. */
  limit: number;
  possible: boolean;
}

const EPS = 1e-9;

/** Evaluates the gain of fixing barriers from the current state, and moves the state forward. */
class GainEvaluator {
  private readonly slots: Slot[] = [];
  private models: Record<ProfileId, CostModel>;
  private readonly passable: Uint8Array;
  /** Slot indices each candidate could possibly unlock. */
  private readonly relevant = new Map<string, number[]>();
  gainEvaluations = 0;
  reroutes = 0;

  constructor(
    private readonly ctx: MetricsContext,
    readonly mode: RangeMode,
    candidates: readonly Barrier[],
  ) {
    const g = ctx.g;
    const unknownMode = mode === 'optimistic' ? 'passable' : 'blocked';
    const weights = Object.fromEntries(ctx.config.profiles.map((p) => [p.id, p.weight])) as Record<ProfileId, number>;
    this.models = Object.fromEntries(
      ProfileId.options.map((p) => [p, buildCostModel(g, ctx.barriers, ctx.confidence, p, ctx.config, { unknownMode })]),
    ) as Record<ProfileId, CostModel>;
    const candidateIds = candidates.map((b) => b.id);
    const allFixed = Object.fromEntries(ProfileId.options.map((p) => [p, withFixes(g, this.models[p], candidateIds)])) as Record<
      ProfileId,
      CostModel
    >;
    const detour = ctx.config.thresholds.detourRatio.value;

    for (const trip of ctx.trips) {
      for (const profile of ProfileId.options) {
        const from = usableEntrances(ctx.places.get(trip.from)!, profile).map((e) => g.nodeIndex.get(e.nodeId)!);
        const to = usableEntrances(ctx.places.get(trip.to)!, profile).map((e) => g.nodeIndex.get(e.nodeId)!);
        const isTarget = new Uint8Array(g.nodes.length);
        for (const t of to) isTarget[t] = 1;
        let baseline = Infinity;
        if (from.length > 0 && to.length > 0) {
          const d = distancesFrom(g, from, g.edgeLength);
          for (const t of to) baseline = Math.min(baseline, d[t]!);
        }
        this.slots.push({
          trip,
          profile,
          weight: trip.weight * weights[profile],
          sources: from,
          isTarget,
          limit: detour * baseline,
          possible: Number.isFinite(baseline),
        });
      }
    }

    this.passable = new Uint8Array(this.slots.length);
    this.slots.forEach((s, i) => {
      this.passable[i] = s.possible && bestCost(g, this.models[s.profile], s.sources, s.isTarget) <= s.limit + EPS ? 1 : 0;
    });

    // Lower bounds through each candidate's edges and nodes, with every candidate fixed.
    for (const b of candidates) this.relevant.set(b.id, []);
    this.slots.forEach((s, si) => {
      if (!s.possible) return;
      const m = allFixed[s.profile];
      const targets: number[] = [];
      s.isTarget.forEach((v, i) => v === 1 && targets.push(i));
      const lbFrom = distancesFrom(g, s.sources, m.edgeCost);
      const lbTo = distancesFrom(g, targets, m.edgeCost);
      for (const b of candidates) {
        const el = m.elements.get(b.id);
        if (!el) continue; // no effect for this group
        let lb = Infinity;
        for (const e of el.edges) {
          const u = g.edgeFrom[e]!;
          const v = g.edgeTo[e]!;
          const w = m.edgeCost[e]!;
          lb = Math.min(lb, lbFrom[u]! + w + lbTo[v]!, lbFrom[v]! + w + lbTo[u]!);
        }
        for (const n of el.nodes) lb = Math.min(lb, lbFrom[n]! + lbTo[n]!);
        if (lb <= s.limit + EPS) this.relevant.get(b.id)!.push(si);
      }
    });
  }

  private affected(ids: readonly string[]): number[] {
    const out = new Set<number>();
    for (const id of ids) for (const si of this.relevant.get(id) ?? []) if (this.passable[si] === 0) out.add(si);
    return [...out];
  }

  private tryFix(ids: readonly string[]): { models: Record<ProfileId, CostModel>; unlocked: number[] } {
    const models = Object.fromEntries(ProfileId.options.map((p) => [p, withFixes(this.ctx.g, this.models[p], ids)])) as Record<
      ProfileId,
      CostModel
    >;
    const unlocked: number[] = [];
    for (const si of this.affected(ids)) {
      const s = this.slots[si]!;
      this.reroutes += 1;
      if (bestCost(this.ctx.g, models[s.profile], s.sources, s.isTarget) <= s.limit + EPS) unlocked.push(si);
    }
    return { models, unlocked };
  }

  /** Objective gain of fixing `ids` from the current state. */
  gain(ids: readonly string[]): number {
    this.gainEvaluations += 1;
    return this.tryFix(ids).unlocked.reduce((s, si) => s + this.slots[si]!.weight, 0);
  }

  apply(ids: readonly string[]): void {
    const r = this.tryFix(ids);
    this.models = r.models;
    for (const si of r.unlocked) this.passable[si] = 1;
  }
}

/** Gain of fixing a set from today, for tests and brute force. */
export function gainEvaluator(ctx: MetricsContext, mode: RangeMode): (ids: readonly string[]) => number {
  const ev = new GainEvaluator(ctx, mode, fixCandidates(ctx));
  return (ids) => ev.gain(ids); // gain() never changes the evaluator's state
}

// ------------------------------------------------------------------ greedy

interface Choice {
  ids: string[];
  cost: number;
  gain: number;
  viaPairCheck: boolean;
}

/** Higher gain per AED wins; then higher gain; then lower cost; then the earlier candidate. */
function better(a: Choice, b: Choice | undefined): boolean {
  if (!b) return true;
  const lhs = a.gain * b.cost;
  const rhs = b.gain * a.cost;
  if (lhs !== rhs) return lhs > rhs;
  if (a.gain !== b.gain) return a.gain > b.gain;
  return a.cost < b.cost;
}

function greedy(ev: GainEvaluator, candidates: readonly Barrier[], fixed: Set<string>, budget: number): Choice[] {
  const cost = (b: Barrier) => b.fix!.costAED!;
  const steps: Choice[] = [];
  let left = budget;
  for (;;) {
    const avail = candidates.filter((b) => !fixed.has(b.id) && cost(b) <= left + EPS);
    let best: Choice | undefined;
    for (const b of avail) {
      const gain = ev.gain([b.id]);
      const c: Choice = { ids: [b.id], cost: cost(b), gain, viaPairCheck: false };
      if (gain > 0 && better(c, best)) best = c;
    }
    if (!best) {
      // Pair check: two fixes that only help together (e.g. both ends of one blocked path).
      for (let i = 0; i < avail.length; i++) {
        for (let j = i + 1; j < avail.length; j++) {
          const pairCost = cost(avail[i]!) + cost(avail[j]!);
          if (pairCost > left + EPS) continue;
          const gain = ev.gain([avail[i]!.id, avail[j]!.id]);
          const c: Choice = { ids: [avail[i]!.id, avail[j]!.id], cost: pairCost, gain, viaPairCheck: true };
          if (gain > 0 && better(c, best)) best = c;
        }
      }
    }
    if (!best) return steps;
    ev.apply(best.ids);
    for (const id of best.ids) fixed.add(id);
    left -= best.cost;
    steps.push(best);
  }
}

// ------------------------------------------------------------------ result

export interface PlanStep {
  barrierIds: string[];
  viaPairCheck: boolean;
  costAED: number;
  cumulativeCostAED: number;
  /** Objective gain of this step, in the ranking mode. */
  unlocked: number;
  /** Total unlocked by all steps so far, in both modes. */
  cumulativeUnlocked: Range<number>;
  perAED: number | null;
  per10kAED: number | null;
  /** This step's gain per group (ranking mode), against the state before the step. */
  byProfile: Record<ProfileId, ProfileGain>;
  helpsBoth: boolean;
  withinBudget: boolean;
}

export interface RankResult {
  simulated: boolean;
  /** The mode fixes were ranked in (the headline: optimistic). */
  mode: RangeMode;
  budgetAED: number;
  /** Steps within the budget. */
  plan: PlanStep[];
  /** Further steps if the budget grows ("next if the budget grows"). */
  more: PlanStep[];
  spentAED: number;
  /** The plan's total unlocked, both modes. */
  unlocked: Range<number>;
  /** Weighted trips blocked today (the objective counted as blocked), both modes. */
  blockedToday: Range<number>;
  candidates: number;
  timings: { totalMs: number; gainEvaluations: number; reroutes: number; stepCheckMs: number };
}

function passableObjective(ctx: MetricsContext, evals: TripEvals): number {
  const weights = Object.fromEntries(ctx.config.profiles.map((p) => [p.id, p.weight])) as Record<ProfileId, number>;
  let total = 0;
  for (const t of ctx.trips) for (const p of ProfileId.options) if (evals.get(t.id)![p].passable) total += t.weight * weights[p];
  return total;
}

export interface RankOptions {
  budgetAED: number;
  /** Default "optimistic", the headline. */
  mode?: RangeMode;
  /** Clock for the timings, in ms (core code has no `performance`; scripts pass performance.now). */
  now?: () => number;
}

/**
 * Greedy plan within the budget, then the steps after it. Each step is re-checked by a full
 * evaluation of every trip (both modes): the incremental gain must match it exactly, and the
 * per-group gains and "helps" flags come from that check.
 */
export function rankFixes(ctx: MetricsContext, opts: RankOptions): RankResult {
  const clock = opts.now ?? (() => Date.now());
  const t0 = clock();
  const mode = opts.mode ?? 'optimistic';
  const other: RangeMode = mode === 'optimistic' ? 'pessimistic' : 'optimistic';
  const candidates = fixCandidates(ctx);
  const ev = new GainEvaluator(ctx, mode, candidates);
  const fixed = new Set<string>();
  const planChoices = greedy(ev, candidates, fixed, opts.budgetAED);
  const moreChoices = greedy(ev, candidates, fixed, Infinity);

  const tCheck = clock();
  const dropShare = ctx.config.thresholds.helpsCostDropPct.value / 100;
  const weights = Object.fromEntries(ctx.config.profiles.map((p) => [p.id, p.weight])) as Record<ProfileId, number>;
  const today: Record<RangeMode, TripEvals> = {
    optimistic: evaluateTrips(ctx, { mode: 'optimistic' }),
    pessimistic: evaluateTrips(ctx, { mode: 'pessimistic' }),
  };
  const base = { optimistic: passableObjective(ctx, today.optimistic), pessimistic: passableObjective(ctx, today.pessimistic) };
  let prev = today[mode];
  const soFar = new Set<string>();
  let cumulativeCost = 0;

  const toStep = (c: Choice, withinBudget: boolean): PlanStep => {
    for (const id of c.ids) soFar.add(id);
    cumulativeCost += c.cost;
    const now = evaluateTrips(ctx, { mode, fixed: soFar });
    const nowOther = evaluateTrips(ctx, { mode: other, fixed: soFar });
    const byProfile = {} as Record<ProfileId, ProfileGain>;
    let checked = 0;
    for (const p of ProfileId.options) {
      const gain: ProfileGain = { unlocked: [], unlockedWeighted: 0, cheaper: [], helps: false };
      for (const t of ctx.trips) {
        const a = prev.get(t.id)![p];
        const b = now.get(t.id)![p];
        if (!a.passable && b.passable) {
          gain.unlocked.push(t.id);
          gain.unlockedWeighted += t.weight;
        } else if (a.passable && b.passable && a.costKnown !== null && b.costKnown !== null && a.costKnown > 0) {
          if ((a.costKnown - b.costKnown) / a.costKnown >= dropShare - 1e-12) gain.cheaper.push(t.id);
        }
      }
      gain.helps = gain.unlocked.length > 0 || gain.cheaper.length > 0;
      byProfile[p] = gain;
      checked += weights[p] * gain.unlockedWeighted;
    }
    if (Math.abs(checked - c.gain) > 1e-9) {
      throw new Error(`internal check failed: step ${c.ids.join('+')} gained ${c.gain} incrementally but ${checked} on full evaluation`);
    }
    prev = now;
    const gained = passableObjective(ctx, now) - base[mode];
    const gainedOther = passableObjective(ctx, nowOther) - base[other];
    const cumulativeUnlocked: Range<number> =
      mode === 'optimistic' ? { optimistic: gained, pessimistic: gainedOther } : { optimistic: gainedOther, pessimistic: gained };
    const perAED = c.cost > 0 ? c.gain / c.cost : null;
    return {
      barrierIds: c.ids,
      viaPairCheck: c.viaPairCheck,
      costAED: c.cost,
      cumulativeCostAED: cumulativeCost,
      unlocked: c.gain,
      cumulativeUnlocked,
      perAED,
      per10kAED: perAED === null ? null : perAED * 10_000,
      byProfile,
      helpsBoth: ProfileId.options.every((p) => byProfile[p].helps),
      withinBudget,
    };
  };
  const plan = planChoices.map((c) => toStep(c, true));
  const unlocked: Range<number> = plan.length > 0 ? plan[plan.length - 1]!.cumulativeUnlocked : { optimistic: 0, pessimistic: 0 };
  const more = moreChoices.map((c) => toStep(c, false));

  const blocked = (m: RangeMode) => tripsBlocked(ctx, today[m])[0]!.objective;
  const end = clock();
  return {
    simulated: ctx.containsSimulatedData,
    mode,
    budgetAED: opts.budgetAED,
    plan,
    more,
    spentAED: plan.reduce((s, x) => s + x.costAED, 0),
    unlocked,
    blockedToday: { optimistic: blocked('optimistic'), pessimistic: blocked('pessimistic') },
    candidates: candidates.length,
    timings: { totalMs: end - t0, gainEvaluations: ev.gainEvaluations, reroutes: ev.reroutes, stepCheckMs: end - tCheck },
  };
}

/** The curve of trips unlocked against cumulative cost, from (0, 0) through every step. */
export function unlockCurve(r: RankResult): { costAED: number; unlocked: number }[] {
  return [
    { costAED: 0, unlocked: 0 },
    ...[...r.plan, ...r.more].map((s) => ({ costAED: s.cumulativeCostAED, unlocked: s.cumulativeUnlocked[r.mode] })),
  ];
}

// ------------------------------------------------------------------ brute force (small instances only)

export interface BruteForceResult {
  barrierIds: string[];
  unlocked: number;
  costAED: number;
  subsetsChecked: number;
}

/** The best set of fixes within the budget by trying every subset. Refuses more than 16 candidates. */
export function bruteForceBest(ctx: MetricsContext, opts: RankOptions): BruteForceResult {
  const mode = opts.mode ?? 'optimistic';
  const candidates = fixCandidates(ctx);
  if (candidates.length > 16) throw new Error(`brute force is limited to 16 candidates (got ${candidates.length})`);
  const cost = candidates.map((b) => b.fix!.costAED!);
  let best: BruteForceResult = { barrierIds: [], unlocked: 0, costAED: 0, subsetsChecked: 0 };
  let checked = 0;
  const ev = new GainEvaluator(ctx, mode, candidates); // gain() never changes its state
  for (let mask = 1; mask < 1 << candidates.length; mask++) {
    let c = 0;
    const ids: string[] = [];
    for (let i = 0; i < candidates.length; i++) {
      if (mask & (1 << i)) {
        c += cost[i]!;
        ids.push(candidates[i]!.id);
      }
    }
    if (c > opts.budgetAED + EPS) continue;
    checked += 1;
    const gain = ev.gain(ids);
    if (gain > best.unlocked + EPS || (Math.abs(gain - best.unlocked) <= EPS && gain > 0 && c < best.costAED)) {
      best = { barrierIds: ids, unlocked: gain, costAED: c, subsetsChecked: 0 };
    }
  }
  return { ...best, subsetsChecked: checked };
}
