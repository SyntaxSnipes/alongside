/**
 * Writes data/sites/aus-demo/pack.json from the real AUS pack plus invented path checks
 * (src/core/demo-pack.ts). The real pack is only read. Run after rebuilding the AUS pack:
 *
 *   npm run build-pack -- --site aus && npm run make-aus-demo
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DEMO_SITE_ID, makeDemoPack } from '../src/core/demo-pack';
import { SitePack } from '../src/core/schema';

const ROOT = join(import.meta.dirname, '..');
const base = SitePack.parse(JSON.parse(readFileSync(join(ROOT, 'data', 'sites', 'aus', 'pack.json'), 'utf8')));
const demo = makeDemoPack(base);
const dir = join(ROOT, 'data', 'sites', DEMO_SITE_ID);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'pack.json'), `${JSON.stringify(demo)}\n`);
console.log(`Wrote ${relative(ROOT, join(dir, 'pack.json'))}: ${demo.checks.length - base.checks.length} SIMULATED path checks (illustrative demo data, not surveyed)`);
console.log('© OpenStreetMap contributors (ODbL)');
