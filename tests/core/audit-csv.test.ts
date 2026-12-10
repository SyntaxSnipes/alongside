import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUDIT_CSV_COLUMNS, auditToCsv, parseAuditCsv, readAuditJson, suggest, type AuditCsvColumn } from '../../src/core/audit-csv';
import { toCsv } from '../../src/core/csv';
import { Aspect } from '../../src/core/schema';

type Row = Partial<Record<AuditCsvColumn, string>>;

const AUS_BBOX = { south: 25.3027, west: 55.4832, north: 25.3193, east: 55.5007 };
const opts = { siteId: 'aus', source: 'test.csv', bbox: AUS_BBOX, today: '2026-12-11', importedAt: '2026-12-11T10:00:00Z' };

const csvOf = (rows: Row[]) => toCsv([[...AUDIT_CSV_COLUMNS], ...rows.map((r) => AUDIT_CSV_COLUMNS.map((c) => r[c] ?? ''))]);
const run = (rows: Row[]) => parseAuditCsv(csvOf(rows), opts);
const errors = (r: ReturnType<typeof run>) => r.issues.filter((i) => i.severity === 'error').map((i) => i.message);
const warnings = (r: ReturnType<typeof run>) => r.issues.filter((i) => i.severity === 'warning').map((i) => i.message);

const barrier: Row = {
  record_id: 'MA-001', record_type: 'barrier', date: '2026-12-11', auditor: 'MA',
  lat: '25.3112', lon: '55.4920', gps_accuracy_m: '6', location_note: 'outside library',
  barrier_type: 'kerb_not_dropped', height_cm: '14', verification: 'verified',
};
const checked: Row = {
  record_id: 'MA-002', record_type: 'checked', date: '2026-12-11', auditor: 'MA',
  lat: '25.3112', lon: '55.4920', to_lat: '25.3118', to_lon: '55.4925', aspects: 'all', verification: 'verified',
};

describe('parseAuditCsv: the guide examples', () => {
  const guide = readFileSync(join(import.meta.dirname, '../../docs/AUDIT_GUIDE.md'), 'utf8');
  const r = parseAuditCsv(guide.split('```')[1]!.trim(), opts);

  it('imports all four rows with no errors', () => {
    expect(errors(r)).toEqual([]);
    expect(r.file.observations.map((o) => o.id)).toEqual(['EX-001', 'EX-003', 'EX-004']);
    expect(r.file.checks.map((c) => c.id)).toEqual(['EX-002']);
    expect(r.file.sources[0]!.rows).toBe(4);
  });

  it('raises no warnings either', () => {
    expect(r.issues).toEqual([]);
  });

  it('warns, but keeps the row, when a barrier has a location note and no coordinates', () => {
    const lines = guide.split('```')[1]!.trim().split('\n');
    const unplaced = lines[4]!.replace('25.31010,55.48900', ',');
    const r2 = parseAuditCsv([lines[0], unplaced].join('\n'), opts);
    expect(r2.issues).toEqual([
      expect.objectContaining({ severity: 'warning', recordId: 'EX-004', row: 2, message: expect.stringContaining('unplaced') }),
    ]);
    expect(r2.file.observations[0]!.location).toEqual({ note: 'steps up to the east entrance of building C', method: 'csv' });
  });

  it('maps each column into the observation', () => {
    const ex1 = r.file.observations[0]!;
    expect(ex1).toMatchObject({
      type: 'kerb_not_dropped',
      measured: { heightCm: 14 },
      location: { from: { lat: 25.3112, lon: 55.492, accuracyM: 6 }, method: 'csv', note: 'north kerb of crossing outside the library' },
      recorded: { date: '2026-12-11', auditor: 'EX' },
      verification: { status: 'verified', date: '2026-12-11', auditor: 'EX' },
      provenance: 'audit',
      photoRef: 'IMG_0101.jpg',
    });
    expect(r.file.observations[1]!.measured).toEqual({ lengthM: 30 });
    expect(r.file.observations[2]!.verification).toEqual({ status: 'estimated', basis: 'memory' });
    expect(r.file.checks[0]!.aspects).toEqual(Aspect.options);
    expect(r.rowOf).toEqual({ 'EX-001': 2, 'EX-002': 3, 'EX-003': 4, 'EX-004': 5 });
  });

  it('round-trips: CSV → AuditFile → CSV → AuditFile is unchanged', () => {
    const again = parseAuditCsv(auditToCsv(r.file), opts);
    expect(again.file.observations).toEqual(r.file.observations);
    expect(again.file.checks).toEqual(r.file.checks);
  });
});

describe('parseAuditCsv: errors (row left out)', () => {
  it.each<[string, Row, string]>([
    ['unknown type with a hint', { ...barrier, barrier_type: 'kerb' }, 'unknown barrier_type "kerb"; did you mean kerb_not_dropped?'],
    ['units in a number', { ...barrier, height_cm: '14 cm' }, '"14 cm": write the number only, e.g. 14'],
    ['decimal comma', { ...barrier, height_cm: '0,6' }, '"0,6": use a dot for decimals, e.g. 0.6'],
    ['bad date', { ...barrier, date: '11/12/2026' }, 'date "11/12/2026" must be YYYY-MM-DD, e.g. 2026-12-11'],
    ['bad initials', { ...barrier, auditor: 'M' }, 'auditor "M" must be 2 to 4 letters (initials)'],
    ['blank verification', { ...barrier, verification: '' }, 'write verified (seen on site) or estimated'],
    ['estimated without basis', { ...barrier, verification: 'estimated' }, 'estimated rows need estimate_basis: osm_tags, desk_audit, imagery, memory, user_report, other'],
    ['other without notes', { ...barrier, barrier_type: 'other' }, 'barrier_type other needs notes describing the barrier'],
    ['no position at all', { ...barrier, lat: '', lon: '', location_note: '' }, 'give coordinates (lat, lon) or a location_note'],
    ['half a coordinate', { ...barrier, lon: '' }, 'give both lat and lon, or neither'],
    ['negative width', { ...barrier, barrier_type: 'narrow_or_obstruction', clear_width_cm: '-5', height_cm: '' }, 'clear_width_cm must be more than 0'],
    ['fractional steps', { ...barrier, barrier_type: 'steps_no_ramp', step_count: '2.5', height_cm: '' }, 'step_count must be a whole number above 0'],
    ['bad record type', { ...barrier, record_type: 'barier' }, 'record_type "barier" must be barrier or checked'],
    ['checked with a type', { ...checked, barrier_type: 'closure' }, 'checked rows have no barrier_type; record the barrier on its own row'],
    ['checked, estimated, no basis', { ...checked, verification: 'estimated' }, 'estimated rows need estimate_basis: osm_tags, desk_audit, imagery, memory, user_report, other'],
    ['checked without start', { ...checked, lat: '', lon: '' }, 'checked rows need start coordinates (lat, lon)'],
    ['unknown aspect with a hint', { ...checked, aspects: 'kerbs;slope' }, 'unknown aspect "kerbs"; did you mean kerb?'],
    ['no aspects', { ...checked, aspects: '' }, 'write all, or the aspects you checked separated by ;'],
  ])('%s', (_, row, message) => {
    const r = run([row]);
    expect(errors(r)).toContain(message);
    expect(r.file.observations.length + r.file.checks.length).toBe(0);
  });

  it('rejects a repeated record_id and names the first row', () => {
    const r = run([barrier, { ...barrier }]);
    expect(errors(r)).toEqual(['record_id "MA-001" is already used on row 2']);
    expect(r.file.observations).toHaveLength(1);
  });

  it('gives row, record id and column with each issue', () => {
    const r = run([barrier, { ...barrier, record_id: 'MA-003', height_cm: 'x' }]);
    expect(r.issues).toEqual([
      { severity: 'error', source: 'test.csv', row: 3, recordId: 'MA-003', column: 'height_cm', message: '"x" is not a number' },
    ]);
  });

  it('stops with one clear message when columns are missing', () => {
    const r = parseAuditCsv('record_id,record_type\nMA-1,barrier\n', opts);
    expect(errors(r)).toHaveLength(1);
    expect(errors(r)[0]).toMatch(/^missing column\(s\): date, auditor, .* Copy the header row from templates\/audit\.csv$/);
  });

  it('reports an unreadable file', () => {
    expect(errors(parseAuditCsv('a,"b\n', opts))).toEqual(['cannot read the file: a quote opened on line 1 is never closed']);
    expect(errors(parseAuditCsv('', opts))).toEqual(['the file is empty']);
  });
});

describe('parseAuditCsv: warnings (row kept)', () => {
  it.each<[string, Row, string]>([
    ['swapped coordinates', { ...barrier, lat: '55.4920', lon: '25.3112' }, 'lat and lon look swapped'],
    ['outside the site', { ...barrier, lat: '25.2000' }, 'lat, lon is outside the site area'],
    ['implausible measurement', { ...barrier, height_cm: '450' }, 'height 450 cm is over 3 m; check the unit is cm'],
    ['measurement not used for this type', { ...barrier, length_m: '3' }, 'length_m is not usually recorded for kerb_not_dropped; kept'],
    ['initials mismatch', { ...barrier, auditor: 'SK' }, 'record_id starts with MA but auditor is SK'],
    ['future date', { ...barrier, date: '2026-12-12' }, 'date 2026-12-12 is in the future'],
    ['checked without end', { ...checked, to_lat: '', to_lon: '' }, 'no end point (to_lat, to_lon): treated as a check of the nearest path only'],
    ['aspects on a barrier', { ...barrier, aspects: 'all' }, 'aspects are only used on checked rows; ignored'],
  ])('%s', (_, row, message) => {
    const r = run([row]);
    expect(errors(r)).toEqual([]);
    expect(warnings(r)).toContain(message);
    expect(r.file.observations.length + r.file.checks.length).toBe(1);
  });

  it('accepts lower-case initials, types and keywords', () => {
    const r = run([{ ...barrier, auditor: 'ma', barrier_type: 'KERB_NOT_DROPPED', verification: 'Verified' }]);
    expect(errors(r)).toEqual([]);
    expect(r.file.observations[0]!.recorded.auditor).toBe('MA');
  });

  it('reads an aspect list and ignores repeats', () => {
    const r = run([{ ...checked, aspects: 'kerb; slope;kerb' }]);
    expect(r.file.checks[0]!.aspects).toEqual(['kerb', 'slope']);
  });
});

describe('parseAuditCsv: file format tolerance', () => {
  it('skips blank spreadsheet rows and accepts columns in any order and case', () => {
    const cols = [...AUDIT_CSV_COLUMNS].reverse();
    const text = toCsv([cols.map((c) => c.toUpperCase()), cols.map((c) => barrier[c] ?? ''), cols.map(() => '')]);
    const r = parseAuditCsv(text, opts);
    expect(errors(r)).toEqual([]);
    expect(r.file.observations).toHaveLength(1);
    expect(r.file.sources[0]!.rows).toBe(1);
  });

  it('reads semicolon files and warns about unknown extra columns', () => {
    const header = [...AUDIT_CSV_COLUMNS, 'my_extra'];
    const text = toCsv([header, header.map((c) => (barrier as Record<string, string>)[c] ?? '')], ';');
    const r = parseAuditCsv(text, opts);
    expect(errors(r)).toEqual([]);
    expect(warnings(r)).toEqual(['ignored unknown column(s): my_extra']);
  });

  it('marks records as simulated when asked', () => {
    const r = parseAuditCsv(csvOf([barrier, checked]), { ...opts, provenance: 'simulated' });
    expect(r.file.observations[0]!.provenance).toBe('simulated');
    expect(r.file.checks[0]!.provenance).toBe('simulated');
  });
});

describe('suggest', () => {
  it('prefers a unique substring match, then a small edit distance', () => {
    expect(suggest('steps', ['steps_no_ramp', 'slope_steep'])).toBe('steps_no_ramp');
    expect(suggest('slpe', Aspect.options)).toBe('slope');
    expect(suggest('zzzzzzz', Aspect.options)).toBeUndefined();
  });
});

describe('readAuditJson', () => {
  it('accepts a valid audit file and rejects a broken one readably', () => {
    const good = run([barrier, checked]).file;
    expect(readAuditJson(JSON.stringify(good)).file).toEqual(good);
    expect(readAuditJson('{').error).toBe('not valid JSON');
    const dup = { ...good, checks: [{ ...good.checks[0]!, id: 'MA-001' }] };
    expect(readAuditJson(JSON.stringify(dup)).error).toContain('duplicate record id "MA-001"');
  });
});

describe('parseAuditCsv: desk audit', () => {
  const barrier = { record_id: 'MA-001', record_type: 'barrier', date: '2026-12-11', auditor: 'MA', lat: '25.3112', lon: '55.4920', barrier_type: 'kerb_not_dropped', verification: 'estimated', estimate_basis: 'desk audit', notes: 'street-level imagery, March 2023' };
  const checked = { record_id: 'MA-002', record_type: 'checked', date: '2026-12-11', auditor: 'MA', lat: '25.3112', lon: '55.4920', to_lat: '25.3118', to_lon: '55.4925', aspects: 'steps;kerb', verification: 'estimated', estimate_basis: 'desk_audit' };

  it('barrier and checked rows can be estimated from a desk audit ("desk audit" or desk_audit)', () => {
    const r = run([barrier, checked]);
    expect(errors(r)).toEqual([]);
    expect(r.file.observations[0]!.verification).toEqual({ status: 'estimated', basis: 'desk_audit' });
    expect(r.file.checks[0]!.check).toEqual({ status: 'estimated', basis: 'desk_audit' });
  });

  it('round trip: an estimated check exports as estimated and imports back unchanged', () => {
    const r = run([checked]);
    const back = parseAuditCsv(auditToCsv(r.file), opts);
    expect(back.file.checks).toEqual(r.file.checks);
  });
});
