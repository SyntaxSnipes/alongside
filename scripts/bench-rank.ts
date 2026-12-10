// Ranking timings and the greedy-vs-brute-force gap. Writes nothing.
//
//   npm run bench-rank -- --site aus [--trips 40] [--budget 200000] [--gap-seeds 200]
//
// 1. Timing on the real site graph with its OSM-derived barriers. There are no real places or
//    trips yet, so it uses SIMULATED places (OSM entrances, gates, bus stops and the library,
//    snapped to the campus network) and SIMULATED random trips between them. The plan it prints
//    is for timing only and must not be quoted.
// 2. Gap: on seeded random small sites (12 candidate fixes), greedy vs the best subset by brute force.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { campusNetwork } from '../src/core/coverage';
import { buildDashboard, defaultWeights } from '../src/core/dashboard';
import { haversineM } from '../src/core/geo';
import { deriveOsmBarriers } from '../src/core/interpret';
import { buildMetricsContext } from '../src/core/metrics';
import { loadProfiles } from '../src/core/profiles';
import { bruteForceBest, rankFixes } from '../src/core/rank';
import { GraphFile, Place } from '../src/core/schema';
import { randomSite, rng } from '../tests/core/helpers/random-site';

const { values } = parseArgs({
  options: {
    site: { type: 'string' },
    trips: { type: 'string', default: '40' },
    budget: { type: 'string', default: '200000' },
    'gap-seeds': { type: 'string', default: '200' },
  },
});
if (!values.site) throw new Error('usage: npm run bench-rank -- --site <id> [--trips 40] [--budget 200000] [--gap-seeds 200]');
const root = join(import.meta.dirname, '..');
const read = (p: string): unknown => JSON.parse(readFileSync(join(root, p), 'utf8'));
const loaded = loadProfiles(read('data/profiles.json'), read('data/unit-costs.json'));
if (!loaded.ok) throw new Error(loaded.errors.join('\n'));
const { config } = loaded.profiles;

// ------------------------------------------------------------------ 1. timing on the real graph
const graph = GraphFile.parse(read(`data/sites/${values.site}/graph.json`));
const campus = campusNetwork(graph.nodes, graph.edges, graph.meta.bbox);
const barriers = deriveOsmBarriers(graph, loaded.profiles);
const pois = (read(`data/sites/${values.site}/osm-pois.json`) as { pois: { kind: string; lat: number; lon: number }[] }).pois.filter((p) =>
  ['entrance', 'gate', 'bus_stop', 'amenity:library'].includes(p.kind),
);
const nearestNode = (p: { lat: number; lon: number }) =>
  campus.nodes.reduce((best, n) => (haversineM(p, n) < haversineM(p, best) ? n : best), campus.nodes[0]!);
const places = pois.map((p, i) =>
  Place.parse({
    id: `sim-place-${i}`,
    name: `Simulated ${p.kind} ${i}`,
    category: 'other',
    entrances: [{ nodeId: nearestNode(p).id, accessibleEntrance: true }],
    provenance: 'simulated',
  }),
);
const r = rng(2026);
const trips = Array.from({ length: Number(values.trips) }, (_, i) => {
  const a = Math.floor(r() * places.length);
  const b = (a + 1 + Math.floor(r() * (places.length - 1))) % places.length;
  return { id: `sim-trip-${i}`, from: places[a]!.id, to: places[b]!.id, weight: 1 };
});
const ctx = buildMetricsContext({
  // The whole graph: the campus subset alone is cut into pieces where edges cross the box edge.
  nodes: graph.nodes,
  edges: graph.edges,
  barriers,
  checks: [],
  places,
  trips,
  tripSets: [],
  config,
});
const budgetAED = Number(values.budget);
{
  // The dashboard's full recomputation for one slider position: ranking, four trip evaluations, route coverage.
  const ctxB = buildMetricsContext({ nodes: graph.nodes, edges: graph.edges, barriers, checks: [], places, trips, tripSets: [], config, bbox: graph.meta.bbox });
  const tb = performance.now();
  buildDashboard(ctxB, { budgetAED, weights: defaultWeights(ctxB) });
  console.log(`Dashboard recomputation (one slider position): ${(performance.now() - tb).toFixed(0)} ms`);
}
const t0 = performance.now();
const result = rankFixes(ctx, { budgetAED, now: () => performance.now() });
const ms = performance.now() - t0;
console.log(`SIMULATED places and trips (timing only, do not quote).`);
console.log(
  `Graph: ${graph.edges.length} edges (places snapped to the campus network); ${barriers.length} OSM-derived barriers, ${result.candidates} candidates; ` +
    `${places.length} places; ${trips.length} trips × 2 groups.`,
);
console.log(
  `rankFixes (budget ${budgetAED.toLocaleString('en')} AED): ${ms.toFixed(0)} ms total, of which ${result.timings.stepCheckMs.toFixed(0)} ms ` +
    `re-checking steps; ${result.timings.gainEvaluations} gain evaluations, ${result.timings.reroutes} trip re-routes.`,
);
console.log(
  `  plan: ${result.plan.length} steps, ${result.spentAED.toLocaleString('en')} AED, unlocked ${JSON.stringify(result.unlocked)}; ` +
    `later steps: ${result.more.length}; blocked today ${JSON.stringify(result.blockedToday)}.`,
);

// ------------------------------------------------------------------ 2. greedy vs brute force
const seeds = Number(values['gap-seeds']);
let compared = 0;
let optimal = 0;
let worst = 1;
let sumRatio = 0;
let bruteMs = 0;
let maxSubsets = 0;
for (let seed = 1; seed <= seeds; seed++) {
  const site = randomSite(seed, 12, config);
  const budget = 10000 + (seed % 5) * 10000;
  const g = rankFixes(site, { budgetAED: budget }).unlocked.optimistic;
  const tb = performance.now();
  const b = bruteForceBest(site, { budgetAED: budget });
  bruteMs += performance.now() - tb;
  maxSubsets = Math.max(maxSubsets, b.subsetsChecked);
  if (b.unlocked === 0) continue;
  compared++;
  const ratio = g / b.unlocked;
  sumRatio += ratio;
  worst = Math.min(worst, ratio);
  if (g === b.unlocked) optimal++;
}
console.log(
  `\nGreedy vs brute force on ${seeds} random sites (12 barriers each; budgets 10,000–50,000 AED): ` +
    `${compared} had something to unlock. Greedy matched the best plan on ${optimal} (${((100 * optimal) / compared).toFixed(1)} %); ` +
    `average ${((100 * sumRatio) / compared).toFixed(1)} % of the best; worst ${(100 * worst).toFixed(1)} %. ` +
    `Brute force: up to ${maxSubsets} subsets, ${(bruteMs / seeds).toFixed(0)} ms per site.`,
);
