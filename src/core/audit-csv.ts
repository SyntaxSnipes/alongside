import { barrierTypeInfo, type MeasureField } from './barrier-types';
import { parseCsv, toCsv } from './csv';
import {
  Aspect,
  AuditFile,
  BarrierObservation,
  BarrierType,
  CheckObservation,
  EstimateBasis,
  IsoDate,
  formatZodError,
  type BBox,
  type Measured,
} from './schema';
import { PACK_SCHEMA_VERSION } from './version';

// Reads templates/audit.csv-format files into audit observations, and writes them back.
// One format for paper/spreadsheet audits and for CSV exports from the app.

export const AUDIT_CSV_COLUMNS = [
  'record_id', // initials + number, e.g. MA-001; unique across the team
  'record_type', // barrier | checked
  'date', // YYYY-MM-DD
  'auditor', // 2 to 4 capital letters
  'lat', // barrier position, or start of a checked stretch
  'lon',
  'gps_accuracy_m',
  'to_lat', // end of a checked stretch or of a long barrier
  'to_lon',
  'location_note', // words, for when GPS is off
  'barrier_type', // id from src/core/barrier-types.ts; blank for checked rows
  'gradient_pct',
  'clear_width_cm',
  'height_cm', // kerb height or headroom, depending on barrier_type
  'step_count',
  'length_m',
  'aspects', // checked rows: "all" or a ;-separated list of aspects
  'verification', // verified | estimated
  'estimate_basis', // desk_audit | imagery | memory | osm_tags | user_report | other (estimated rows only)
  'photo_file',
  'edge_id', // filled by the app on export; leave blank on paper
  'notes',
] as const;

export type AuditCsvColumn = (typeof AUDIT_CSV_COLUMNS)[number];

export interface AuditIssue {
  severity: 'error' | 'warning';
  source: string;
  /** Spreadsheet row number (the header is row 1). */
  row?: number;
  recordId?: string;
  column?: AuditCsvColumn;
  message: string;
}

export interface ParseAuditOptions {
  siteId: string;
  /** File name, used in messages and in AuditFile.sources. */
  source: string;
  /** Site bounding box, for "outside the site" and "lat/lon swapped" warnings. */
  bbox?: BBox;
  /** Local date YYYY-MM-DD, for the "date in the future" warning. */
  today: string;
  importedAt: string;
  provenance?: 'audit' | 'simulated';
}

export interface ParsedAudit {
  /** Rows without errors. Rows with errors are left out and reported in `issues`. */
  file: AuditFile;
  issues: AuditIssue[];
  /** Spreadsheet row of each imported record id, for later messages. */
  rowOf: Record<string, number>;
}

const MEASURE_COLUMNS: readonly MeasureField[] = ['gradient_pct', 'clear_width_cm', 'height_cm', 'step_count', 'length_m'];
// illustrative_demo belongs to the generated demo pack, never to an audit record.
const ESTIMATE_BASES = EstimateBasis.options.filter((b) => b !== 'illustrative_demo');

/**
 * Closest option to a mistyped value: a unique substring match first (ties broken by a unique
 * option that starts with the input), else the nearest by edit distance, if within 3.
 */
export function suggest(input: string, options: readonly string[]): string | undefined {
  const s = input.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!s) return undefined;
  const contains = options.filter((o) => o.includes(s) || s.includes(o));
  if (contains.length === 1) return contains[0];
  const starts = contains.filter((o) => o.startsWith(s));
  if (starts.length === 1) return starts[0];
  const dist = (a: string, b: string) => {
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length]!;
  };
  let best: { o: string; d: number } | undefined;
  for (const o of options) {
    const d = dist(s, o);
    if (d <= 3 && (!best || d < best.d)) best = { o, d };
  }
  return best?.o;
}

export function parseAuditCsv(text: string, opts: ParseAuditOptions): ParsedAudit {
  const provenance = opts.provenance ?? 'audit';
  const issues: AuditIssue[] = [];
  const file: AuditFile = {
    kind: 'butterflynav-audit',
    schemaVersion: PACK_SCHEMA_VERSION,
    siteId: opts.siteId,
    sources: [{ file: opts.source, rows: 0, importedAt: opts.importedAt }],
    observations: [],
    checks: [],
  };
  const rowOf: Record<string, number> = {};
  const fatal = (message: string): ParsedAudit => {
    issues.push({ severity: 'error', source: opts.source, message });
    return { file, issues, rowOf };
  };

  const csv = parseCsv(text);
  if (csv.error) return fatal(`cannot read the file: ${csv.error}`);
  const [header, ...body] = csv.rows;
  if (!header || header.every((h) => h.trim() === '')) return fatal('the file is empty');

  const names = header.map((h) => h.trim().toLowerCase());
  const missing = AUDIT_CSV_COLUMNS.filter((c) => !names.includes(c));
  if (missing.length > 0) {
    return fatal(`missing column(s): ${missing.join(', ')}. Copy the header row from templates/audit.csv`);
  }
  const known = new Set<string>(AUDIT_CSV_COLUMNS);
  const extra = names.filter((n) => n !== '' && !known.has(n));
  if (extra.length > 0) {
    issues.push({ severity: 'warning', source: opts.source, message: `ignored unknown column(s): ${extra.join(', ')}` });
  }
  const col = Object.fromEntries(AUDIT_CSV_COLUMNS.map((c) => [c, names.indexOf(c)])) as Record<AuditCsvColumn, number>;
  const firstRowOfId = new Map<string, number>();

  body.forEach((cells, i) => {
    if (cells.every((c) => c.trim() === '')) return; // blank spreadsheet rows
    const rowNo = i + 2;
    file.sources[0]!.rows++;
    const get = (c: AuditCsvColumn) => (cells[col[c]] ?? '').trim();
    const recordId = get('record_id');
    const rowIssues: AuditIssue[] = [];
    const add = (severity: AuditIssue['severity'], message: string, column?: AuditCsvColumn) =>
      rowIssues.push({
        severity,
        source: opts.source,
        row: rowNo,
        ...(recordId && { recordId }),
        ...(column && { column }),
        message,
      });
    const err = (m: string, c?: AuditCsvColumn) => add('error', m, c);
    const warn = (m: string, c?: AuditCsvColumn) => add('warning', m, c);

    const num = (c: AuditCsvColumn, rule: 'any' | 'nonneg' | 'positive' | 'int+' = 'any'): number | undefined => {
      const raw = get(c);
      if (raw === '') return undefined;
      if (/^[+-]?\d+,\d+$/.test(raw)) {
        err(`"${raw}": use a dot for decimals, e.g. ${raw.replace(',', '.')}`, c);
        return undefined;
      }
      const withUnit = /^([+-]?\d+(?:\.\d+)?)\s*[^\d\s.].*$/.exec(raw);
      if (withUnit) {
        err(`"${raw}": write the number only, e.g. ${withUnit[1]}`, c);
        return undefined;
      }
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        err(`"${raw}" is not a number`, c);
        return undefined;
      }
      if (rule === 'nonneg' && n < 0) err(`${c} cannot be negative`, c);
      if (rule === 'positive' && n <= 0) err(`${c} must be more than 0`, c);
      if (rule === 'int+' && (!Number.isInteger(n) || n <= 0)) err(`${c} must be a whole number above 0`, c);
      return n;
    };

    const point = (latCol: AuditCsvColumn, lonCol: AuditCsvColumn) => {
      const lat = num(latCol);
      const lon = num(lonCol);
      if ((lat === undefined) !== (lon === undefined)) {
        err(`give both ${latCol} and ${lonCol}, or neither`, lat === undefined ? latCol : lonCol);
        return undefined;
      }
      if (lat === undefined || lon === undefined) return undefined;
      if (lat < -90 || lat > 90) err(`${latCol} must be between -90 and 90`, latCol);
      if (lon < -180 || lon > 180) err(`${lonCol} must be between -180 and 180`, lonCol);
      const b = opts.bbox;
      if (b) {
        const inside = (la: number, lo: number) => la >= b.south && la <= b.north && lo >= b.west && lo <= b.east;
        if (!inside(lat, lon)) {
          if (inside(lon, lat)) warn(`${latCol} and ${lonCol} look swapped`, latCol);
          else warn(`${latCol}, ${lonCol} is outside the site area`, latCol);
        }
      }
      return { lat, lon };
    };

    // ---- fields common to both record types
    if (!recordId) err('record_id is empty', 'record_id');
    else if (firstRowOfId.has(recordId)) err(`record_id "${recordId}" is already used on row ${firstRowOfId.get(recordId)}`, 'record_id');
    else firstRowOfId.set(recordId, rowNo);

    const date = get('date');
    if (!IsoDate.safeParse(date).success) err(`date "${date}" must be YYYY-MM-DD, e.g. 2026-12-11`, 'date');
    else if (date > opts.today) warn(`date ${date} is in the future`, 'date');

    const auditor = get('auditor').toUpperCase();
    if (!/^[A-Z]{2,4}$/.test(auditor)) err(`auditor "${get('auditor')}" must be 2 to 4 letters (initials)`, 'auditor');
    const prefix = /^([A-Za-z]{2,4})-/.exec(recordId)?.[1]?.toUpperCase();
    if (prefix && auditor && prefix !== auditor) warn(`record_id starts with ${prefix} but auditor is ${auditor}`, 'record_id');

    const from = point('lat', 'lon');
    const accuracy = num('gps_accuracy_m', 'nonneg');
    const to = point('to_lat', 'to_lon');
    const locationNote = get('location_note');
    const notes = get('notes');
    const verification = get('verification').toLowerCase();
    const basis = get('estimate_basis').toLowerCase();
    const photo = get('photo_file');
    const edgeId = get('edge_id');
    const recordType = get('record_type').toLowerCase();

    if (verification === '') err('write verified (seen on site) or estimated', 'verification');
    else if (verification !== 'verified' && verification !== 'estimated') {
      err(`verification "${get('verification')}" must be verified or estimated`, 'verification');
    }

    // Both row types: an estimate says what it rests on; a verified row needs no basis.
    let estimateBasis: EstimateBasis | undefined;
    if (verification === 'verified' && basis !== '') warn('estimate_basis is only used for estimated rows; ignored', 'estimate_basis');
    if (verification === 'estimated') {
      const b = EstimateBasis.safeParse(basis.replace(/[\s-]+/g, '_'));
      if (b.success && ESTIMATE_BASES.includes(b.data as (typeof ESTIMATE_BASES)[number])) estimateBasis = b.data;
      else err(`estimated rows need estimate_basis: ${ESTIMATE_BASES.join(', ')}`, 'estimate_basis');
    }

    const fromPoint = from && { ...from, ...(accuracy !== undefined && { accuracyM: accuracy }) };
    const recorded = { date, auditor };

    if (recordType === 'barrier') {
      const rawType = get('barrier_type');
      const typeResult = BarrierType.safeParse(rawType.toLowerCase());
      if (!typeResult.success) {
        const hint = suggest(rawType, BarrierType.options);
        err(
          rawType === ''
            ? 'barrier rows need a barrier_type'
            : `unknown barrier_type "${rawType}"${hint ? `; did you mean ${hint}?` : ''}`,
          'barrier_type',
        );
      }
      const measured: Measured = {};
      const gradient = num('gradient_pct');
      const width = num('clear_width_cm', 'positive');
      const height = num('height_cm', 'nonneg');
      const steps = num('step_count', 'int+');
      const length = num('length_m', 'positive');
      if (gradient !== undefined) measured.gradientPct = gradient;
      if (width !== undefined) measured.clearWidthCm = width;
      if (height !== undefined) measured.heightCm = height;
      if (steps !== undefined) measured.stepCount = steps;
      if (length !== undefined) measured.lengthM = length;
      if (gradient !== undefined && Math.abs(gradient) > 50) warn(`gradient ${gradient}% is very steep; check the measurement`, 'gradient_pct');
      if (width !== undefined && width > 1000) warn(`clear width ${width} cm is over 10 m; check the unit is cm`, 'clear_width_cm');
      if (height !== undefined && height > 300) warn(`height ${height} cm is over 3 m; check the unit is cm`, 'height_cm');
      if (steps !== undefined && steps > 100) warn(`${steps} steps; check the count`, 'step_count');
      if (length !== undefined && length > 2000) warn(`length ${length} m is over 2 km; check the unit is m`, 'length_m');

      if (typeResult.success) {
        const info = barrierTypeInfo(typeResult.data);
        for (const c of MEASURE_COLUMNS) {
          if (get(c) !== '' && !info.record.includes(c)) warn(`${c} is not usually recorded for ${info.id}; kept`, c);
        }
        if (info.notesRequired && notes === '') err(`barrier_type ${info.id} needs notes describing the barrier`, 'notes');
      }
      if (get('aspects') !== '') warn('aspects are only used on checked rows; ignored', 'aspects');
      if (!from && locationNote === '') err('give coordinates (lat, lon) or a location_note', 'lat');
      else if (!from) warn('no coordinates: this barrier stays unplaced until someone places it on the map', 'lat');

      let verif: BarrierObservation['verification'] | undefined;
      if (verification === 'verified') verif = { status: 'verified', date, auditor };
      else if (verification === 'estimated' && estimateBasis) verif = { status: 'estimated', basis: estimateBasis };

      if (!rowIssues.some((x) => x.severity === 'error') && typeResult.success && verif) {
        const obs = BarrierObservation.safeParse({
          id: recordId,
          type: typeResult.data,
          notes,
          location: {
            ...(fromPoint && { from: fromPoint }),
            ...(to && { to }),
            ...(locationNote && { note: locationNote }),
            method: 'csv',
          },
          measured,
          recorded,
          verification: verif,
          provenance,
          ...(photo && { photoRef: photo }),
          ...(edgeId && { edgeIdHint: edgeId }),
        });
        if (obs.success) file.observations.push(obs.data);
        else err(formatZodError(obs.error));
      }
    } else if (recordType === 'checked') {
      if (get('barrier_type') !== '') err('checked rows have no barrier_type; record the barrier on its own row', 'barrier_type');
      if (!fromPoint) err('checked rows need start coordinates (lat, lon)', 'lat');
      if (!to) warn('no end point (to_lat, to_lon): treated as a check of the nearest path only', 'to_lat');
      for (const c of MEASURE_COLUMNS) if (get(c) !== '') warn(`${c} is ignored on checked rows`, c);
      if (photo !== '') warn('photo_file is ignored on checked rows', 'photo_file');

      const rawAspects = get('aspects').toLowerCase();
      let aspects: Aspect[] = [];
      if (rawAspects === '') err('write all, or the aspects you checked separated by ;', 'aspects');
      else if (rawAspects === 'all') aspects = [...Aspect.options];
      else {
        for (const part of rawAspects.split(/[;,\s]+/).filter(Boolean)) {
          const a = Aspect.safeParse(part);
          if (a.success) {
            if (!aspects.includes(a.data)) aspects.push(a.data);
          } else {
            const hint = suggest(part, Aspect.options);
            err(`unknown aspect "${part}"${hint ? `; did you mean ${hint}?` : ''}`, 'aspects');
          }
        }
      }

      if (!rowIssues.some((x) => x.severity === 'error') && fromPoint) {
        const chk = CheckObservation.safeParse({
          id: recordId,
          from: fromPoint,
          ...(to && { to }),
          aspects,
          check: verification === 'estimated' && estimateBasis ? { status: 'estimated', basis: estimateBasis } : { status: 'verified' },
          recorded,
          ...(locationNote && { locationNote }),
          ...(notes && { notes }),
          provenance,
          ...(edgeId && { edgeIdHint: edgeId }),
        });
        if (chk.success) file.checks.push(chk.data);
        else err(formatZodError(chk.error));
      }
    } else {
      err(`record_type "${get('record_type')}" must be barrier or checked`, 'record_type');
    }

    if (recordId && rowOf[recordId] === undefined && !rowIssues.some((x) => x.severity === 'error')) rowOf[recordId] = rowNo;
    issues.push(...rowIssues);
  });

  return { file, issues, rowOf };
}

const fmt = (n: number | undefined) => (n === undefined ? '' : String(n));

/** Writes an AuditFile as CSV in the template's column order (observations first, then checks). */
export function auditToCsv(file: AuditFile): string {
  const rows: string[][] = [[...AUDIT_CSV_COLUMNS]];
  const row = (values: Partial<Record<AuditCsvColumn, string>>) => AUDIT_CSV_COLUMNS.map((c) => values[c] ?? '');

  for (const o of file.observations) {
    const v = o.verification;
    rows.push(
      row({
        record_id: o.id,
        record_type: 'barrier',
        date: o.recorded.date,
        auditor: o.recorded.auditor,
        lat: fmt(o.location.from?.lat),
        lon: fmt(o.location.from?.lon),
        gps_accuracy_m: fmt(o.location.from?.accuracyM),
        to_lat: fmt(o.location.to?.lat),
        to_lon: fmt(o.location.to?.lon),
        location_note: o.location.note ?? '',
        barrier_type: o.type,
        gradient_pct: fmt(o.measured.gradientPct),
        clear_width_cm: fmt(o.measured.clearWidthCm),
        height_cm: fmt(o.measured.heightCm),
        step_count: fmt(o.measured.stepCount),
        length_m: fmt(o.measured.lengthM),
        verification: v.status === 'unknown' ? '' : v.status,
        estimate_basis: v.status === 'estimated' ? v.basis : '',
        photo_file: o.photoRef ?? '',
        edge_id: o.edgeIdHint ?? '',
        notes: o.notes,
      }),
    );
  }
  for (const c of file.checks) {
    const all = Aspect.options.every((a) => c.aspects.includes(a));
    rows.push(
      row({
        record_id: c.id,
        record_type: 'checked',
        date: c.recorded.date,
        auditor: c.recorded.auditor,
        lat: fmt(c.from.lat),
        lon: fmt(c.from.lon),
        gps_accuracy_m: fmt(c.from.accuracyM),
        to_lat: fmt(c.to?.lat),
        to_lon: fmt(c.to?.lon),
        location_note: c.locationNote ?? '',
        aspects: all ? 'all' : c.aspects.join(';'),
        verification: c.check.status,
        estimate_basis: c.check.status === 'estimated' ? c.check.basis : '',
        edge_id: c.edgeIdHint ?? '',
        notes: c.notes ?? '',
      }),
    );
  }
  return toCsv(rows);
}

/** Validates a whole AuditFile (e.g. a JSON export from the app). */
export function readAuditJson(text: string): { file?: AuditFile; error?: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { error: 'not valid JSON' };
  }
  const r = AuditFile.safeParse(json);
  return r.success ? { file: r.data } : { error: formatZodError(r.error) };
}
