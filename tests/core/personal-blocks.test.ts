import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditToCsv, parseAuditCsv } from '../../src/core/audit-csv';
import { emptyAuditFile } from '../../src/core/audit-entry';
import { buildPack } from '../../src/core/build-pack';
import { verificationText, dataSourceText } from '../../src/core/dashboard';
import { navigate, verificationWords, type NavOptions } from '../../src/core/directions';
import { buildMetricsContext, evaluateTrips, tripsBlocked } from '../../src/core/metrics';
import {
  addBlock,
  addUserReport,
  blockFromStep,
  blockedEdgeIds,
  emptyBlocks,
  readBlocks,
  removeBlock,
  setReportId,
} from '../../src/core/personal-blocks';
import { loadProfiles } from '../../src/core/profiles';
import { buildCostModel, withFixes } from '../../src/core/route';
import { sampleAudit, sampleGraph, samplePlaces } from '../../src/core/sample-site';

// The sample grid (src/core/sample-site.ts): Dorm A = A0, Library = C2, 100 m between junctions.
// For blind or low-vision people the route is A0 → A2 (east), A2 → B2 (north), steps B2 → C2.

const readJson = (p: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, '../..', p), 'utf8'));
const loaded = loadProfiles(readJson('data/profiles.json'), readJson('data/unit-costs.json'));
if (!loaded.ok) throw new Error(loaded.errors.join('\n'));
const { pack } = buildPack({
  graph: sampleGraph(),
  audit: sampleAudit(),
  places: samplePlaces(),
  profiles: loaded.profiles,
  builtAt: '2026-12-11T00:00:00Z',
  maxSnapM: 25,
  duplicateRadiusM: 10,
  bentRatio: 2,
});
const ctx = buildMetricsContext({ ...pack!, config: pack!.profiles, bbox: pack!.meta.bbox });
const blv = (personalBlocked?: ReadonlySet<string>): NavOptions => ({ profile: 'blv', unknownMode: 'penalty', detourRatio: 1.5, ...(personalBlocked && { personalBlocked }) });
const toLibrary = { kind: 'place' as const, placeId: 'library' };
const fromDormA = { kind: 'place' as const, placeId: 'dorm-a' };

describe('the personal block list', () => {
  const step = navigate(ctx, fromDormA, toLibrary, blv()).steps[1]!;

  it('blocks every path segment of the step and remembers its words', () => {
    expect(blockFromStep(step, 2, '2026-12-11T09:00:00Z')).toEqual({
      id: '2026-12-11T09:00:00Z#sim:A2-B2',
      edgeIds: ['sim:A2-B2'],
      description: 'Step 2: Turn left along the footpath for 100 m.',
      createdAt: '2026-12-11T09:00:00Z',
    });
  });

  it('adds, replaces a block of the same segments, links a report, and removes', () => {
    let f = addBlock(emptyBlocks('sample'), blockFromStep(step, 2, 't1'));
    f = addBlock(f, blockFromStep(step, 2, 't2'));
    expect(f.blocks.map((b) => b.createdAt)).toEqual(['t2']);
    f = setReportId(f, f.blocks[0]!.id, 'USR-001');
    expect(f.blocks[0]!.reportId).toBe('USR-001');
    expect([...blockedEdgeIds(f)]).toEqual(['sim:A2-B2']);
    expect(removeBlock(f, f.blocks[0]!.id).blocks).toEqual([]);
  });

  it('reads back what it stored, and starts empty for anything unreadable or for another site', () => {
    const f = addBlock(emptyBlocks('sample'), blockFromStep(step, 2, 't1'));
    expect(readBlocks(JSON.parse(JSON.stringify(f)), 'sample')).toEqual(f);
    expect(readBlocks(f, 'aus')).toEqual(emptyBlocks('aus'));
    expect(readBlocks({ nonsense: true }, 'sample')).toEqual(emptyBlocks('sample'));
    expect(readBlocks(null, 'sample')).toEqual(emptyBlocks('sample'));
  });
});

describe('routing with personal blocks', () => {
  it('never uses a blocked segment, and keeps it blocked when fixes are applied', () => {
    const m = buildCostModel(ctx.g, ctx.barriers, ctx.confidence, 'blv', ctx.config, { unknownMode: 'passable', personalBlocked: new Set(['sim:A2-B2']) });
    const i = ctx.g.edgeIndex.get('sim:A2-B2')!;
    expect(m.edgeCost[i]).toBe(Infinity);
    expect(m.edgeCostKnown[i]).toBe(Infinity);
    const fixedAll = withFixes(ctx.g, m, ctx.barriers.map((b) => b.id));
    expect(fixedAll.edgeCost[i]).toBe(Infinity);
    // Unknown ids (e.g. from an older pack) are ignored.
    expect(() => buildCostModel(ctx.g, ctx.barriers, ctx.confidence, 'blv', ctx.config, { unknownMode: 'passable', personalBlocked: new Set(['gone']) })).not.toThrow();
  });

  it('re-routes from the start of the blocked step around it', () => {
    const first = navigate(ctx, fromDormA, toLibrary, blv());
    const step = first.steps[1]!;
    expect(step.atNodeId).toBe('sim:A2');
    const blocks = blockedEdgeIds(addBlock(emptyBlocks('sample'), blockFromStep(step, 2, 't')));
    const again = navigate(ctx, { kind: 'node', nodeId: step.atNodeId, label: 'the start of step 2' }, toLibrary, blv(blocks));
    expect(again.route!.edgeIds).not.toContain('sim:A2-B2');
    // Compared with the shortest path that exists for this person (blocked path left out), the
    // 400 m way round is usable: the block is not blamed on a barrier.
    expect(again.result).toMatchObject({ outcome: 'passable', baselineLengthM: 400 });
    expect(again.route!.nodeIds[0]).toBe('sim:A2');
    expect(again.route!.nodeIds.at(-1)).toBe('sim:C2');
    expect(again.steps[0]!.text).toMatch(/^Start at the start of step 2\. /);
  });

  it('says when the only way through is a segment the person marked blocked', () => {
    const around = new Set(['sim:B2-C2', 'sim:C1-C2', 'sim:C2-C3', 'sim:C2-D2']);
    const r = navigate(ctx, fromDormA, toLibrary, blv(around));
    expect(r.result?.outcome).toBe('no_route');
    expect(r.blocked?.text).toMatch(/: it uses 1 path segment you marked blocked\.$/);
  });

  it('never changes the figures: trips blocked are computed without personal blocks', () => {
    const before = tripsBlocked(ctx, evaluateTrips(ctx, { mode: 'optimistic' }));
    navigate(ctx, fromDormA, toLibrary, blv(new Set(['sim:A2-B2'])));
    expect(tripsBlocked(ctx, evaluateTrips(ctx, { mode: 'optimistic' }))).toEqual(before);
  });
});

describe('saving the obstacle as a user report', () => {
  const steps = navigate(ctx, fromDormA, toLibrary, blv()).steps;
  const base = { notes: '', step: steps[1]!, stepNumber: 2, date: '2026-12-11', provenance: 'simulated' as const };

  it('makes an estimated user_report record at the step start, as uncertain as the step is long', () => {
    const r = addUserReport(ctx, emptyAuditFile('sample'), { ...base, type: 'narrow_or_obstruction', notes: 'parked car' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const a = ctx.g.nodes[ctx.g.nodeIndex.get('sim:A2')!]!;
    expect(r.record).toMatchObject({
      id: 'USR-001',
      type: 'narrow_or_obstruction',
      notes: 'parked car',
      location: { from: { lat: a.lat, lon: a.lon, accuracyM: 100 }, method: 'manual' },
      recorded: { date: '2026-12-11', auditor: 'USR' },
      verification: { status: 'estimated', basis: 'user_report' },
      provenance: 'simulated',
      edgeIdHint: 'sim:A2-B2',
    });
    expect(r.record.location.to).toBeUndefined();
    expect(r.record.location.note).toBe('Reported in ButterflyNAV as somewhere along step 2: "Turn left along the footpath for 100 m." The point is the start of that step.');
    expect(r.file.observations).toHaveLength(1);
  });

  it('records both ends for a barrier type that is a stretch, and numbers reports in turn', () => {
    const one = addUserReport(ctx, emptyAuditFile('sample'), { ...base, type: 'broken_paving' });
    if (!one.ok) throw new Error(one.message);
    const b = ctx.g.nodes[ctx.g.nodeIndex.get('sim:B2')!]!;
    expect(one.record.location.to).toEqual({ lat: b.lat, lon: b.lon });
    const two = addUserReport(ctx, one.file, { ...base, type: 'kerb_not_dropped' });
    expect(two.ok && two.record.id).toBe('USR-002');
  });

  it('asks for a type, and for notes when the type is "other"', () => {
    expect(addUserReport(ctx, emptyAuditFile('sample'), { ...base, type: '' })).toMatchObject({ ok: false, field: 'type' });
    expect(addUserReport(ctx, emptyAuditFile('sample'), { ...base, type: 'other' })).toMatchObject({ ok: false, field: 'notes' });
  });

  it('round-trips through the audit CSV with estimate_basis user_report', () => {
    const r = addUserReport(ctx, emptyAuditFile('aus'), { ...base, type: 'kerb_not_dropped', provenance: 'audit' });
    if (!r.ok) throw new Error(r.message);
    const csv = auditToCsv(r.file);
    expect(csv).toMatch(/\nUSR-001,barrier,2026-12-11,USR,.*,estimated,user_report,/);
    const back = parseAuditCsv(csv, { siteId: 'aus', source: 'x.csv', today: '2026-12-11', importedAt: '2026-12-11T10:00:00Z' });
    expect(back.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(back.file.observations[0]?.verification).toMatchObject({ status: 'estimated', basis: 'user_report' });
  });

  it('is described as a user report wherever a barrier is shown', () => {
    const r = addUserReport(ctx, emptyAuditFile('aus'), { ...base, type: 'kerb_not_dropped', provenance: 'audit' });
    if (!r.ok) throw new Error(r.message);
    const barrier = { ...ctx.barriers[0]!, provenance: 'audit' as const, verification: r.record.verification };
    expect(verificationWords(barrier)).toBe('reported by a user, not yet checked');
    expect(verificationText(barrier)).toBe('estimated (user report)');
    expect(dataSourceText(barrier)).toBe('user report (ButterflyNAV)');
  });
});
