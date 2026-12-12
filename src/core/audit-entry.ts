import { barrierTypeInfo, type MeasureField } from './barrier-types';
import {
  BarrierObservation,
  CheckObservation,
  formatZodError,
  type Aspect,
  type AuditFile,
  type BBox,
  type BarrierType,
  type EstimateBasis,
  type Measured,
} from './schema';
import { PACK_SCHEMA_VERSION } from './version';

// The /audit form's rules, kept pure so they can be unit tested. The checks match the CSV
// import (src/core/audit-csv.ts), so a record means the same whichever way it was entered.

/** One location as typed or captured. Strings, because that is what form fields hold. */
export interface PointInput {
  lat: string;
  lon: string;
  accuracyM: string;
  method: 'gnss' | 'manual';
}

export const emptyPoint = (): PointInput => ({ lat: '', lon: '', accuracyM: '', method: 'manual' });

export interface BarrierForm {
  type: BarrierType | '';
  from: PointInput;
  /** End of a stretch (only for types that can be a stretch). */
  to: PointInput;
  locationNote: string;
  measures: Record<MeasureField, string>;
  notes: string;
  verification: VerificationChoice;
  estimateBasis: FormBasis | '';
  photoRef?: string;
}

/** No default: the auditor must say whether they saw it on site or are estimating (a desk audit is always estimated). */
export type VerificationChoice = 'verified' | 'estimated' | '';
/** Bases offered in the audit forms (osm_tags is only set by the import, user_report only by the route page's "Blocked here"). */
export type FormBasis = Exclude<EstimateBasis, 'osm_tags' | 'user_report' | 'illustrative_demo'>;
export const FORM_BASES: readonly { id: FormBasis; label: string }[] = [
  { id: 'desk_audit', label: 'Desk audit (street-level or aerial imagery, and memory)' },
  { id: 'imagery', label: 'Imagery only' },
  { id: 'memory', label: 'Memory only' },
  { id: 'other', label: 'Other (say what in the notes)' },
];

export const emptyBarrierForm = (): BarrierForm => ({
  type: '',
  from: emptyPoint(),
  to: emptyPoint(),
  locationNote: '',
  measures: { gradient_pct: '', clear_width_cm: '', height_cm: '', step_count: '', length_m: '' },
  notes: '',
  verification: '',
  estimateBasis: '',
});

export interface CheckForm {
  from: PointInput;
  to: PointInput;
  aspects: Aspect[];
  locationNote: string;
  notes: string;
  verification: VerificationChoice;
  estimateBasis: FormBasis | '';
}

export const emptyCheckForm = (): CheckForm => ({
  from: emptyPoint(),
  to: emptyPoint(),
  aspects: [],
  locationNote: '',
  notes: '',
  verification: '',
  estimateBasis: '',
});

function readVerification(form: { verification: VerificationChoice; estimateBasis: FormBasis | '' }, errors: FieldError[]): void {
  if (form.verification === '') {
    errors.push({ field: 'verification-verified', message: 'Say whether you checked this on site today (verified) or are estimating it.' });
  } else if (form.verification === 'estimated' && form.estimateBasis === '') {
    errors.push({ field: 'estimate-basis', message: 'Say what the estimate is based on.' });
  }
}

export interface EntryContext {
  /** Record id to use, e.g. "MA-007" (see nextRecordId). */
  id: string;
  date: string;
  auditor: string;
  bbox: BBox;
  provenance: 'audit' | 'simulated';
}

/** `field` is the id of the form control to focus, so an error summary can link to it. */
export interface FieldError {
  field: string;
  message: string;
}

export type EntryResult<T> = { ok: true; value: T; warnings: string[] } | { ok: false; errors: FieldError[]; warnings: string[] };

/** A number from a form field: blank → undefined; a comma decimal is accepted. */
export function parseNumber(raw: string): number | undefined | 'invalid' {
  const s = raw.trim().replace(',', '.');
  if (s === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : 'invalid';
}

const insideBox = (b: BBox, lat: number, lon: number) => lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east;

interface ParsedPoint {
  lat: number;
  lon: number;
  accuracyM?: number;
}

/** Reads one point. `prefix` is the field id prefix ("from" or "to"). */
function readPoint(p: PointInput, prefix: string, bbox: BBox, errors: FieldError[], warnings: string[]): ParsedPoint | undefined {
  const lat = parseNumber(p.lat);
  const lon = parseNumber(p.lon);
  const acc = parseNumber(p.accuracyM);
  if (lat === undefined && lon === undefined) return undefined;
  let bad = false;
  if (lat === undefined || lat === 'invalid' || lat < -90 || lat > 90) {
    errors.push({ field: `${prefix}-lat`, message: 'Latitude must be a number between -90 and 90.' });
    bad = true;
  }
  if (lon === undefined || lon === 'invalid' || lon < -180 || lon > 180) {
    errors.push({ field: `${prefix}-lon`, message: 'Longitude must be a number between -180 and 180.' });
    bad = true;
  }
  if (acc === 'invalid' || (typeof acc === 'number' && acc < 0)) {
    errors.push({ field: `${prefix}-acc`, message: 'GPS accuracy must be a number of metres, 0 or more.' });
    bad = true;
  }
  if (bad) return undefined;
  const la = lat as number;
  const lo = lon as number;
  if (!insideBox(bbox, la, lo)) {
    warnings.push(
      insideBox(bbox, lo, la)
        ? `The ${prefix === 'from' ? '' : 'end '}point looks like latitude and longitude are swapped.`
        : `The ${prefix === 'from' ? '' : 'end '}point is outside the site area. Check the coordinates.`,
    );
  }
  return { lat: la, lon: lo, ...(typeof acc === 'number' && { accuracyM: acc }) };
}

const MEASURE_KEYS: Record<MeasureField, keyof Measured> = {
  gradient_pct: 'gradientPct',
  clear_width_cm: 'clearWidthCm',
  height_cm: 'heightCm',
  step_count: 'stepCount',
  length_m: 'lengthM',
};

function readMeasures(form: BarrierForm, fields: readonly MeasureField[], errors: FieldError[]): Measured {
  const out: Measured = {};
  for (const f of fields) {
    const n = parseNumber(form.measures[f]);
    if (n === undefined) continue;
    const field = `measure-${f}`;
    if (n === 'invalid') errors.push({ field, message: 'Enter a number, or leave it blank.' });
    else if (f === 'gradient_pct' && Math.abs(n) > 100) errors.push({ field, message: 'A gradient over 100 % is unlikely: check the reading.' });
    else if ((f === 'clear_width_cm' || f === 'length_m') && n <= 0) errors.push({ field, message: 'Must be more than 0.' });
    else if (f === 'height_cm' && n < 0) errors.push({ field, message: 'Must be 0 or more.' });
    else if (f === 'step_count' && (!Number.isInteger(n) || n < 1)) errors.push({ field, message: 'Must be a whole number of steps, 1 or more.' });
    else out[MEASURE_KEYS[f]] = n;
  }
  return out;
}

/** Form → BarrierObservation, with the same checks as the CSV import. */
export function buildBarrier(form: BarrierForm, ctx: EntryContext): EntryResult<BarrierObservation> {
  const errors: FieldError[] = [];
  const warnings: string[] = [];
  if (form.type === '') {
    errors.push({ field: 'type', message: 'Choose a barrier type.' });
    return { ok: false, errors, warnings };
  }
  const info = barrierTypeInfo(form.type);
  const from = readPoint(form.from, 'from', ctx.bbox, errors, warnings);
  const to = info.where === 'point' ? undefined : readPoint(form.to, 'to', ctx.bbox, errors, warnings);
  const fromBlank = form.from.lat.trim() === '' && form.from.lon.trim() === '';
  if (fromBlank && form.locationNote.trim() === '') {
    errors.push({ field: 'from-lat', message: 'Add the location (use my location, or type it), or describe where it is.' });
  }
  if (to && fromBlank) errors.push({ field: 'from-lat', message: 'A stretch needs its start point as well as its end.' });
  const measured = readMeasures(form, info.record, errors);
  if (info.notesRequired && form.notes.trim() === '') errors.push({ field: 'notes', message: `"${info.label}" needs notes saying what it is.` });
  readVerification(form, errors);
  if (errors.length > 0) return { ok: false, errors, warnings };

  const method = form.from.method;
  const parsed = BarrierObservation.safeParse({
    id: ctx.id,
    type: form.type,
    notes: form.notes.trim(),
    location: {
      ...(from && { from }),
      ...(to && { to: { lat: to.lat, lon: to.lon } }),
      ...(form.locationNote.trim() !== '' && { note: form.locationNote.trim() }),
      method,
    },
    measured,
    recorded: { date: ctx.date, auditor: ctx.auditor },
    verification:
      form.verification === 'verified'
        ? { status: 'verified', date: ctx.date, auditor: ctx.auditor }
        : { status: 'estimated', basis: form.estimateBasis as FormBasis },
    provenance: ctx.provenance,
    ...(form.photoRef !== undefined && { photoRef: form.photoRef }),
  });
  if (!parsed.success) return { ok: false, errors: [{ field: 'type', message: formatZodError(parsed.error) }], warnings };
  return { ok: true, value: parsed.data, warnings };
}

/** Form → CheckObservation ("checked, no barrier"): verified if walked today, estimated from the desk. */
export function buildCheck(form: CheckForm, ctx: EntryContext): EntryResult<CheckObservation> {
  const errors: FieldError[] = [];
  const warnings: string[] = [];
  const from = readPoint(form.from, 'from', ctx.bbox, errors, warnings);
  const to = readPoint(form.to, 'to', ctx.bbox, errors, warnings);
  if (!from && !errors.some((e) => e.field.startsWith('from'))) {
    errors.push({ field: 'from-lat', message: 'A checked stretch needs its start point.' });
  }
  if (form.aspects.length === 0) errors.push({ field: 'aspects', message: 'Tick at least one thing you checked.' });
  readVerification(form, errors);
  if (errors.length > 0) return { ok: false, errors, warnings };
  const parsed = CheckObservation.safeParse({
    id: ctx.id,
    from,
    ...(to && { to: { lat: to.lat, lon: to.lon } }),
    aspects: form.aspects,
    check: form.verification === 'estimated' ? { status: 'estimated', basis: form.estimateBasis } : { status: 'verified' },
    recorded: { date: ctx.date, auditor: ctx.auditor },
    ...(form.locationNote.trim() !== '' && { locationNote: form.locationNote.trim() }),
    ...(form.notes.trim() !== '' && { notes: form.notes.trim() }),
    provenance: ctx.provenance,
  });
  if (!parsed.success) return { ok: false, errors: [{ field: 'from-lat', message: formatZodError(parsed.error) }], warnings };
  return { ok: true, value: parsed.data, warnings };
}

// ------------------------------------------------------------------ the audit file on the device

export function emptyAuditFile(siteId: string): AuditFile {
  return { kind: 'butterflynav-audit', schemaVersion: PACK_SCHEMA_VERSION, siteId, sources: [], observations: [], checks: [] };
}

/** Next id for these initials: one more than the highest "<INITIALS>-NNN" already used. */
export function nextRecordId(file: AuditFile, initials: string): string {
  const re = new RegExp(`^${initials}-(\\d+)$`);
  let max = 0;
  for (const r of [...file.observations, ...file.checks]) {
    const m = re.exec(r.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${initials}-${String(max + 1).padStart(3, '0')}`;
}

export function addObservation(file: AuditFile, o: BarrierObservation): AuditFile {
  return { ...file, observations: [...file.observations.filter((x) => x.id !== o.id), o] };
}

export function addCheck(file: AuditFile, c: CheckObservation): AuditFile {
  return { ...file, checks: [...file.checks.filter((x) => x.id !== c.id), c] };
}

export function removeRecord(file: AuditFile, id: string): AuditFile {
  return { ...file, observations: file.observations.filter((x) => x.id !== id), checks: file.checks.filter((x) => x.id !== id) };
}
