/**
 * Prints every figure the submission quotes for one site, from its built pack, and writes them
 * to data/sites/<site>/metrics.json so they can be reproduced:
 *
 *   npm run metrics -- --site sample [--budget 100000]
 *
 * Headline figures assume unknown paths are passable (optimistic); the pessimistic figure,
 * with unknown paths blocked, is always printed beside it.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { auditCoverage, barriersFound, buildMetricsContext, evaluateTrips, routeCoverage, tripsBlocked, type Range } from '../src/core/metrics';
import { buildDashboard, defaultWeights, metricsJson } from '../src/core/dashboard';
import { rankFixes, type PlanStep } from '../src/core/rank';
import { SitePack, formatZodError } from '../src/core/schema';

const ROOT = join(import.meta.dirname, '..');

function fail(message: string): never {
  console.error(`\nmetrics: ${message}`);
  process.exit(1);
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const aed = (x: number) => `${Math.round(x).toLocaleString('en-US')} AED`;
const range = (r: Range<number>) => `${r.optimistic} (pessimistic ${r.pessimistic})`;
const pad = (s: string | number, n: number) => String(s).padEnd(n);
/** Width of the trip-set name column: the longest name plus two spaces (at least 34). */
let nameW = 34;
const padL = (s: string | number, n: number) => String(s).padStart(n);

function main(): void {
  const { values } = parseArgs({ options: { site: { type: 'string' }, budget: { type: 'string' } } });
  const site = values.site;
  if (!site || !/^[a-z0-9-]+$/.test(site)) fail('give --site <id>, e.g. --site sample');
  const budgetAED = values.budget === undefined ? Infinity : Number(values.budget);
  if (Number.isNaN(budgetAED) || budgetAED < 0) fail('--budget must be a number of dirhams, e.g. --budget 100000');
  const packPath = join(ROOT, 'data', 'sites', site, 'pack.json');
  if (!existsSync(packPath)) fail(`no ${relative(ROOT, packPath)}; run npm run build-pack -- --site ${site} first`);
  const parsed = SitePack.safeParse(JSON.parse(readFileSync(packPath, 'utf8')));
  if (!parsed.success) fail(`${relative(ROOT, packPath)} is invalid:\n${formatZodError(parsed.error)}`);
  const pack = parsed.data;

  const ctx = buildMetricsContext({ ...pack, config: pack.profiles, bbox: pack.meta.bbox });
  nameW = Math.max(34, ...pack.tripSets.map((s) => s.name.length + 2));
  const simulated = ctx.containsSimulatedData || pack.meta.osm === null;
  const type = new Map(pack.barriers.map((b) => [b.id, b.type]));
  if (simulated) console.log('\n*** SIMULATED: these figures use invented data and describe no real place. ***');
  console.log(`\n${pack.meta.areaName}  (pack built ${pack.meta.builtAt}; audit dates: ${pack.meta.auditDates.join(', ') || 'none'})`);

  // 1. Barriers found
  const bf = barriersFound(ctx);
  console.log('\n1. Barriers found');
  console.log(`   ${bf.total} in total: ${bf.byProfile.wheelchair} affect wheelchair users, ${bf.byProfile.blv} affect blind or low-vision people, ${bf.affectsBoth} affect both`);
  console.log(`   Verification: ${bf.byVerification.verified} verified, ${bf.byVerification.estimated} estimated, ${bf.byVerification.unknown} unknown`);
  console.log(`   Source: ${Object.entries(bf.byProvenance).map(([k, v]) => `${v} ${k}`).join(', ')}`);
  console.log(`   By type: ${Object.entries(bf.byType).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  if (bf.needsCost.length) console.log(`   Fix needs a cost (not ranked): ${bf.needsCost.length}`);
  if (bf.noFix.length) console.log(`   No capital fix (not ranked): ${bf.noFix.length}`);
  if (bf.unresolvedStretch.length) console.log(`   Stretch not placed on paths (not ranked): ${bf.unresolvedStretch.length}`);

  // 2. Trips blocked
  const evals = { optimistic: evaluateTrips(ctx, { mode: 'optimistic' }), pessimistic: evaluateTrips(ctx, { mode: 'pessimistic' }) };
  const tb = { optimistic: tripsBlocked(ctx, evals.optimistic), pessimistic: tripsBlocked(ctx, evals.pessimistic) };
  console.log('\n2. Trips blocked today   (unknown paths passable; in brackets: unknown paths blocked)');
  if (ctx.trips.length === 0) console.log('   No trips: add data/sites/<site>/places.json and rebuild the pack.');
  else {
    console.log(`   ${pad('Trips', nameW)}${padL('n', 4)}  ${pad('Wheelchair', 12)}${pad('Blind/LV', 12)}${pad('Either', 12)}Both`);
    tb.optimistic.forEach((o, i) => {
      const p = tb.pessimistic[i]!;
      const cell = (a: number, b: number) => pad(`${a} (${b})`, 12);
      console.log(
        `   ${pad(o.name, nameW)}${padL(o.trips, 4)}  ${cell(o.byProfile.wheelchair.count, p.byProfile.wheelchair.count)}${cell(o.byProfile.blv.count, p.byProfile.blv.count)}${cell(o.anyGroup.count, p.anyGroup.count)}${o.bothGroups.count} (${p.bothGroups.count})`,
      );
    });
    const unknownEntrance = ctx.trips.filter((t) => evals.optimistic.get(t.id)!.wheelchair.entranceUnknown).map((t) => t.id);
    if (unknownEntrance.length) console.log(`   Wheelchair figures rely on an entrance of unknown accessibility: ${unknownEntrance.join(', ')}`);
  }

  // 3. Audit coverage
  const cov = auditCoverage(ctx);
  console.log(`\n3. Audit coverage (${cov.scope === 'campus_network' ? 'the campus network: main connected paths inside the site box' : 'all paths'})`);
  console.log(`   Walked and checked: ${cov.walked.edges} of ${cov.edges} path segments, ${(cov.walked.lengthM / 1000).toFixed(2)} of ${(cov.lengthM / 1000).toFixed(2)} km (${pct(cov.walked.shareByLength)} by length)`);
  console.log(`   Checked only from the desk (estimated, never verified): ${cov.checkedFromDesk.edges} segments, ${(cov.checkedFromDesk.lengthM / 1000).toFixed(2)} km (${pct(cov.checkedFromDesk.shareByLength)} by length)`);
  console.log(`   Verified for wheelchair users: ${pct(cov.verified.wheelchair.shareByLength)} by length; for blind or low-vision people: ${pct(cov.verified.blv.shareByLength)}`);

  // 3b. Coverage along the key trip routes
  const rc = routeCoverage(ctx);
  if (ctx.trips.length > 0) {
    console.log('\n   Along the key trip routes (share of route length, weighted by trip; routes as in the headline)');
    console.log(`   ${pad('Trips', nameW)}${pad('Wheelchair: verified / estimated / unknown', 44)}Blind/LV: verified / estimated / unknown`);
    for (const s of rc.sets) {
      const cell = (p: 'wheelchair' | 'blv') => {
        const b = s.byProfile[p];
        return b.lengthM > 0 ? `${pct(b.share.verified)} / ${pct(b.share.estimated)} / ${pct(b.share.unknown)}` : 'no routes';
      };
      console.log(`   ${pad(s.name, nameW)}${pad(cell('wheelchair'), 44)}${cell('blv')}`);
    }
    const none = [...new Set([...rc.sets[0]!.byProfile.wheelchair.noRoute, ...rc.sets[0]!.byProfile.blv.noRoute])];
    if (none.length) console.log(`   No route at all (not counted): ${none.join(', ')}`);
    const nv = rc.network.notVerified;
    console.log(
      `   Walk plan: the key routes use ${rc.network.edges} path segments, ${(rc.network.lengthM / 1000).toFixed(2)} km; not yet verified: ${(nv.wheelchair.lengthM / 1000).toFixed(2)} km for wheelchair users, ${(nv.blv.lengthM / 1000).toFixed(2)} km for blind or low-vision people (most-used first in to-walk.geojson)`,
    );
  }

  // 4. Ranked fixes
  const r = rankFixes(ctx, { budgetAED, now: () => performance.now() });
  console.log(`\n4. Fixes ranked by trips unlocked per dirham   (${Number.isFinite(budgetAED) ? `budget ${aed(budgetAED)}` : 'no budget given: the full list'})`);
  console.log(`   ${r.candidates} fix candidates. Trips blocked today, weighted by group: ${range(r.blockedToday)}`);
  const row = (s: PlanStep, i: number) => {
    const ids = s.barrierIds.map((id) => `${id} (${type.get(id)})`).join(' + ');
    const groups = [s.byProfile.wheelchair.helps && 'wheelchair', s.byProfile.blv.helps && 'blind/LV'].filter(Boolean).join(' & ') || 'none';
    console.log(
      `   ${padL(i + 1, 2)}. ${ids}\n       ${aed(s.costAED)}, unlocks ${s.unlocked}${s.per10kAED !== null ? ` (${s.per10kAED.toFixed(2)} per 10,000 AED)` : ''}; helps ${groups}${s.viaPairCheck ? '; chosen as a pair' : ''}; running total ${range(s.cumulativeUnlocked)} for ${aed(s.cumulativeCostAED)}`,
    );
  };
  if (r.plan.length === 0) console.log('   No fix unlocks a trip within the budget.');
  r.plan.forEach(row);
  console.log(`   Plan: ${aed(r.spentAED)} unlocks ${range(r.unlocked)} weighted trips.`);
  if (r.more.length) {
    console.log('   Next if the budget grows:');
    r.more.slice(0, 5).forEach((s, i) => row(s, r.plan.length + i));
  }
  console.log(`   (ranked in ${r.timings.totalMs.toFixed(0)} ms)`);
  if (bf.needsCost.length) console.log(`   Not ranked, fix needs a cost: ${bf.needsCost.map((id) => `${id} (${type.get(id)})`).join(', ')}`);

  const edgeById = new Map(pack.edges.map((e) => [e.id, e]));
  const walkPath = join(ROOT, 'data', 'sites', site, 'to-walk.geojson');
  writeFileSync(
    walkPath,
    `${JSON.stringify({
      type: 'FeatureCollection',
      simulated,
      ...(pack.meta.osm && { attribution: pack.meta.osm.attribution, license: pack.meta.osm.license }),
      features: rc.toWalk.map((w, i) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: edgeById.get(w.edgeId)!.geometry },
        properties: { rank: i + 1, edgeId: w.edgeId, lengthM: Math.round(w.lengthM), routes: w.routes, notVerifiedFor: w.notVerifiedFor.join(' & ') },
      })),
    })}\n`,
  );
  console.log(`\nWrote ${relative(ROOT, walkPath)} (${rc.toWalk.length} segments to walk)`);
  const out = join(ROOT, 'data', 'sites', site, 'metrics.json');
  // The JSON comes from the same function as the dashboard's export, so the two always agree.
  const dash = buildDashboard(ctx, { budgetAED, weights: defaultWeights(ctx) });
  writeFileSync(out, `${JSON.stringify(metricsJson(dash, pack), null, 1)}\n`);
  console.log(`\nWrote ${relative(ROOT, out)}${simulated ? '   (SIMULATED)' : ''}`);
  if (pack.meta.osm) console.log('Path data © OpenStreetMap contributors (ODbL)');
}

main();
