import { navigate } from './directions';
import { buildMetricsContext } from './metrics';
import { Aspect, SitePack, type SegmentCheck } from './schema';

// "AUS (demo data)": the real AUS pack with invented path checks, so a demonstration can show all
// three confidence labels before anyone has walked the campus. Only meta.siteId, meta.areaName and
// checks differ from the real pack. Every invented check is provenance "simulated" with basis
// "illustrative_demo", which the app words as demo data, never as "on foot".

export const DEMO_SITE_ID = 'aus-demo';
export const DEMO_BASIS = 'illustrative_demo';

export const isDemoPack = (pack: Pick<SitePack, 'checks'>): boolean => pack.checks.some((c) => c.basis === DEMO_BASIS);

type Label = 'verified' | 'estimated' | 'unknown';

/** One label per route step, in order. "unknown" means: add nothing. */
const ALONG_ROUTE: readonly Label[] = ['verified', 'verified', 'verified', 'verified', 'estimated', 'estimated', 'unknown', 'verified', 'estimated', 'unknown', 'unknown', 'unknown'];
/** The same for the paths that branch off the route, cycled. */
const NEARBY: readonly Label[] = ['estimated', 'unknown', 'verified', 'estimated', 'unknown', 'verified'];
const NEARBY_LIMIT = 24;

export function makeDemoPack(base: SitePack): SitePack {
  const ctx = buildMetricsContext({ ...base, config: base.profiles });
  const route = navigate(
    ctx,
    { kind: 'place', placeId: 'arts-building' },
    { kind: 'place', placeId: 'esb' },
    { profile: 'wheelchair', unknownMode: 'penalty', detourRatio: base.profiles.thresholds.detourRatio.value },
  );
  if (route.steps.length === 0) throw new Error('no route from the Arts Building to the Engineering Sciences Building');

  const labels = new Map<string, Label>();
  route.steps.forEach((s, i) => s.edgeIds.forEach((id) => labels.set(id, ALONG_ROUTE[i % ALONG_ROUTE.length]!)));
  const onRoute = new Set(route.steps.flatMap((s) => [s.atNodeId, s.endNodeId]));
  for (const id of labels.keys()) {
    const e = base.edges.find((x) => x.id === id)!;
    onRoute.add(e.from).add(e.to);
  }
  base.edges
    .filter((e) => !labels.has(e.id) && (onRoute.has(e.from) || onRoute.has(e.to)))
    .slice(0, NEARBY_LIMIT)
    .forEach((e, i) => labels.set(e.id, NEARBY[i % NEARBY.length]!));

  const checks: SegmentCheck[] = [...labels]
    .filter((entry): entry is [string, 'verified' | 'estimated'] => entry[1] !== 'unknown')
    .map(([edgeId, status], i) => ({
      id: `DEMO-${String(i + 1).padStart(3, '0')}`,
      edgeId,
      aspects: [...Aspect.options],
      status,
      basis: DEMO_BASIS,
      // The schema needs a date and initials; the app shows neither for demo checks.
      date: '2026-12-12',
      auditor: 'DEMO',
      provenance: 'simulated',
      notes: 'illustrative demo data',
    }));

  return SitePack.parse({ ...base, meta: { ...base.meta, siteId: DEMO_SITE_ID, areaName: 'AUS (demo data, not surveyed)' }, checks: [...base.checks, ...checks] });
}
