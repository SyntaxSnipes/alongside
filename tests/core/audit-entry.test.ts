import { describe, expect, it } from 'vitest';
import {
  addCheck,
  addObservation,
  buildBarrier,
  buildCheck,
  emptyAuditFile,
  emptyBarrierForm,
  emptyPoint,
  nextRecordId,
  parseNumber,
  removeRecord,
  type BarrierForm,
  type CheckForm,
  type EntryContext,
} from '../../src/core/audit-entry';
import { auditToCsv, parseAuditCsv } from '../../src/core/audit-csv';

const AUS_BBOX = { south: 25.3027, west: 55.4832, north: 25.3193, east: 55.5007 };
const ctx: EntryContext = { id: 'MA-001', date: '2026-12-11', auditor: 'MA', bbox: AUS_BBOX, provenance: 'audit' };
const here = { lat: '25.3112', lon: '55.4920', accuracyM: '6', method: 'gnss' as const };
const form = (over: Partial<BarrierForm>): BarrierForm => ({ ...emptyBarrierForm(), ...over });
const fieldsOf = (r: ReturnType<typeof buildBarrier> | ReturnType<typeof buildCheck>) => (r.ok ? [] : r.errors.map((e) => e.field));

describe('parseNumber', () => {
  it.each([
    ['', undefined],
    ['  ', undefined],
    ['14', 14],
    ['0,6', 0.6],
    ['-8.5', -8.5],
    ['14 cm', 'invalid'],
    ['abc', 'invalid'],
  ])('%j → %j', (raw, n) => expect(parseNumber(raw)).toBe(n));
});

describe('buildBarrier', () => {
  it('builds a verified point barrier from a GPS fix', () => {
    const r = buildBarrier(form({ type: 'kerb_not_dropped', from: here, measures: { ...emptyBarrierForm().measures, height_cm: '14' } }), ctx);
    expect(r).toEqual({
      ok: true,
      warnings: [],
      value: {
        id: 'MA-001',
        type: 'kerb_not_dropped',
        notes: '',
        location: { from: { lat: 25.3112, lon: 55.492, accuracyM: 6 }, method: 'gnss' },
        measured: { heightCm: 14 },
        recorded: { date: '2026-12-11', auditor: 'MA' },
        verification: { status: 'verified', date: '2026-12-11', auditor: 'MA' },
        provenance: 'audit',
      },
    });
  });

  it('needs a type', () => {
    expect(fieldsOf(buildBarrier(form({}), ctx))).toEqual(['type']);
  });

  it('needs coordinates or a location note; a note alone is allowed (place it later)', () => {
    expect(fieldsOf(buildBarrier(form({ type: 'broken_paving' }), ctx))).toEqual(['from-lat']);
    const r = buildBarrier(form({ type: 'broken_paving', locationNote: 'behind the library' }), ctx);
    expect(r.ok && r.value.location).toEqual({ note: 'behind the library', method: 'manual' });
  });

  it('keeps the end point for a stretch type and ignores it for a point type', () => {
    const to = { ...emptyPoint(), lat: '25.3118', lon: '55.4925' };
    const stretch = buildBarrier(form({ type: 'broken_paving', from: here, to }), ctx);
    expect(stretch.ok && stretch.value.location.to).toEqual({ lat: 25.3118, lon: 55.4925 });
    const point = buildBarrier(form({ type: 'kerb_not_dropped', from: here, to }), ctx);
    expect(point.ok && point.value.location.to).toBeUndefined();
  });

  it('only reads the measurements that apply to the type', () => {
    const r = buildBarrier(
      form({ type: 'kerb_not_dropped', from: here, measures: { ...emptyBarrierForm().measures, gradient_pct: '9', height_cm: '12' } }),
      ctx,
    );
    expect(r.ok && r.value.measured).toEqual({ heightCm: 12 });
  });

  it('checks each measurement, naming the field', () => {
    const m = { ...emptyBarrierForm().measures, gradient_pct: 'steep' };
    expect(fieldsOf(buildBarrier(form({ type: 'slope_steep', from: here, measures: m }), ctx))).toEqual(['measure-gradient_pct']);
    const steps = { ...emptyBarrierForm().measures, step_count: '2.5' };
    expect(fieldsOf(buildBarrier(form({ type: 'steps_no_ramp', from: here, measures: steps }), ctx))).toEqual(['measure-step_count']);
  });

  it('checks coordinates: half-filled, out of range, outside the site, swapped', () => {
    expect(fieldsOf(buildBarrier(form({ type: 'kerb_not_dropped', from: { ...here, lon: '' } }), ctx))).toEqual(['from-lon']);
    expect(fieldsOf(buildBarrier(form({ type: 'kerb_not_dropped', from: { ...here, lat: '125' } }), ctx))).toEqual(['from-lat']);
    expect(buildBarrier(form({ type: 'kerb_not_dropped', from: { ...here, lat: '25.40' } }), ctx).warnings).toEqual([
      'The point is outside the site area. Check the coordinates.',
    ]);
    expect(buildBarrier(form({ type: 'kerb_not_dropped', from: { ...here, lat: '55.4920', lon: '25.3112' } }), ctx).warnings).toEqual([
      'The point looks like latitude and longitude are swapped.',
    ]);
  });

  it('"other" needs notes; "estimated" needs a basis', () => {
    expect(fieldsOf(buildBarrier(form({ type: 'other', from: here }), ctx))).toEqual(['notes']);
    expect(fieldsOf(buildBarrier(form({ type: 'kerb_not_dropped', from: here, verification: 'estimated' }), ctx))).toEqual(['estimate-basis']);
    const r = buildBarrier(form({ type: 'kerb_not_dropped', from: here, verification: 'estimated', estimateBasis: 'memory' }), ctx);
    expect(r.ok && r.value.verification).toEqual({ status: 'estimated', basis: 'memory' });
  });

  it('lists every error at once', () => {
    const r = buildBarrier(form({ type: 'other', from: { ...here, lat: 'x' }, verification: 'estimated' }), ctx);
    expect(fieldsOf(r)).toEqual(['from-lat', 'notes', 'estimate-basis']);
  });
});

describe('buildCheck', () => {
  const check = (over: Partial<CheckForm>): CheckForm => ({
    from: here, to: emptyPoint(), aspects: ['steps', 'kerb'], locationNote: '', notes: '', ...over,
  });

  it('builds a checked stretch', () => {
    const r = buildCheck(check({ to: { ...emptyPoint(), lat: '25.3118', lon: '55.4925' }, notes: 'all fine' }), ctx);
    expect(r.ok && r.value).toEqual({
      id: 'MA-001',
      from: { lat: 25.3112, lon: 55.492, accuracyM: 6 },
      to: { lat: 25.3118, lon: 55.4925 },
      aspects: ['steps', 'kerb'],
      recorded: { date: '2026-12-11', auditor: 'MA' },
      notes: 'all fine',
      provenance: 'audit',
    });
  });

  it('needs a start point and at least one aspect', () => {
    expect(fieldsOf(buildCheck(check({ from: emptyPoint(), aspects: [] }), ctx))).toEqual(['from-lat', 'aspects']);
  });
});

describe('the audit file on the device', () => {
  it('numbers records per auditor, adds, replaces and removes them', () => {
    let f = emptyAuditFile('aus');
    expect(nextRecordId(f, 'MA')).toBe('MA-001');
    const b = buildBarrier(form({ type: 'kerb_not_dropped', from: here }), ctx);
    if (!b.ok) throw new Error('setup');
    f = addObservation(f, b.value);
    f = addObservation(f, { ...b.value, id: 'MA-009' });
    f = addObservation(f, { ...b.value, id: 'SK-020' });
    expect(nextRecordId(f, 'MA')).toBe('MA-010');
    expect(nextRecordId(f, 'SK')).toBe('SK-021');
    f = addObservation(f, { ...b.value, notes: 'edited' });
    expect(f.observations.map((o) => [o.id, o.notes])).toEqual([
      ['MA-009', ''],
      ['SK-020', ''],
      ['MA-001', 'edited'],
    ]);
    const c = buildCheck({ from: here, to: emptyPoint(), aspects: ['steps'], locationNote: '', notes: '' }, { ...ctx, id: 'MA-010' });
    if (!c.ok) throw new Error('setup');
    f = addCheck(f, c.value);
    f = removeRecord(f, 'MA-009');
    expect([...f.observations, ...f.checks].map((r) => r.id)).toEqual(['SK-020', 'MA-001', 'MA-010']);
  });

  it('records entered in the app export to CSV and import back unchanged (method aside)', () => {
    const b = buildBarrier(
      form({ type: 'broken_paving', from: here, to: { ...emptyPoint(), lat: '25.3118', lon: '55.4925' }, notes: 'cracked, 3 m', measures: { ...emptyBarrierForm().measures, length_m: '3' } }),
      ctx,
    );
    if (!b.ok) throw new Error('setup');
    const file = addObservation(emptyAuditFile('aus'), b.value);
    const back = parseAuditCsv(auditToCsv(file), { siteId: 'aus', source: 'x.csv', bbox: AUS_BBOX, today: '2026-12-11', importedAt: 'now' });
    expect(back.issues).toEqual([]);
    expect(back.file.observations[0]).toEqual({ ...b.value, location: { ...b.value.location, method: 'csv' } });
  });
});
