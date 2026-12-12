import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packIsSimulated } from '../../src/core/dashboard';
import { DEMO_BASIS, isDemoPack, makeDemoPack } from '../../src/core/demo-pack';
import { navigate } from '../../src/core/directions';
import { buildMetricsContext } from '../../src/core/metrics';
import { SitePack } from '../../src/core/schema';

const read = (site: string) => SitePack.parse(JSON.parse(readFileSync(join(import.meta.dirname, `../../data/sites/${site}/pack.json`), 'utf8')));
const real = read('aus');
const demo = read('aus-demo');

describe('the AUS demo pack', () => {
  it('is what the generator makes from the current AUS pack (else: npm run make-aus-demo)', () => {
    expect(demo).toEqual(makeDemoPack(real));
  });

  it('differs from the real pack only in its name and its checks', () => {
    const rest = ({ meta: { siteId: _id, areaName: _name, ...meta }, checks: _checks, ...other }: SitePack) => ({ ...other, meta });
    expect(rest(demo)).toEqual(rest(real));
    expect([demo.meta.siteId, demo.meta.areaName]).toEqual(['aus-demo', 'AUS (demo data, not surveyed)']);
  });

  it('marks every invented check simulated, and leaves the real pack unlabelled', () => {
    expect(demo.checks.length).toBeGreaterThan(0);
    for (const c of demo.checks) expect([c.provenance, c.basis, c.notes]).toEqual(['simulated', DEMO_BASIS, 'illustrative demo data']);
    expect([isDemoPack(demo), packIsSimulated(demo)]).toEqual([true, true]);
    expect([isDemoPack(real), packIsSimulated(real)]).toEqual([false, false]);
  });

  it.each([
    ['wheelchair', 'penalty'],
    ['wheelchair', 'passable'],
    ['blv', 'penalty'],
    ['blv', 'passable'],
  ] as const)('shows all three labels on the Arts Building to ESB route (%s, %s), never "on foot"', (profile, unknownMode) => {
    const ctx = buildMetricsContext({ ...demo, config: demo.profiles });
    const nav = navigate(ctx, { kind: 'place', placeId: 'arts-building' }, { kind: 'place', placeId: 'esb' }, { profile, unknownMode, detourRatio: 1.5 });
    expect(Math.min(...Object.values(nav.summary!.shares))).toBeGreaterThan(0.1);
    expect(new Set(nav.steps.map((s) => s.confidence))).toEqual(new Set(['verified', 'estimated', 'unknown']));
    for (const s of nav.steps.filter((x) => x.confidence === 'verified' && x.kind !== 'arrive')) expect(s.confidenceText).toBe('Verified: illustrative demo data, not surveyed.');
    expect(nav.steps.map((s) => s.confidenceText).join(' ')).not.toMatch(/on foot/);
  });
});
