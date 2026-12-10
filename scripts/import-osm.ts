/**
 * One-time OpenStreetMap import for a site.
 *
 *   npm run import-osm -- --bbox 25.3027,55.4832,25.3193,55.5007 --name "American University of Sharjah" --site aus
 *   npm run import-osm -- --from-raw data/raw/aus-2026-12-10T133319Z.overpass.json   (offline re-run)
 *
 * Sends ONE request to the public Overpass API (no retries), saves the raw response under data/raw/
 * so later runs need no network, then writes data/sites/<site>/graph.json, coverage.json and
 * osm-pois.json. Overpass usage: one-off manual queries only (OSM wiki, read 2026-12-10).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { campusNetwork, coverageReport, formatCoverageTable } from '../src/core/coverage';
import { buildGraph, overpassQuery } from '../src/core/osm-graph';
import { BBox, GraphFile, OverpassResponse, formatZodError } from '../src/core/schema';

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const USER_AGENT = 'ButterflyNAV-import/0.1 (student hackathon project; one-off import)';
const ROOT = join(import.meta.dirname, '..');

interface RunMeta {
  bbox: BBox;
  name: string;
  site: string;
  query: string;
  fetchedAt: string;
}

function fail(message: string): never {
  console.error(`\nimport-osm: ${message}`);
  process.exit(1);
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function parseBBox(raw: string): BBox {
  const parts = raw.split(',').map((p) => Number(p.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) fail(`--bbox must be south,west,north,east; got "${raw}"`);
  const [south, west, north, east] = parts as [number, number, number, number];
  const r = BBox.safeParse({ south, west, north, east });
  if (!r.success) fail(`invalid --bbox:\n${formatZodError(r.error)}`);
  return r.data;
}

async function fetchOverpass(query: string): Promise<string> {
  console.log(`Querying ${OVERPASS_URL} (one request)…`);
  let res: Response;
  try {
    res = await fetch(OVERPASS_URL, {
      method: 'POST',
      headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(180_000),
    });
  } catch (err) {
    fail(`request failed: ${String(err)}`);
  }
  const text = await res.text();
  if (!res.ok) fail(`Overpass answered HTTP ${res.status}. Not retrying automatically.\n${text.slice(0, 500)}`);
  return text;
}

function writeJson(path: string, data: unknown, pretty: boolean): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(data, null, pretty ? 2 : undefined)}\n`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      bbox: { type: 'string' },
      name: { type: 'string' },
      site: { type: 'string' },
      'from-raw': { type: 'string' },
    },
  });

  let rawText: string;
  let rawPath: string;
  let meta: RunMeta;

  if (values['from-raw']) {
    rawPath = resolve(values['from-raw']);
    const metaPath = rawPath.replace(/\.overpass\.json$/, '.meta.json');
    if (!existsSync(rawPath)) fail(`no file ${rawPath}`);
    if (!existsSync(metaPath)) fail(`missing ${metaPath} (written alongside every raw download)`);
    rawText = readFileSync(rawPath, 'utf8');
    meta = JSON.parse(readFileSync(metaPath, 'utf8')) as RunMeta;
    console.log(`Re-running from saved response ${relative(ROOT, rawPath)} (no network).`);
  } else {
    if (!values.bbox || !values.name) fail('give --bbox and --name, or --from-raw <file>');
    const bbox = parseBBox(values.bbox);
    const site = values.site ?? slug(values.name);
    if (!/^[a-z0-9-]+$/.test(site)) fail(`--site must be lowercase letters, digits and hyphens; got "${site}"`);
    const query = overpassQuery(bbox);
    rawText = await fetchOverpass(query);
    meta = { bbox, name: values.name, site, query, fetchedAt: new Date().toISOString() };
    rawPath = ''; // set once the OSM timestamp is known
  }

  let json: unknown;
  try {
    json = JSON.parse(rawText);
  } catch {
    fail('response is not JSON (Overpass sometimes returns an HTML error page).');
  }
  const parsed = OverpassResponse.safeParse(json);
  if (!parsed.success) fail(`response does not look like Overpass JSON:\n${formatZodError(parsed.error)}`);
  const raw = parsed.data;

  if (!values['from-raw']) {
    const stamp = raw.osm3s.timestamp_osm_base.replace(/:/g, '');
    const base = join(ROOT, 'data', 'raw', `${meta.site}-${stamp}`);
    rawPath = `${base}.overpass.json`;
    mkdirSync(dirname(rawPath), { recursive: true });
    writeFileSync(rawPath, rawText);
    writeJson(`${base}.meta.json`, meta, true);
    writeFileSync(`${base}.overpassql`, `${meta.query}\n`);
    console.log(`Saved raw response to ${relative(ROOT, rawPath)}`);
  }

  const { graph, report, pois } = buildGraph(raw, {
    siteId: meta.site,
    areaName: meta.name,
    bbox: meta.bbox,
    rawFile: relative(ROOT, rawPath),
    importedAt: new Date().toISOString(),
  });
  const checked = GraphFile.safeParse(graph);
  if (!checked.success) fail(`built graph failed validation:\n${formatZodError(checked.error)}`);

  const coverage = coverageReport(graph.nodes, graph.edges);
  const campus = campusNetwork(graph.nodes, graph.edges, meta.bbox);
  const campusCoverage = coverageReport(campus.nodes, campus.edges);
  const siteDir = join(ROOT, 'data', 'sites', meta.site);
  const osmNote = { attribution: '© OpenStreetMap contributors', license: 'ODbL-1.0', extractTimestamp: raw.osm3s.timestamp_osm_base };
  writeJson(join(siteDir, 'graph.json'), graph, false);
  writeJson(join(siteDir, 'coverage.json'), {
      ...osmNote,
      bbox: meta.bbox,
      import: report,
      campusCoverageRule: 'edges in the largest connected network whose midpoint lies inside the bbox',
      campusCoverage,
      coverage,
    }, true);
  writeJson(join(siteDir, 'osm-pois.json'), { ...osmNote, pois }, true);

  const big = report.components[0];
  console.log(`
${meta.name}: OSM data as of ${raw.osm3s.timestamp_osm_base}
Ways fetched ${report.waysFetched}, used ${report.waysUsed}; excluded: ${Object.entries(report.excluded)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${k} ${n}`)
    .join(', ') || 'none'}
Graph: ${report.nodes} nodes, ${report.edges} edges, ${(report.totalLengthM / 1000).toFixed(2)} km
Components: ${report.components.length}; largest ${big ? `${big.edgeCount} edges, ${(big.lengthM / 1000).toFixed(2)} km` : '-'}; others total ${(
    report.components.slice(1).reduce((s, c) => s + c.lengthM, 0) / 1000
  ).toFixed(2)} km (dropped later by build-pack unless joined by manual edges)
Area outlines used as rings: ${report.areaOutlines}; self-loops skipped ${report.selfLoopsSkipped}; zero-length skipped ${report.zeroLengthSkipped}
Unreadable tag values: ${report.unrecognised.length ? report.unrecognised.map((u) => `${u.key}=${u.value} ×${u.count}`).join(', ') : 'none'}
Candidate places in osm-pois.json: ${pois.length}

CAMPUS NETWORK (quote these): largest connected network, edge midpoint inside the bbox
${formatCoverageTable(campusCoverage)}

WHOLE IMPORT (includes road tails outside the bbox and disconnected fragments)
${formatCoverageTable(coverage)}

Wrote ${relative(ROOT, siteDir)}/graph.json, coverage.json, osm-pois.json
Map data © OpenStreetMap contributors, ODbL.`);
}

await main();
