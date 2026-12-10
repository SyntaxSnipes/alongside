// Reproducible routing figures for a site: confidence labels before any audit, and how long
// routing takes. Usage: npm run bench-route -- --site aus [--pairs 200]
// Reads data/sites/<site>/graph.json, data/profiles.json and data/unit-costs.json; writes nothing.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { edgeConfidence, type Confidence } from '../src/core/confidence';
import { campusNetwork } from '../src/core/coverage';
import { deriveOsmBarriers } from '../src/core/interpret';
import { loadProfiles } from '../src/core/profiles';
import { buildCostModel, buildRoutingGraph, routeTrip, type TripOutcome, type UnknownMode } from '../src/core/route';
import { GraphFile, ProfileId } from '../src/core/schema';

const { values } = parseArgs({ options: { site: { type: 'string' }, pairs: { type: 'string', default: '200' } } });
if (!values.site) throw new Error('usage: npm run bench-route -- --site <id> [--pairs 200]');
const root = join(import.meta.dirname, '..');
const read = (p: string): unknown => JSON.parse(readFileSync(join(root, p), 'utf8'));

const graph = GraphFile.parse(read(`data/sites/${values.site}/graph.json`));
const loaded = loadProfiles(read('data/profiles.json'), read('data/unit-costs.json'));
if (!loaded.ok) throw new Error(loaded.errors.join('\n'));
const { config } = loaded.profiles;

const barriers = deriveOsmBarriers(graph, loaded.profiles);
const confidence = edgeConfidence({ nodes: graph.nodes, edges: graph.edges, barriers, checks: [], config });
const campus = campusNetwork(graph.nodes, graph.edges, graph.meta.bbox);

console.log(`Site ${graph.meta.siteId}: ${graph.edges.length} edges; campus network ${campus.edges.length} edges.`);
console.log(`OSM-derived barriers: ${barriers.length}. Audit checks: 0 (before the walk).\n`);
console.log('Confidence on the campus network, by length (no audit yet):');
for (const p of ProfileId.options) {
  const len: Record<Confidence, number> = { verified: 0, estimated: 0, unknown: 0 };
  const cnt: Record<Confidence, number> = { verified: 0, estimated: 0, unknown: 0 };
  for (const e of campus.edges) {
    const c = confidence.get(e.id)![p];
    len[c] += e.lengthM;
    cnt[c] += 1;
  }
  const total = len.verified + len.estimated + len.unknown;
  const pct = (c: Confidence) => `${((100 * len[c]) / total).toFixed(1)}% (${cnt[c]} edges)`;
  console.log(`  ${p.padEnd(10)} verified ${pct('verified')}, estimated ${pct('estimated')}, unknown ${pct('unknown')}`);
}

// Seeded random pairs of campus-network nodes, so every run times the same trips.
let seed = 12345;
const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const campusNodeIds = campus.nodes.map((n) => n.id);
const pairs: [string, string][] = Array.from({ length: Number(values.pairs) }, () => [
  campusNodeIds[Math.floor(rand() * campusNodeIds.length)]!,
  campusNodeIds[Math.floor(rand() * campusNodeIds.length)]!,
]);

let t = performance.now();
const g = buildRoutingGraph(graph);
console.log(`\nCompact graph built in ${(performance.now() - t).toFixed(1)} ms.`);
const detour = config.thresholds.detourRatio.value;
for (const mode of ['passable', 'penalty', 'blocked'] as UnknownMode[]) {
  for (const p of ProfileId.options) {
    t = performance.now();
    const model = buildCostModel(g, barriers, confidence, p, config, { unknownMode: mode });
    const buildMs = performance.now() - t;
    const outcomes: Record<TripOutcome, number> = { passable: 0, too_long: 0, no_route: 0, disconnected: 0 };
    t = performance.now();
    for (const [a, b] of pairs) outcomes[routeTrip(g, model, confidence, [a], [b], detour).outcome] += 1;
    const ms = performance.now() - t;
    console.log(
      `  ${mode.padEnd(8)} ${p.padEnd(10)} cost model ${buildMs.toFixed(1)} ms; ${pairs.length} trips in ${ms.toFixed(0)} ms ` +
        `(${(ms / pairs.length).toFixed(2)} ms each). ${JSON.stringify(outcomes)}`,
    );
  }
}
console.log('\nRandom node pairs are not real trips: these outcomes are for timing, not for quoting.');
