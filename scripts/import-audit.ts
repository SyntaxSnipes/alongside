/**
 * Imports audit files (templates/audit.csv format, or JSON exports from the app) for a site,
 * checks every row, merges teammates' files and writes data/sites/<site>/audit.json.
 *
 *   npm run import-audit -- --site aus data/sites/aus/audits/*.csv
 *
 * Rows with errors are left out and listed with their file, row and column. Possible duplicates
 * are listed, never deleted. Exit code 1 if any errors, so nobody misses them.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { AUDIT_DEFAULTS } from '../src/core/audit-config';
import { parseAuditCsv, readAuditJson, type AuditIssue } from '../src/core/audit-csv';
import { mergeAudits } from '../src/core/audit-merge';
import { GraphFile, formatZodError, type AuditFile } from '../src/core/schema';
import { buildSnapIndex } from '../src/core/snap';

const ROOT = join(import.meta.dirname, '..');

function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function fail(message: string): never {
  console.error(`\nimport-audit: ${message}`);
  process.exit(1);
}

function describe(i: AuditIssue): string {
  const where = [i.row !== undefined ? `row ${i.row}` : '', i.recordId ?? '', i.column ? `[${i.column}]` : ''].filter(Boolean).join(' ');
  return `  ${i.severity === 'error' ? 'ERROR  ' : 'warning'} ${where ? `${where}: ` : ''}${i.message}`;
}

function main(): void {
  const { values, positionals } = parseArgs({ options: { site: { type: 'string' } }, allowPositionals: true });
  const site = values.site;
  if (!site || !/^[a-z0-9-]+$/.test(site)) fail('give --site <id>, e.g. --site aus');
  if (positionals.length === 0) fail('give one or more audit files (.csv or .json)');

  const graphPath = join(ROOT, 'data', 'sites', site, 'graph.json');
  let graph: GraphFile | undefined;
  if (existsSync(graphPath)) {
    const r = GraphFile.safeParse(JSON.parse(readFileSync(graphPath, 'utf8')));
    if (!r.success) fail(`${relative(ROOT, graphPath)} is invalid:\n${formatZodError(r.error)}`);
    graph = r.data;
  } else {
    console.warn(`No ${relative(ROOT, graphPath)}: skipping "outside the site" and "far from any path" checks.`);
  }

  const importedAt = new Date().toISOString();
  const files: AuditFile[] = [];
  const allIssues: AuditIssue[] = [];
  const rowOf = new Map<string, { source: string; row: number }>();

  for (const path of positionals) {
    const name = basename(path);
    if (!existsSync(path)) fail(`no file ${path}`);
    const text = readFileSync(path, 'utf8');
    if (path.toLowerCase().endsWith('.json')) {
      const r = readAuditJson(text);
      if (!r.file) {
        allIssues.push({ severity: 'error', source: name, message: `invalid audit JSON:\n${r.error}` });
        continue;
      }
      if (r.file.siteId !== site) {
        allIssues.push({ severity: 'error', source: name, message: `belongs to site "${r.file.siteId}", not "${site}"; skipped` });
        continue;
      }
      files.push(r.file);
    } else {
      const parsed = parseAuditCsv(text, {
        siteId: site,
        source: name,
        ...(graph && { bbox: graph.meta.bbox }),
        today: localDate(),
        importedAt,
      });
      files.push(parsed.file);
      allIssues.push(...parsed.issues);
      for (const [id, row] of Object.entries(parsed.rowOf)) rowOf.set(id, { source: name, row });
    }
  }

  const merge = mergeAudits(files, AUDIT_DEFAULTS.duplicateRadiusM.value);
  if (!merge.merged) fail(merge.issues.map((i) => i.message).join('\n'));
  const audit = merge.merged;

  // Placement: how far each recorded point is from the nearest path.
  const placement: AuditIssue[] = [];
  let snapMs = 0;
  let snapped = 0;
  if (graph) {
    const t0 = performance.now();
    const index = buildSnapIndex(graph.edges, graph.meta.projection);
    const maxM = AUDIT_DEFAULTS.maxSnapM.value;
    const check = (id: string, p: { lat: number; lon: number } | undefined, label: string) => {
      if (!p) return;
      snapped++;
      if (!index.nearest(p, maxM)) {
        const at = rowOf.get(id);
        placement.push({
          severity: 'warning',
          source: at?.source ?? '',
          ...(at && { row: at.row }),
          recordId: id,
          message: `${label} is more than ${maxM} m from any mapped path; check the coordinates, or the path may be missing from OSM`,
        });
      }
    };
    for (const o of audit.observations) check(o.id, o.location.from, 'point');
    for (const c of audit.checks) {
      check(c.id, c.from, 'start');
      check(c.id, c.to, 'end');
    }
    snapMs = performance.now() - t0;
  }

  const out = join(ROOT, 'data', 'sites', site, 'audit.json');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(audit, null, 2)}\n`);

  // ---- report
  const issues = [...allIssues, ...placement];
  const bySource = new Map<string, AuditIssue[]>();
  for (const i of issues) bySource.set(i.source, [...(bySource.get(i.source) ?? []), i]);
  // Errors print in full. A warning repeated on many rows prints 3 times, then a count,
  // so a few errors are never buried under hundreds of identical warnings.
  const SHOW_SAME_WARNING = 3;
  for (const [source, list] of bySource) {
    console.log(`\n${source || '(placement)'}`);
    const shown = new Map<string, number>();
    for (const i of list.sort((a, b) => (a.row ?? 0) - (b.row ?? 0))) {
      if (i.severity === 'warning') {
        const n = (shown.get(i.message) ?? 0) + 1;
        shown.set(i.message, n);
        if (n > SHOW_SAME_WARNING) continue;
      }
      console.log(describe(i));
    }
    for (const [message, n] of shown) {
      if (n > SHOW_SAME_WARNING) console.log(`  … and ${n - SHOW_SAME_WARNING} more rows with the warning "${message}"`);
    }
  }
  for (const i of merge.issues) console.log(`  ERROR   ${i.message}`);

  const errors = issues.filter((i) => i.severity === 'error').length + merge.issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.length - issues.filter((i) => i.severity === 'error').length;
  const unplaced = audit.observations.filter((o) => !o.location.from).map((o) => o.id);
  console.log(`
Rows read: ${audit.sources.reduce((s, f) => s + f.rows, 0)} from ${audit.sources.length} file(s)
Imported: ${audit.observations.length} barrier observations, ${audit.checks.length} checked stretches
Errors: ${errors} (those rows are left out)   Warnings: ${warnings}
Unplaced (location note only): ${unplaced.length ? unplaced.join(', ') : 'none'}
Identical in more than one file (kept once): ${merge.reimported.length ? merge.reimported.join(', ') : 'none'}
Possible duplicates (same type within ${AUDIT_DEFAULTS.duplicateRadiusM.value} m, placeholder radius): ${
    merge.duplicates.length ? merge.duplicates.map((d) => `${d.a} ~ ${d.b} ${d.type} ${d.distanceM} m`).join('; ') : 'none'
  }
Snapping: ${graph ? `${snapped} points against ${graph.edges.length} edges in ${snapMs.toFixed(0)} ms` : 'skipped (no graph)'}
Wrote ${relative(ROOT, out)}`);
  if (errors > 0) process.exit(1);
}

main();
