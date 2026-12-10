/**
 * Builds data/sites/<site>/pack.json from the site's facts:
 *   graph.json   (npm run import-osm, or the simulated sample generator)
 *   audit.json   (npm run import-audit; optional)
 *   places.json  (written by the team; without it the pack has no places or trips)
 * and data/profiles.json + data/unit-costs.json for every interpretation.
 *
 *   npm run build-pack -- --site aus [--allow-simulated]
 *
 * Exit code 1 if anything is refused, so nobody ships a half-built pack.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { AUDIT_DEFAULTS } from '../src/core/audit-config';
import { buildPack } from '../src/core/build-pack';
import { loadProfiles } from '../src/core/profiles';
import { AuditFile, GraphFile, PlacesFile, formatZodError } from '../src/core/schema';
import { locationIsGuess, locationToConfirm } from '../src/core/places';

const ROOT = join(import.meta.dirname, '..');

function fail(message: string): never {
  console.error(`\nbuild-pack: ${message}`);
  process.exit(1);
}

function readValid<T>(path: string, schema: { safeParse(x: unknown): { success: true; data: T } | { success: false; error: Parameters<typeof formatZodError>[0] } }): T {
  const r = schema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!r.success) fail(`${relative(ROOT, path)} is invalid:\n${formatZodError(r.error)}`);
  return r.data;
}

function main(): void {
  const { values } = parseArgs({ options: { site: { type: 'string' }, 'allow-simulated': { type: 'boolean', default: false } } });
  const site = values.site;
  if (!site || !/^[a-z0-9-]+$/.test(site)) fail('give --site <id>, e.g. --site aus');
  const dir = join(ROOT, 'data', 'sites', site);
  const graphPath = join(dir, 'graph.json');
  if (!existsSync(graphPath)) fail(`no ${relative(ROOT, graphPath)}; run npm run import-osm first`);

  const graph = readValid(graphPath, GraphFile);
  const auditPath = join(dir, 'audit.json');
  const audit = existsSync(auditPath) ? readValid(auditPath, AuditFile) : undefined;
  const placesPath = join(dir, 'places.json');
  const places = existsSync(placesPath)
    ? readValid(placesPath, PlacesFile)
    : PlacesFile.parse({ kind: 'butterflynav-places', siteId: site, places: [], trips: [], tripSets: [] });
  const loaded = loadProfiles(
    JSON.parse(readFileSync(join(ROOT, 'data', 'profiles.json'), 'utf8')),
    JSON.parse(readFileSync(join(ROOT, 'data', 'unit-costs.json'), 'utf8')),
  );
  if (!loaded.ok) fail(`data/profiles.json or data/unit-costs.json is invalid:\n${loaded.errors.join('\n')}`);

  const { pack, report } = buildPack({
    graph,
    ...(audit && { audit }),
    places,
    profiles: loaded.profiles,
    builtAt: new Date().toISOString(),
    maxSnapM: AUDIT_DEFAULTS.maxSnapM.value,
    duplicateRadiusM: AUDIT_DEFAULTS.duplicateRadiusM.value,
    bentRatio: AUDIT_DEFAULTS.bentStretchRatio.value,
    allowSimulated: values['allow-simulated'],
  });

  console.log(`\nSite pack: ${site}${graph.meta.osm ? '' : '   (SIMULATED graph: not OpenStreetMap data)'}`);
  if (!audit) console.log(`  No ${relative(ROOT, auditPath)}: OSM-derived barriers only, no checked paths.`);
  if (!existsSync(placesPath)) console.log(`  No ${relative(ROOT, placesPath)}: no places or trips, so no trip figures.`);
  console.log(`  Barriers: ${report.osmBarriers} from OSM tags, ${report.auditBarriers} from the audit`);
  if (report.superseded.length > 0) {
    console.log(`  ${report.superseded.length} OSM estimate(s) replaced by an audit record of the same type nearby:`);
    for (const s of report.superseded) console.log(`    ${s.osmBarrierId} → ${s.auditBarrierId} (${s.distanceM.toFixed(1)} m)`);
  }
  console.log(`  Checked stretches: ${report.checksResolved} → ${report.segmentChecks} checked path segment(s)`);
  if (report.entranceSnaps.length > 0) {
    const conf = new Map(places.places.map((p) => [p.id, p.coordConfidence]));
    const guess = new Map(places.places.map((p) => [p.id, p]));
    console.log(`  Entrances given as coordinates: ${report.entranceSnaps.length} (limit ${AUDIT_DEFAULTS.maxSnapM.value} m to the nearest path)`);
    console.log(`    ${'place'.padEnd(24)} ${'entrance'.padEnd(26)} ${'to path'.padStart(8)} ${'to join'.padStart(8)}  confidence`);
    for (const e of report.entranceSnaps) {
      const p = guess.get(e.place)!;
      const flag = locationIsGuess(p) ? '  GUESS: CHECK ON CAMPUS' : locationToConfirm(p) ? '  location to confirm' : '';
      console.log(
        `    ${e.place.padEnd(24)} ${(e.entrance ?? '').slice(0, 26).padEnd(26)} ${`${e.pathM.toFixed(1)} m`.padStart(8)} ${`${e.nodeM.toFixed(1)} m`.padStart(8)}  ${conf.get(e.place) ?? '-'}${flag}`,
      );
    }
  }
  for (const s of report.skipped) console.log(`  skipped ${s.reason}`);
  for (const w of report.warnings) console.log(`  warning ${w}`);
  if (!pack) {
    for (const e of report.errors) console.error(`  ERROR   ${e}`);
    fail(`${report.errors.length} error(s); no pack written`);
  }
  const out = join(dir, 'pack.json');
  writeFileSync(out, `${JSON.stringify(pack)}\n`);
  const simulated = pack.barriers.some((b) => b.provenance === 'simulated') || pack.places.some((p) => p.provenance === 'simulated') || !pack.meta.osm;
  console.log(`\nWrote ${relative(ROOT, out)} (${(readFileSync(out).length / 1024).toFixed(0)} KiB)${simulated ? '   CONTAINS SIMULATED DATA' : ''}`);
  if (pack.meta.osm) console.log('© OpenStreetMap contributors (ODbL)');
}

main();
