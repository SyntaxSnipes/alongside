/**
 * Writes the simulated sample site's facts to data/sites/sample/ (graph.json, audit.json,
 * places.json). Everything is invented and labelled simulated. Then build its pack with
 *
 *   npm run make-sample-site && npm run build-pack -- --site sample
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { SAMPLE_SITE_ID, sampleAudit, sampleGraph, samplePlaces } from '../src/core/sample-site';

const ROOT = join(import.meta.dirname, '..');
const dir = join(ROOT, 'data', 'sites', SAMPLE_SITE_ID);
mkdirSync(dir, { recursive: true });
for (const [name, data] of [['graph.json', sampleGraph()], ['audit.json', sampleAudit()], ['places.json', samplePlaces()]] as const) {
  writeFileSync(join(dir, name), `${JSON.stringify(data, null, 1)}\n`);
  console.log(`Wrote ${relative(ROOT, join(dir, name))}`);
}
console.log('SIMULATED: every path, place, trip and barrier in this site is invented.');
