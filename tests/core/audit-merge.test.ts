import { describe, expect, it } from 'vitest';
import { mergeAudits } from '../../src/core/audit-merge';
import { EARTH_RADIUS_M } from '../../src/core/geo';
import type { AuditFile, BarrierObservation, CheckObservation } from '../../src/core/schema';

const M_PER_DEG = (EARTH_RADIUS_M * Math.PI) / 180;
const BASE = { lat: 25.3112, lon: 55.492 };
const north = (m: number) => ({ lat: BASE.lat + m / M_PER_DEG, lon: BASE.lon });

const obs = (id: string, from = BASE, type: BarrierObservation['type'] = 'kerb_not_dropped', notes = ''): BarrierObservation => ({
  id,
  type,
  notes,
  location: { from, method: 'csv' },
  measured: {},
  recorded: { date: '2026-12-11', auditor: id.slice(0, 2) },
  verification: { status: 'verified', date: '2026-12-11', auditor: id.slice(0, 2) },
  provenance: 'audit',
});
const chk = (id: string): CheckObservation => ({
  id,
  check: { status: 'verified' },
  from: BASE,
  aspects: ['kerb'],
  recorded: { date: '2026-12-11', auditor: id.slice(0, 2) },
  provenance: 'audit',
});
const file = (name: string, observations: BarrierObservation[], checks: CheckObservation[] = [], siteId = 'aus'): AuditFile => ({
  kind: 'butterflynav-audit',
  schemaVersion: 1,
  siteId,
  sources: [{ file: name, rows: observations.length + checks.length, importedAt: '2026-12-11T00:00:00Z' }],
  observations,
  checks,
});

describe('mergeAudits', () => {
  it('combines files and records where each came from', () => {
    const r = mergeAudits([file('ma.csv', [obs('MA-001')], [chk('MA-002')]), file('sk.csv', [obs('SK-001', north(50))])], 10);
    expect(r.issues).toEqual([]);
    expect(r.merged?.observations.map((o) => o.id)).toEqual(['MA-001', 'SK-001']);
    expect(r.merged?.checks.map((c) => c.id)).toEqual(['MA-002']);
    expect(r.merged?.sources.map((s) => s.file)).toEqual(['ma.csv', 'sk.csv']);
  });

  it('keeps an identical record imported twice once', () => {
    const r = mergeAudits([file('ma.csv', [obs('MA-001')]), file('ma-again.csv', [obs('MA-001')])], 10);
    expect(r.issues).toEqual([]);
    expect(r.merged?.observations).toHaveLength(1);
    expect(r.reimported).toEqual(['MA-001']);
  });

  it('treats an app record and its CSV export as the same record (only the capture method differs)', () => {
    const fromApp = { ...obs('MA-001'), location: { from: BASE, method: 'gnss' as const } };
    const r = mergeAudits([file('phone', [fromApp]), file('ma.csv', [obs('MA-001')])], 10);
    expect(r.issues).toEqual([]);
    expect(r.reimported).toEqual(['MA-001']);
    expect(r.merged?.observations).toEqual([fromApp]); // the first file's copy is kept
  });

  it('leaves out a record id whose content differs between files, naming both', () => {
    const r = mergeAudits([file('ma.csv', [obs('MA-001')]), file('ma-v2.csv', [obs('MA-001', north(3))])], 10);
    expect(r.issues).toEqual([
      { severity: 'error', recordId: 'MA-001', message: 'record_id "MA-001" has different content in ma.csv and ma-v2.csv; left out until fixed' },
    ]);
    expect(r.merged?.observations).toEqual([]);
  });

  it('lists same-type barriers within the radius as possible duplicates, without deleting them', () => {
    // b is 8 m north of a, c is 12 m south of a (so 20 m from b).
    const r = mergeAudits([file('ma.csv', [obs('MA-001'), obs('MA-002', north(8))]), file('sk.csv', [obs('SK-001', north(-12))])], 10);
    expect(r.duplicates).toEqual([{ a: 'MA-001', b: 'MA-002', type: 'kerb_not_dropped', distanceM: 8 }]);
    expect(r.merged?.observations).toHaveLength(3);
  });

  it('does not pair different barrier types, or unplaced observations', () => {
    const unplaced: BarrierObservation = { ...obs('MA-003'), location: { note: 'by the gate', method: 'csv' } };
    const r = mergeAudits([file('ma.csv', [obs('MA-001'), obs('MA-002', north(2), 'broken_paving'), unplaced])], 10);
    expect(r.duplicates).toEqual([]);
  });

  it('refuses files from different sites', () => {
    const r = mergeAudits([file('a.csv', [obs('MA-001')]), file('b.csv', [obs('SK-001')], [], 'sample')], 10);
    expect(r.merged).toBeUndefined();
    expect(r.issues[0]?.message).toBe('files belong to different sites (aus, sample); merge each site separately');
  });

  it('refuses to mix simulated and real records', () => {
    const sim = { ...obs('SI-001', north(100)), provenance: 'simulated' as const };
    const r = mergeAudits([file('real.csv', [obs('MA-001')]), file('sim.csv', [sim])], 10);
    expect(r.merged).toBeUndefined();
    expect(r.issues[0]?.message).toBe('simulated records cannot be merged with real audit records');
  });
});
