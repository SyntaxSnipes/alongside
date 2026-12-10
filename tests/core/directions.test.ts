import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPack } from '../../src/core/build-pack';
import { endNearSnap, navigate, roundDistance, turnAngle, turnOf, type NavOptions } from '../../src/core/directions';
import { buildMetricsContext } from '../../src/core/metrics';
import { loadProfiles } from '../../src/core/profiles';
import { sampleAudit, sampleGraph, samplePlaces } from '../../src/core/sample-site';
import type { GraphFile, SitePack } from '../../src/core/schema';

// The simulated sample site is a 100 m grid (see src/core/sample-site.ts): x grows east, y north.
//   D1 - D2            Dorm A = A0, Library = C2, Classroom = D1 (D2 not step-free), Bus = A3
//   |    |
//   C0 - C1 - C2 - C3  B2-C2 is a flight of steps
//   |    |    |    |
//   B0 - B1 - B2 - B3
//   |    |    |    |
//   A0 - A1 - A2 - A3

const readJson = (p: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, '../..', p), 'utf8'));
const loaded = loadProfiles(readJson('data/profiles.json'), readJson('data/unit-costs.json'));
if (!loaded.ok) throw new Error(loaded.errors.join('\n'));

function ctxFor(editGraph?: (g: GraphFile) => void, editPack?: (p: SitePack) => void) {
  const graph = sampleGraph();
  editGraph?.(graph);
  const { pack } = buildPack({
    graph,
    audit: sampleAudit(),
    places: samplePlaces(),
    profiles: loaded.ok ? loaded.profiles : (undefined as never),
    builtAt: '2026-12-11T00:00:00Z',
    maxSnapM: 25,
    duplicateRadiusM: 10,
    bentRatio: 2,
  });
  editPack?.(pack!);
  return buildMetricsContext({ ...pack!, config: pack!.profiles, bbox: pack!.meta.bbox });
}
const place = (placeId: string) => ({ kind: 'place' as const, placeId });
const opts = (profile: NavOptions['profile'], unknownMode: NavOptions['unknownMode'] = 'penalty'): NavOptions => ({ profile, unknownMode, detourRatio: 1.5 });

describe('distance and turn helpers', () => {
  it('rounds distances to 1 m, 5 m or 10 m by size, never to 0', () => {
    expect([0.2, 7.4, 12, 47.4, 52, 136].map(roundDistance)).toEqual([1, 7, 10, 45, 50, 140]);
  });
  it('measures turns clockwise from the current heading', () => {
    expect(turnAngle(0, 90)).toBe(90);
    expect(turnAngle(350, 10)).toBe(20);
    expect(turnAngle(10, 350)).toBe(-20);
    expect(turnAngle(0, 180)).toBe(180);
  });
  it('names turns at the 25°, 60°, 135° and 170° boundaries', () => {
    expect([24.9, 25, 59.9, 60, 134.9, 135, 169.9, 170].map(turnOf)).toEqual([
      'straight', 'slight_right', 'slight_right', 'right', 'right', 'sharp_right', 'sharp_right', 'back',
    ]);
    expect([-30, -90, -150].map(turnOf)).toEqual(['slight_left', 'left', 'sharp_left']);
  });
});

describe('navigate on the sample site', () => {
  const ctx = ctxFor();

  it('describes a usable route step by step, each step with one confidence label', () => {
    const r = navigate(ctx, place('dorm-a'), place('library'), opts('blv'));
    expect(r.result?.outcome).toBe('passable');
    expect(r.blocked).toBeNull();
    // A0 east to A2 (200 m, all checked on foot), north to B2, then the steps up to C2.
    expect(r.steps.map((s) => s.text)).toEqual([
      'Start at Dorm A. Head east along the footpath for 200 m.',
      'Turn left along the footpath for 100 m.',
      'Take the steps, 100 m. Caution: steps with no ramp (barrier #2, verified on foot 11 Dec 2026).',
      'Arrive at Library.',
    ]);
    expect(r.steps.map((s) => s.confidence).slice(0, 3)).toEqual(['verified', 'unknown', 'estimated']);
    expect(r.steps[0]!.confidenceText).toBe('Verified on foot 11 Dec 2026.');
    expect(r.steps[1]!.confidenceText).toBe('Unknown: nobody has checked this part.');
    expect(r.steps[2]!.kind).toBe('steps');
    // 400 m at the 1 m/s placeholder speed is 6.7 minutes, shown as 7.
    expect(r.summary).toMatchObject({ lengthM: 400, minutes: 7, crossings: 0, shares: { verified: 0.5, estimated: 0.25, unknown: 0.25 } });
    // Every edge of the route appears in exactly one step, in order.
    expect(r.steps.flatMap((s) => s.edgeIds)).toEqual(r.route!.edgeIds);
  });

  it('starts a new step where confidence changes, even on a straight path', () => {
    const r = navigate(ctx, place('dorm-a'), place('library'), opts('wheelchair'));
    // Steps 3 and 4 both go straight north, but one path is unknown and the next estimated.
    expect(r.steps[2]).toMatchObject({ turn: 'straight', confidence: 'unknown' });
    expect(r.steps[3]).toMatchObject({ turn: 'straight', confidence: 'estimated' });
  });

  it('explains a route that is too long, naming the barrier and still describing it', () => {
    const r = navigate(ctx, place('dorm-a'), place('library'), opts('wheelchair'));
    expect(r.result?.outcome).toBe('too_long');
    expect(r.blocked).toEqual({
      text: 'The only routes are much longer than the direct path (more than 1.5 times, counting barriers), because of steep slope (barrier #3).',
      barrierIds: ['audit:SIM-003'],
    });
    expect(r.steps.find((s) => s.barriers.length)?.text).toMatch(/Caution: steep slope \(barrier #3, verified on foot 11 Dec 2026\)\./);
  });

  it('explains a trip with no usable route when unknown paths count as blocked', () => {
    const r = navigate(ctx, place('bus'), place('classroom'), opts('wheelchair', 'blocked'));
    expect(r.result?.outcome).toBe('no_route');
    expect(r.blocked?.text).toBe('No usable route. The best partial route is 500 m: it uses 1 path segment nobody has checked.');
    expect(r.steps.length).toBeGreaterThan(1);
  });

  it('only uses entrances the profile can use', () => {
    // The classroom block's D2 entrance is not step-free, so the wheelchair route ends at D1.
    const r = navigate(ctx, place('bus'), place('classroom'), opts('wheelchair', 'passable'));
    expect(r.route!.nodeIds.at(-1)).toBe('sim:D1');
    const blv = navigate(ctx, place('bus'), place('classroom'), opts('blv', 'passable'));
    expect(['sim:D1', 'sim:D2']).toContain(blv.route!.nodeIds.at(-1));
  });

  it('says so when a place has no step-free entrance, and gives no route', () => {
    const c = ctxFor(undefined, (p) => {
      p.places.find((x) => x.id === 'library')!.entrances[0]!.accessibleEntrance = false;
    });
    const r = navigate(c, place('dorm-a'), place('library'), opts('wheelchair'));
    expect(r).toMatchObject({ route: null, steps: [], summary: null, blocked: { text: 'Library has no entrance known to be step-free.', barrierIds: [] } });
  });

  it('starts from a map node ("my location") with its own label', () => {
    const r = navigate(ctx, { kind: 'node', nodeId: 'sim:B0', label: 'Your location' }, place('dorm-a'), opts('blv', 'passable'));
    expect(r.from).toBe('Your location');
    expect(r.steps[0]!.text).toBe('Start at Your location. Head south along the footpath for 100 m.');
  });

  it('starts "my location" at the nearer end of the snapped segment, counting the distance to it', () => {
    // 90 m along A0→B0 and 2 m beside it: B0 is 10 m along the path, so 12 m in all.
    const near = endNearSnap(ctx, { edgeId: 'sim:A0-B0', t: 0.9, distanceM: 2 }, 'you');
    expect(near).toMatchObject({ kind: 'node', nodeId: 'sim:B0', label: 'you' });
    expect(near.offsetM).toBeCloseTo(12, 9);
    expect(endNearSnap(ctx, { edgeId: 'sim:A0-B0', t: 0.5, distanceM: 0 }, 'you')).toMatchObject({ nodeId: 'sim:A0', offsetM: 50 });
  });

  it('names a place it passes on the way', () => {
    // Dorm A to the bus stop runs along the A row, past the main gate at A2.
    const r = navigate(ctx, place('dorm-a'), place('bus'), opts('blv', 'passable'));
    expect(r.steps[0]!.text).toMatch(/^Start at Dorm A\. Head east along the footpath for 300 m, passing Main gate\./);
  });
});

describe('navigate: crossings and junction barriers', () => {
  it('describes a signalled crossing and what its sound does', () => {
    const c = ctxFor((g) => {
      const e = g.edges.find((x) => x.id === 'sim:A0-A1')!;
      e.kind = 'crossing';
      e.attrs.crossing = { value: { kind: 'crossing', signals: true }, source: 'simulated' };
      e.attrs.audibleSignal = { value: 'locate', source: 'simulated' };
    });
    const r = navigate(c, place('dorm-a'), place('bus'), opts('blv', 'passable'));
    expect(r.steps[0]).toMatchObject({ kind: 'cross', text: 'Cross at the signalled crossing, locator tone only (no audible crossing signal), 100 m.' });
    expect(r.summary?.crossings).toBe(1);
    expect(r.steps[1]!.text).toMatch(/^Continue straight along the footpath for 200 m/);
  });

  it('puts a barrier at a junction on the step that leaves the junction', () => {
    // Move the uncontrolled crossing (SIM-004, between B1 and B2) onto junction B1.
    const c = ctxFor(undefined, (p) => {
      p.barriers.find((b) => b.id === 'audit:SIM-004')!.at = { kind: 'node', nodeId: 'sim:B1' };
    });
    const r = navigate(c, place('bus'), place('classroom'), opts('wheelchair', 'passable'));
    const holder = r.steps.filter((s) => s.barriers.some((b) => b.barrierId === 'audit:SIM-004'));
    expect(holder).toHaveLength(1);
    expect(holder[0]!.atNodeId).toBe('sim:B1');
  });
});
