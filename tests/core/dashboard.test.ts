import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCsv } from '../../src/core/csv';
import {
  PLAN_CSV_COLUMNS,
  barrierNumbers,
  barrierRows,
  barrierXY,
  buildDashboard,
  mapModel,
  markerShape,
  metricsJson,
  planCsv,
  pointAlong,
  totalCandidateCostAED,
  tripRoutes,
} from '../../src/core/dashboard';
import { buildMetricsContext } from '../../src/core/metrics';
import { SitePack } from '../../src/core/schema';
import { BARRIER_TYPES } from '../../src/core/barrier-types';

// The committed sample pack (simulated), so the dashboard is tested on what the app loads.
const pack = SitePack.parse(JSON.parse(readFileSync(join(import.meta.dirname, '../../data/sites/sample/pack.json'), 'utf8')));
const ctx = buildMetricsContext({ ...pack, config: pack.profiles, bbox: pack.meta.bbox });
const ones = { wheelchair: 1, blv: 1 };

describe('buildDashboard on the sample site', () => {
  const all = buildDashboard(ctx, { budgetAED: Infinity, weights: ones });

  it('headline: blocked today and unlocked by the plan, per group, both range ends', () => {
    expect(all.simulated).toBe(true);
    expect(all.headline).toMatchObject({
      barriers: 12,
      trips: 12,
      blocked: { wheelchair: { optimistic: 5, pessimistic: 9 }, blv: { optimistic: 1, pessimistic: 7 } },
      unlockedWeighted: { optimistic: 6, pessimistic: 5 },
      planCostAED: 14000,
      planSteps: 3,
      stepsHelpingBoth: 1,
    });
    expect(all.headline.aedPerTripUnlocked).toBeCloseTo(14000 / 6, 6);
  });

  it('with weights of 1, the per-group unlocked counts add up to the ranking objective', () => {
    const u = all.headline.unlocked;
    for (const m of ['optimistic', 'pessimistic'] as const) expect(u.wheelchair[m] + u.blv[m]).toBe(all.headline.unlockedWeighted[m]);
  });

  it('the trip table agrees with the headline', () => {
    const blockedWc = all.trips.filter((t) => !t.byProfile.wheelchair.today.optimistic.passable).length;
    const unlockedWc = all.trips.filter((t) => !t.byProfile.wheelchair.today.optimistic.passable && t.byProfile.wheelchair.withPlan.optimistic.passable).length;
    expect([blockedWc, unlockedWc]).toEqual([all.headline.blocked.wheelchair.optimistic, all.headline.unlocked.wheelchair.optimistic]);
    expect(all.trips[0]).toMatchObject({ tripId: 'dorm-a-to-classroom', from: 'Dorm A', to: 'Classroom block' });
  });

  it('a smaller budget funds fewer steps; the slider tops out at the cost of every rankable fix', () => {
    const small = buildDashboard(ctx, { budgetAED: 2000, weights: ones });
    expect(small.rank.plan.map((s) => s.barrierIds)).toEqual([['audit:SIM-007']]);
    expect(small.headline.planCostAED).toBe(2000);
    expect(totalCandidateCostAED(small.rank)).toBe(totalCandidateCostAED(all.rank));
  });

  it('a group weight of 0 leaves only fixes that help the other group', () => {
    const blvOnly = buildDashboard(ctx, { budgetAED: Infinity, weights: { wheelchair: 0, blv: 1 } });
    expect(blvOnly.rank.plan.map((s) => s.barrierIds.join('+'))).toEqual(['audit:SIM-007']);
    expect(blvOnly.headline.unlockedWeighted.optimistic).toBe(1);
  });
});

describe('tripRoutes', () => {
  it('Dorm A to the library for a wheelchair user: too long today, passable with the plan', () => {
    const plan = new Set(buildDashboard(ctx, { budgetAED: Infinity, weights: ones }).rank.plan.flatMap((s) => s.barrierIds));
    const r = tripRoutes(ctx, 'dorm-a-to-library', 'wheelchair', plan);
    expect(r.today?.outcome).toBe('too_long');
    expect(r.withPlan?.outcome).toBe('passable');
    expect(r.withPlan!.route!.lengthM).toBeLessThan(r.today!.route!.lengthM);
  });

  it('null when one end has no usable entrance for the group', () => {
    const c = buildMetricsContext({
      ...pack, config: pack.profiles,
      places: pack.places.map((p) => (p.id === 'library' ? { ...p, entrances: p.entrances.map((e) => ({ ...e, accessibleEntrance: false })) } : p)),
    });
    expect(tripRoutes(c, 'dorm-a-to-library', 'wheelchair', new Set())).toEqual({ today: null, withPlan: null });
    expect(tripRoutes(c, 'dorm-a-to-library', 'blv', new Set()).today).not.toBeNull();
  });
});

describe('places and trip flags', () => {
  it('"no step-free route found" is exactly the headline wheelchair blocked count', () => {
    const d = buildDashboard(ctx, { budgetAED: 0, weights: ones });
    expect(d.trips.filter((t) => t.noStepFreeRoute)).toHaveLength(d.headline.blocked.wheelchair.optimistic);
    for (const t of d.trips) expect(t.noStepFreeRoute).toBe(!t.byProfile.wheelchair.today.optimistic.passable);
  });

  it('flags trips whose ends still need their location confirmed, loudly for a guess', () => {
    const places = pack.places.map((p) =>
      p.id === 'library' ? { ...p, coordConfidence: 'approx_30m' as const } : p.id === 'dorm-a' ? { ...p, coordConfidence: 'unverified_100m' as const } : p,
    );
    const c = buildMetricsContext({ ...pack, places, config: pack.profiles });
    const d = buildDashboard(c, { budgetAED: 0, weights: ones });
    expect(d.trips.find((t) => t.tripId === 'dorm-a-to-library')!.locationsToConfirm).toEqual([
      { placeId: 'dorm-a', name: 'Dorm A', guess: true },
      { placeId: 'library', name: 'Library', guess: false },
    ]);
    expect(d.trips.find((t) => t.tripId === 'bus-to-clinic')!.locationsToConfirm).toEqual([]);
    const dormA = d.places.find((p) => p.id === 'dorm-a')!;
    expect(dormA).toMatchObject({ toConfirm: true, guess: true, coordConfidence: 'unverified_100m' });
    expect(dormA.trips).toBe(pack.trips.filter((t) => t.from === 'dorm-a' || t.to === 'dorm-a').length);
  });

  it('a "reported" entrance is listed as reported, never as verified', () => {
    const places = pack.places.map((p) =>
      p.id === 'clinic' ? { ...p, entrances: p.entrances.map((e) => ({ ...e, stepFreeEntrance: 'reported' as const, stepFreeSource: 'the university says so' })) } : p,
    );
    const d = buildDashboard(buildMetricsContext({ ...pack, places, config: pack.profiles }), { budgetAED: 0, weights: ones });
    expect(d.places.find((p) => p.id === 'clinic')!.entrances).toEqual([{ name: null, stepFree: 'reported', stepFreeSource: 'the university says so' }]);
  });
});

describe('map geometry', () => {
  const m = mapModel(pack);

  it('projects to metres with y running down; the sample grid is 300 m × 300 m', () => {
    expect(m.bounds.minX).toBeCloseTo(0, 1);
    expect(m.bounds.maxX).toBeCloseTo(300, 1);
    expect(m.bounds.minY).toBeCloseTo(-300, 1);
    expect(m.bounds.maxY).toBeCloseTo(0, 1);
  });

  it('pointAlong walks the polyline by length', () => {
    // Lengths 3 then 4; halfway (3.5) is 0.5 along the second leg.
    expect(pointAlong([[0, 0], [3, 0], [3, 4]], 0.5)).toEqual([3, 0.5]);
    expect(pointAlong([[0, 0], [3, 0], [3, 4]], 1)).toEqual([3, 4]);
  });

  it('draws a point barrier where it was snapped and a stretch at its middle', () => {
    const at = (id: string) => barrierXY(m, pack.barriers.find((b) => b.id === id)!)!;
    // SIM-001 was recorded at x 150 m, 2 m beside edge A1-A2 (y 0).
    expect(at('audit:SIM-001')[0]).toBeCloseTo(150, 0);
    expect(at('audit:SIM-001')[1]).toBeCloseTo(0, 0);
    // SIM-003 covers the whole of edge C1-D1 (x 100, from y 200 to 300): its marker sits at y 250.
    expect(at('audit:SIM-003')[0]).toBeCloseTo(100, 0);
    expect(at('audit:SIM-003')[1]).toBeCloseTo(-250, 0);
  });

  it('numbers barriers in pack order and gives every type a marker shape', () => {
    expect(barrierNumbers(pack.barriers).get('audit:SIM-007')).toBe(7);
    for (const t of BARRIER_TYPES) expect(markerShape(t.id)).toBeTruthy();
    expect(markerShape('steps_no_ramp')).toBe('triangle');
    expect(markerShape('uncontrolled_crossing')).toBe('diamond');
  });
});

describe('exports', () => {
  const d = buildDashboard(ctx, { budgetAED: 2000, weights: ones });

  it('plan CSV: the fixed columns, the plan first, then the steps beyond the budget', () => {
    const { rows } = parseCsv(planCsv(d, pack.barriers));
    expect(rows[0]).toEqual([...PLAN_CSV_COLUMNS]);
    const col = (r: string[], c: (typeof PLAN_CSV_COLUMNS)[number]) => r[PLAN_CSV_COLUMNS.indexOf(c)];
    expect([col(rows[1]!, 'step'), col(rows[1]!, 'in_budget'), col(rows[1]!, 'barrier_number'), col(rows[1]!, 'barrier_id')]).toEqual(['1', 'yes', '7', 'audit:SIM-007']);
    expect(col(rows[1]!, 'helps_both_groups')).toBe('yes');
    expect(col(rows[1]!, 'data_source')).toBe('SIMULATED');
    expect(rows.slice(2).every((r) => col(r, 'in_budget') === 'no')).toBe(true);
    expect(rows.length - 1).toBe(d.rank.plan.length + d.rank.more.flatMap((s) => s.barrierIds).length);
  });

  it('metrics JSON is labelled simulated and stores an unlimited budget as null', () => {
    const j = metricsJson(buildDashboard(ctx, { budgetAED: Infinity, weights: ones }), pack) as Record<string, unknown>;
    expect(j).toMatchObject({ simulated: true, warning: expect.stringMatching(/^SIMULATED/), options: { budgetAED: null } });
    expect(JSON.parse(JSON.stringify(j))).toEqual(j);
  });
});

describe('barrierRows: priority and nearest place for the dashboard table', () => {
  const model = mapModel(pack);
  it('high = funded in the plan, medium = ranked next, low = the rest; ordered by step then number', () => {
    const d = buildDashboard(ctx, { budgetAED: 2000, weights: ones });
    const rows = barrierRows(d, pack, model);
    expect(rows).toHaveLength(pack.barriers.length);
    const high = rows.filter((r) => r.priority === 'high');
    expect(high.map((r) => r.barrier.id)).toEqual(d.rank.plan.flatMap((s) => s.barrierIds));
    expect(high[0]!.step).toBe(1);
    const medium = rows.filter((r) => r.priority === 'medium');
    expect(medium.map((r) => r.barrier.id)).toEqual(d.rank.more.flatMap((s) => s.barrierIds));
    expect(medium.map((r) => r.step)).toEqual([...medium.map((r) => r.step)].sort((a, b) => a! - b!));
    const low = rows.filter((r) => r.priority === 'low');
    expect(low.every((r) => r.step === null)).toBe(true);
    expect(low.map((r) => r.number)).toEqual([...low.map((r) => r.number)].sort((a, b) => a - b));
    expect(rows.map((r) => r.priority)).toEqual([...high, ...medium, ...low].map((r) => r.priority));
  });
  it('a bigger budget moves fixes from medium to high, and changes no figure', () => {
    const small = buildDashboard(ctx, { budgetAED: 2000, weights: ones });
    const big = buildDashboard(ctx, { budgetAED: Infinity, weights: ones });
    const count = (d: typeof small, p: string) => barrierRows(d, pack, model).filter((r) => r.priority === p).length;
    expect(count(big, 'high')).toBeGreaterThan(count(small, 'high'));
    expect(count(big, 'medium')).toBe(0);
  });
  it('names the nearest place entrance, with its straight-line distance', () => {
    const rows = barrierRows(buildDashboard(ctx, { budgetAED: Infinity, weights: ones }), pack, model);
    for (const r of rows) {
      const at = barrierXY(model, r.barrier)!;
      const best = Math.min(...pack.places.flatMap((p) => p.entrances.map((e) => model.nodeXY.get(e.nodeId)!)).map((xy) => Math.hypot(xy[0] - at[0], xy[1] - at[1])));
      expect(r.near!.distanceM).toBeCloseTo(best, 6);
      expect(pack.places.some((p) => p.name === r.near!.name)).toBe(true);
    }
  });
});
