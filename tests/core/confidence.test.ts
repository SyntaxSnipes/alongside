import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { edgeConfidence } from '../../src/core/confidence';
import { loadProfiles } from '../../src/core/profiles';
import { Aspect, GraphEdge, GraphNode, type Barrier, type SegmentCheck } from '../../src/core/schema';

const readJson = (p: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, '../..', p), 'utf8'));
const loaded = loadProfiles(readJson('data/profiles.json'), readJson('data/unit-costs.json'));
if (!loaded.ok) throw new Error(loaded.errors.join('\n'));
const config = loaded.profiles.config;

// One edge A–B; tags and checks vary per test.
const osm = (value: unknown) => ({ value, source: 'osm' });
const node = (id: string, attrs: Record<string, unknown> = {}, kind = 'junction') =>
  GraphNode.parse({ id, lat: 0, lon: 0, x: 0, y: 0, kind, attrs });
const edge = (attrs: Record<string, unknown> = {}, kind = 'footway') =>
  GraphEdge.parse({ id: 'e', from: 'A', to: 'B', lengthM: 10, geometry: [[0, 0], [0.0001, 0]], kind, attrs });
const check = (aspects: Aspect[], status: SegmentCheck['status'] = 'verified'): SegmentCheck => ({
  id: 'c', edgeId: 'e', aspects, status, date: '2026-12-11', auditor: 'MA', provenance: 'audit',
});
const barrier = (type: Barrier['type'], at: Barrier['at'], verification: Barrier['verification']): Barrier => ({
  id: 'b', type, notes: 'n', at,
  location: { recorded: { lat: 0, lon: 0, method: 'csv' }, snapDistanceM: 0 },
  affects: { wheelchair: { kind: 'none' }, blv: { kind: 'none' } }, affectsOverridden: false, fix: null,
  verification, provenance: 'audit',
});
const VERIFIED = { status: 'verified', date: '2026-12-11', auditor: 'MA' } as const;

function label(
  opts: { e?: GraphEdge; a?: GraphNode; b?: GraphNode; checks?: SegmentCheck[]; barriers?: Barrier[] } = {},
) {
  return edgeConfidence({
    nodes: [opts.a ?? node('A'), opts.b ?? node('B')],
    edges: [opts.e ?? edge()],
    checks: opts.checks ?? [],
    barriers: opts.barriers ?? [],
    config,
  }).get('e');
}

const WHEELCHAIR_ASPECTS: Aspect[] = ['steps', 'kerb', 'slope', 'surface', 'width', 'obstruction'];

describe('edgeConfidence: one-sentence rule', () => {
  it('nothing known → unknown for both groups', () => {
    expect(label()).toEqual({ wheelchair: 'unknown', blv: 'unknown' });
  });

  it('one relevant OSM tag (surface) → estimated for both groups', () => {
    expect(label({ e: edge({ surface: osm('asphalt') }) })).toEqual({ wheelchair: 'estimated', blv: 'estimated' });
  });

  it('a check of everything wheelchair users care about → verified for them; BLV only estimated', () => {
    expect(label({ checks: [check(WHEELCHAIR_ASPECTS)] })).toEqual({ wheelchair: 'verified', blv: 'estimated' });
  });

  it('a check of every aspect → verified for both (crossing signals do not apply away from crossings)', () => {
    const allButSignal = Aspect.options.filter((a) => a !== 'crossing_signal');
    expect(label({ checks: [check(allButSignal)] })).toEqual({ wheelchair: 'verified', blv: 'verified' });
  });

  it('at a crossing, BLV also needs the crossing signal checked', () => {
    const crossing = node('B', { crossing: osm({ kind: 'crossing' }) }, 'crossing_point');
    const allButSignal = Aspect.options.filter((a) => a !== 'crossing_signal');
    expect(label({ b: crossing, checks: [check(allButSignal)] })).toEqual({ wheelchair: 'verified', blv: 'estimated' });
    expect(label({ b: crossing, checks: [check([...Aspect.options])] })).toEqual({ wheelchair: 'verified', blv: 'verified' });
  });

  it('checks on the same edge add up', () => {
    expect(label({ checks: [check(['steps', 'kerb', 'slope']), check(['surface', 'width', 'obstruction'])] })?.wheelchair).toBe('verified');
  });

  it('a partial check → estimated', () => {
    expect(label({ checks: [check(['steps'])] })).toEqual({ wheelchair: 'estimated', blv: 'estimated' });
  });

  it('a fact only one group cares about labels only that group', () => {
    // slope: wheelchair only. head_height: BLV only.
    expect(label({ e: edge({ inclinePct: osm(3) }) })).toEqual({ wheelchair: 'estimated', blv: 'unknown' });
    expect(label({ checks: [check(['head_height'])] })).toEqual({ wheelchair: 'unknown', blv: 'estimated' });
  });

  it('wheelchair=* counts for wheelchair users only', () => {
    expect(label({ e: edge({ wheelchair: osm('limited') }) })).toEqual({ wheelchair: 'estimated', blv: 'unknown' });
  });

  it('a crossing with known signals tells BLV something; with unknown signals it does not', () => {
    const known = node('B', { crossing: osm({ kind: 'crossing', signals: false }) }, 'crossing_point');
    const unknownSignals = node('B', { crossing: osm({ kind: 'crossing' }) }, 'crossing_point');
    expect(label({ b: known })).toEqual({ wheelchair: 'unknown', blv: 'estimated' });
    expect(label({ b: unknownSignals })).toEqual({ wheelchair: 'unknown', blv: 'unknown' });
  });

  it('a kerb tag on an end node counts for the edge', () => {
    expect(label({ a: node('A', { kerb: osm('lowered') }) })).toEqual({ wheelchair: 'estimated', blv: 'estimated' });
  });

  it('steps are known from the path type itself', () => {
    expect(label({ e: edge({}, 'steps') })).toEqual({ wheelchair: 'estimated', blv: 'estimated' });
  });

  it('a verified audit barrier at a node verifies its aspects on the touching edges, not the rest', () => {
    const b = barrier('kerb_not_dropped', { kind: 'node', nodeId: 'B' }, VERIFIED);
    expect(label({ barriers: [b] })).toEqual({ wheelchair: 'estimated', blv: 'estimated' });
    // kerb verified by the barrier + everything else by a check → verified.
    const rest = WHEELCHAIR_ASPECTS.filter((a) => a !== 'kerb');
    expect(label({ barriers: [b], checks: [check(rest)] })?.wheelchair).toBe('verified');
  });

  it('an estimated barrier gives estimated facts; one with unknown status gives none', () => {
    const at = { kind: 'edge_point', edgeId: 'e', t: 0.5 } as const;
    expect(label({ barriers: [barrier('broken_paving', at, { status: 'estimated', basis: 'memory' })] })?.wheelchair).toBe('estimated');
    expect(label({ barriers: [barrier('broken_paving', at, { status: 'unknown' })] })?.wheelchair).toBe('unknown');
  });
});

describe('a desk-audit check (estimated) never makes a path verified', () => {
  it('checked for everything from the desk: estimated for both groups', () => {
    const c = { ...check([...Aspect.options], 'estimated'), basis: 'desk_audit' as const };
    expect(edgeConfidence({ nodes: [node('A'), node('B')], edges: [edge()], barriers: [], checks: [c], config }).get('e')).toEqual({
      wheelchair: 'estimated',
      blv: 'estimated',
    });
  });
});
