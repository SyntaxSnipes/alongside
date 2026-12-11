import { useEffect, useMemo, useRef } from 'react';
import type { LayerSpecification } from 'maplibre-gl';
import { GeoMap, usePalette, type GeoMapHandle, type MapMarker } from '../app/GeoMap';
import { shapePath } from '../app/map-draw';
import { barrierNumbers, type MapModel } from '../core/dashboard';
import { barrierPoints, boundsOfFeatures, edgeLines, networkByConfidence, packBounds } from '../core/map-features';
import type { MetricsContext } from '../core/metrics';
import type { TripResult } from '../core/route';
import type { ProfileId, SitePack } from '../core/schema';

// The owner dashboard's map on MapLibre: every path by how well it is known (solid / dashed /
// dotted), the selected trip today (wide, dashed) and with the plan (solid), numbered barrier
// markers (thick outline when the plan fixes them) and the trip's ends. Same meaning as the SVG
// map it replaces; the trip summary above and the tables below say it all in words.

interface Props {
  pack: SitePack;
  ctx: MetricsContext;
  model: MapModel;
  profile: ProfileId;
  planIds: ReadonlySet<string>;
  today: TripResult | null;
  withPlan: TripResult | null;
  ends: { name: string; nodeId: string }[];
  zoomToTrip: boolean;
  label: string;
  describedBy: string;
  onFailure: () => void;
}

const routeIds = (r: TripResult | null) => (r?.route ?? r?.explanation?.route)?.edgeIds ?? [];
const conf = (c: string) => ['==', ['get', 'conf'], c];

export function SiteGeoMap({ pack, ctx, model, profile, planIds, today, withPlan, ends, zoomToTrip, label, describedBy, onFailure }: Props) {
  const p = usePalette();
  const ref = useRef<GeoMapHandle>(null);
  const net = useMemo(() => networkByConfidence(pack, ctx, profile), [pack, ctx, profile]);
  const todayFc = useMemo(() => edgeLines(pack, routeIds(today), () => ({})), [pack, today]);
  const planFc = useMemo(() => edgeLines(pack, routeIds(withPlan), () => ({})), [pack, withPlan]);
  const sources = useMemo(() => ({ net, today: todayFc, plan: planFc }), [net, todayFc, planFc]);
  const layers = useMemo(
    () =>
      [
        { id: 'net-unknown', type: 'line', source: 'net', filter: conf('unknown'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.unknown, 'line-width': 1.5, 'line-dasharray': [0, 2.7] } },
        { id: 'net-estimated', type: 'line', source: 'net', filter: conf('estimated'), layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': p.estimated, 'line-width': 2, 'line-dasharray': [3.5, 2] } },
        { id: 'net-verified', type: 'line', source: 'net', filter: conf('verified'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.verified, 'line-width': 3 } },
        { id: 'route-today', type: 'line', source: 'today', layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': p.today, 'line-width': 9, 'line-dasharray': [1.1, 0.7] } },
        { id: 'route-plan', type: 'line', source: 'plan', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.plan, 'line-width': 4 } },
      ] as LayerSpecification[],
    [p],
  );
  const numbers = useMemo(() => barrierNumbers(pack.barriers), [pack]);
  const markers = useMemo(() => {
    const out: MapMarker[] = barrierPoints(pack, model, pack.barriers).map((b) => ({
      key: `barrier-${b.id}`,
      lngLat: b.lngLat,
      className: planIds.has(b.id) ? 'gm-barrier in-plan' : 'gm-barrier',
      content: (
        <>
          <svg viewBox="-13 -13 26 26" width="26" height="26">
            <path d={shapePath(b.shape, [0, 0], 11)} />
          </svg>
          <span>{numbers.get(b.id)}</span>
        </>
      ),
    }));
    const nodes = new Map(pack.nodes.map((n) => [n.id, n]));
    const named = new Set<string>();
    ends.forEach((e, i) => {
      const n = nodes.get(e.nodeId);
      // A building with several doors: a square at each, its name once.
      const first = !named.has(e.name);
      named.add(e.name);
      if (n)
        out.push({
          key: `end-${i}-${e.nodeId}`,
          lngLat: [n.lon, n.lat],
          className: 'gm-place',
          anchor: 'left',
          offset: [-6, 0],
          content: (
            <>
              <i />
              {first && <span>{e.name}</span>}
            </>
          ),
        });
    });
    return out;
  }, [pack, model, planIds, numbers, ends]);

  const area = useMemo(() => packBounds(pack), [pack]);
  const nodes = useMemo(() => new Map(pack.nodes.map((n) => [n.id, n])), [pack]);
  const view = useMemo(() => {
    if (!zoomToTrip) return area;
    const endPts = ends.flatMap((e) => {
      const n = nodes.get(e.nodeId);
      return n ? [[n.lon, n.lat] as [number, number]] : [];
    });
    return boundsOfFeatures([todayFc, planFc], endPts) ?? area;
  }, [zoomToTrip, area, todayFc, planFc, ends, nodes]);
  const viewKey = view.flat().join(',');
  // viewKey stands for view: refit only when the box itself changes.
  useEffect(() => {
    ref.current?.fit(view);
  }, [viewKey]);

  return (
    <GeoMap
      ref={ref}
      className="site-map-gl"
      label={label}
      describedBy={describedBy}
      sources={sources}
      layers={layers}
      markers={markers}
      initialBounds={view}
      area={area}
      palette={p}
      imagery={null}
      onFailure={onFailure}
    />
  );
}
