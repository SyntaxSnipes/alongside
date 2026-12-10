import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPack } from '../../src/core/build-pack';
import { auditCoverage, barriersFound, buildMetricsContext, evaluateTrips, routeCoverage, tripsBlocked } from '../../src/core/metrics';
import { loadProfiles } from '../../src/core/profiles';
import { rankFixes } from '../../src/core/rank';
import { sampleAudit, sampleGraph, samplePlaces } from '../../src/core/sample-site';

const readJson = (p: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, '../..', p), 'utf8'));
const loaded = loadProfiles(readJson('data/profiles.json'), readJson('data/unit-costs.json'));
if (!loaded.ok) throw new Error(loaded.errors.join('\n'));
const build = () =>
  buildPack({
    graph: sampleGraph(),
    audit: sampleAudit(),
    places: samplePlaces(),
    profiles: loaded.profiles,
    builtAt: '2026-12-11T00:00:00Z',
    maxSnapM: 25,
    duplicateRadiusM: 10,
    bentRatio: 2,
  });

describe('the simulated sample site', () => {
  const { pack, report } = build();
  const ctx = buildMetricsContext({ ...pack!, config: pack!.profiles, bbox: pack!.meta.bbox });

  it('builds with no errors, warnings or skipped records', () => {
    expect(report).toMatchObject({ errors: [], warnings: [], skipped: [], auditBarriers: 12, osmBarriers: 0, checksResolved: 3, segmentChecks: 10 });
  });

  it('is labelled simulated everywhere and claims no OSM source', () => {
    expect(pack!.meta.osm).toBeNull();
    expect(pack!.meta.areaName).toMatch(/SIMULATED/);
    expect(pack!.barriers.every((b) => b.provenance === 'simulated')).toBe(true);
    expect(pack!.places.every((p) => p.provenance === 'simulated')).toBe(true);
    expect(pack!.checks.every((c) => c.provenance === 'simulated')).toBe(true);
    expect(ctx.containsSimulatedData).toBe(true);
  });

  it('is the same every time it is generated', () => {
    expect(build().pack).toEqual(pack);
  });

  // These pin the demo figures, so a change to the engine or config that moves them is noticed.
  // They are figures about invented data, for the demo only.
  it('gives the demo figures', () => {
    const all = (mode: 'optimistic' | 'pessimistic') => tripsBlocked(ctx, evaluateTrips(ctx, { mode }))[0]!;
    expect(all('optimistic')).toMatchObject({ trips: 12, byProfile: { wheelchair: { count: 5 }, blv: { count: 1 } }, anyGroup: { count: 5 } });
    expect(all('pessimistic')).toMatchObject({ byProfile: { wheelchair: { count: 9 }, blv: { count: 7 } }, anyGroup: { count: 10 } });
    expect(barriersFound(ctx)).toMatchObject({ total: 12, affectsBoth: 4, byVerification: { verified: 11, estimated: 1, unknown: 0 } });
    expect(auditCoverage(ctx)).toMatchObject({ scope: 'campus_network', edges: 20, walked: { edges: 10, shareByLength: 0.5 } });
    const rc = routeCoverage(ctx);
    expect(rc.sets[0]!.byProfile.wheelchair.share.verified).toBeCloseTo(0.434, 3);
    expect(rc.sets[0]!.byProfile.blv.share.verified).toBeCloseTo(0.195, 3);
    expect(rc.network).toMatchObject({ edges: 19, lengthM: 1900, notVerified: { wheelchair: { lengthM: 1000 }, blv: { lengthM: 1400 } } });
    const r = rankFixes(ctx, { budgetAED: 100_000 });
    expect(r.plan.map((s) => s.barrierIds.join('+'))).toEqual(['audit:SIM-007', 'audit:SIM-011', 'audit:SIM-001']);
    expect(r.unlocked).toEqual({ optimistic: 6, pessimistic: 5 });
  });
});
