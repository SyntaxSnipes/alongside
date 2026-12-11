import { useMemo, useState } from 'react';
import { barrierTypeInfo } from '../core/barrier-types';
import type { Confidence } from '../core/confidence';
import {
  MARKER_GROUPS,
  barrierNumbers,
  barrierXY,
  boundsOf,
  markerShape,
  tripRoutes,
  type Bounds,
  type MapModel,
  type XY,
} from '../core/dashboard';
import type { MetricsContext } from '../core/metrics';
import type { TripResult } from '../core/route';
import type { Barrier, ProfileId, SitePack } from '../core/schema';
import { pathD, shapePath } from '../app/map-draw';
import { webglAvailable } from '../app/GeoMap';
import { SiteGeoMap } from './SiteGeoMap';
import { CONFIDENCE_LABEL, PROFILE_LABEL, km, outcomeText } from './format';

interface Props {
  pack: SitePack;
  ctx: MetricsContext;
  model: MapModel;
  planIds: ReadonlySet<string>;
  tripId: string | null;
  onTripChange(id: string): void;
  profile: ProfileId;
  onProfileChange(p: ProfileId): void;
}

function describe(label: string, r: TripResult | null, numbers: ReadonlyMap<string, number>, byId: ReadonlyMap<string, Barrier>): string {
  if (!r) return `${label}: no step-free entrance at one end.`;
  const name = (id: string) => `#${numbers.get(id)} ${barrierTypeInfo(byId.get(id)!.type).label.toLowerCase()}`;
  if (r.outcome === 'disconnected') return `${label}: the map data has no path between these places.`;
  if (r.outcome === 'no_route') {
    const blocks = r.explanation?.barrierIds ?? [];
    return `${label}: blocked. The best route (${km(r.explanation?.route.lengthM ?? 0)}) is blocked by ${blocks.map(name).join(', ') || 'unknown paths'}.`;
  }
  const route = r.route!;
  const penalties = route.barriersPassed.filter((b) => b.effect.kind === 'penalty').map((b) => name(b.barrierId));
  const s = route.shares;
  const base = `${label}: ${outcomeText({ outcome: r.outcome }).toLowerCase()}, ${km(route.lengthM)}`;
  const limit = r.outcome === 'too_long' && r.limitM !== null ? ` (with barrier costs it counts as more than the ${km(r.limitM)} limit)` : '';
  const passed = penalties.length ? ` Passes ${penalties.join(', ')}.` : '';
  return `${base}${limit}. ${Math.round(s.verified * 100)}% verified, ${Math.round(s.estimated * 100)}% estimated, ${Math.round(s.unknown * 100)}% unknown.${passed}`;
}

function routeLines(model: MapModel, r: TripResult | null): XY[][] {
  const route = r?.route ?? r?.explanation?.route;
  return route ? route.edgeIds.map((id) => model.edgeById.get(id) ?? []).filter((p) => p.length > 1) : [];
}

export function SiteMap({ pack, ctx, model, planIds, tripId, onTripChange, profile, onProfileChange }: Props) {
  const [zoom, setZoom] = useState(true);
  const [gl, setGl] = useState(webglAvailable);
  const numbers = useMemo(() => barrierNumbers(pack.barriers), [pack]);
  const byId = useMemo(() => new Map(pack.barriers.map((b) => [b.id, b])), [pack]);

  const network = useMemo(() => {
    const by: Record<Confidence, XY[][]> = { verified: [], estimated: [], unknown: [] };
    for (const e of model.edges) by[ctx.confidence.get(e.id)?.[profile] ?? 'unknown'].push(e.points);
    return { verified: pathD(by.verified), estimated: pathD(by.estimated), unknown: pathD(by.unknown) };
  }, [model, ctx, profile]);

  const routes = useMemo(() => (tripId ? tripRoutes(ctx, tripId, profile, planIds) : null), [ctx, tripId, profile, planIds]);
  const today = routes ? routeLines(model, routes.today) : [];
  const after = routes ? routeLines(model, routes.withPlan) : [];

  const view: Bounds = useMemo(() => {
    const pts = zoom && (today.length || after.length) ? [...today, ...after].flat() : null;
    const b = pts ? boundsOf(pts) : model.bounds;
    const pad = Math.max(30, 0.08 * Math.max(b.maxX - b.minX, b.maxY - b.minY));
    return { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
  }, [zoom, today, after, model]);
  const w = view.maxX - view.minX;
  const h = view.maxY - view.minY;
  // Marker size in map units: about 2.5 % of the view, so numbers stay readable when zoomed out.
  const r = Math.max(w, h) / 40;

  const trip = tripId ? ctx.trips.find((t) => t.id === tripId) : undefined;
  const placeName = (id: string) => ctx.places.get(id)?.name ?? id;
  const ends = trip
    ? [trip.from, trip.to].flatMap((pid) => ctx.places.get(pid)!.entrances.map((e) => ({ name: placeName(pid), xy: model.nodeXY.get(e.nodeId)! })))
    : [];

  return (
    <section aria-labelledby="map-h" className="card">
      <h2 id="map-h">Map</h2>
      <div className="row no-print">
        <div className="field">
          <label htmlFor="map-trip">Trip to show</label>
          <select id="map-trip" value={tripId ?? ''} onChange={(e) => onTripChange(e.target.value)}>
            {ctx.trips.length === 0 && <option value="">No trips in this site pack</option>}
            {ctx.trips.map((t) => (
              <option key={t.id} value={t.id}>
                {placeName(t.from)} to {placeName(t.to)}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="inline">
          <legend>Show for</legend>
          {(['wheelchair', 'blv'] as const).map((p) => (
            <div className="choice" key={p}>
              <input type="radio" id={`map-profile-${p}`} name="map-profile" checked={profile === p} onChange={() => onProfileChange(p)} />
              <label htmlFor={`map-profile-${p}`}>{PROFILE_LABEL[p]}</label>
            </div>
          ))}
        </fieldset>
        <div className="choice">
          <input type="checkbox" id="map-zoom" checked={zoom} onChange={(e) => setZoom(e.target.checked)} />
          <label htmlFor="map-zoom">Zoom to the trip</label>
        </div>
      </div>

      {routes && trip && (
        <div className="trip-summary" aria-live="polite">
          <p>
            <strong>
              {placeName(trip.from)} to {placeName(trip.to)}, {PROFILE_LABEL[profile].toLowerCase()}
            </strong>
          </p>
          <p>{describe('Today', routes.today, numbers, byId)}</p>
          <p>{describe('With the plan', routes.withPlan, numbers, byId)}</p>
        </div>
      )}

      <figure className="map-figure">
        {gl ? (
          <SiteGeoMap
            pack={pack}
            ctx={ctx}
            model={model}
            profile={profile}
            planIds={planIds}
            today={routes?.today ?? null}
            withPlan={routes?.withPlan ?? null}
            ends={trip ? [trip.from, trip.to].flatMap((pid) => ctx.places.get(pid)!.entrances.map((e) => ({ name: placeName(pid), nodeId: e.nodeId }))) : []}
            zoomToTrip={zoom}
            describedBy="map-desc"
            label={`Map of ${pack.meta.areaName}`}
            onFailure={() => setGl(false)}
          />
        ) : (
          <svg
            className="site-map"
            viewBox={`${view.minX} ${view.minY} ${w} ${h}`}
            role="img"
            aria-labelledby="map-title map-desc"
            preserveAspectRatio="xMidYMid meet"
          >
            <title id="map-title">Map of {pack.meta.areaName}</title>
            <desc id="map-desc">
              Paths styled by how well they are known for {PROFILE_LABEL[profile].toLowerCase()}, {pack.barriers.length} numbered barriers
              {trip ? `, and the selected trip today and with the plan, as described above the map` : ''}. The fix list and trip table below give the same
              information as text.
            </desc>
            <path className="net net-unknown" d={network.unknown} />
            <path className="net net-estimated" d={network.estimated} />
            <path className="net net-verified" d={network.verified} />
            {today.length > 0 && <path className="route route-today" d={pathD(today)} />}
            {after.length > 0 && <path className="route route-plan" d={pathD(after)} />}
            {ends.map((e, i) => (
              <g key={i} className="place-end">
                <rect x={e.xy[0] - r * 0.6} y={e.xy[1] - r * 0.6} width={r * 1.2} height={r * 1.2} />
                {/* Labels on the right half run leftwards, so they stay inside the map. */}
                <text
                  x={e.xy[0] > view.minX + w / 2 ? e.xy[0] - r : e.xy[0] + r}
                  y={e.xy[1] - r}
                  fontSize={r * 1.3}
                  textAnchor={e.xy[0] > view.minX + w / 2 ? 'end' : 'start'}
                >
                  {e.name}
                </text>
              </g>
            ))}
            {pack.barriers.map((b) => {
              const xy = barrierXY(model, b);
              if (!xy) return null;
              return (
                <g key={b.id} className={planIds.has(b.id) ? 'marker in-plan' : 'marker'}>
                  <path d={shapePath(markerShape(b.type), xy, r)} />
                  <text x={xy[0]} y={xy[1] + r * 0.38} fontSize={r * 1.05} textAnchor="middle">
                    {numbers.get(b.id)}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
        {gl && (
          <p id="map-desc" className="visually-hidden">
            Paths styled by how well they are known for {PROFILE_LABEL[profile].toLowerCase()}, {pack.barriers.length} numbered barriers
            {trip ? `, and the selected trip today and with the plan, as described above the map` : ''}. The fix list and trip table below give the same information as
            text.
          </p>
        )}
        {gl && (
          <p className="hint map-hint">
            Drag to move the map, pinch to zoom, twist with two fingers to turn it; the N button turns north back up. With a keyboard, Tab to the map: arrows move it, + and
            − zoom, Shift with left or right arrow turns it.
          </p>
        )}
        {!gl && <p className="hint">This browser cannot draw the interactive map (no WebGL), so a simpler map is shown.</p>}
        <figcaption>
          <ul className="legend">
            {(['verified', 'estimated', 'unknown'] as const).map((c) => (
              <li key={c}>
                <svg width="44" height="12" aria-hidden="true">
                  <line className={`net net-${c}`} x1="2" y1="6" x2="42" y2="6" />
                </svg>
                {CONFIDENCE_LABEL[c]} path ({c === 'verified' ? 'solid' : c === 'estimated' ? 'dashed' : 'dotted'})
              </li>
            ))}
            <li>
              <svg width="44" height="12" aria-hidden="true">
                <line className="route route-today" x1="2" y1="6" x2="42" y2="6" />
              </svg>
              Route today (wide, dashed)
            </li>
            <li>
              <svg width="44" height="12" aria-hidden="true">
                <line className="route route-plan" x1="2" y1="6" x2="42" y2="6" />
              </svg>
              Route with the plan (solid)
            </li>
            {MARKER_GROUPS.map((g) => (
              <li key={g.shape}>
                <svg width="20" height="20" viewBox="-10 -10 20 20" aria-hidden="true" className="marker">
                  <path d={shapePath(g.shape, [0, 0], 8)} />
                </svg>
                {g.label}
              </li>
            ))}
            <li>
              <svg width="20" height="20" viewBox="-10 -10 20 20" aria-hidden="true" className="marker in-plan">
                <path d={shapePath('circle', [0, 0], 7)} />
              </svg>
              Thick outline: fixed by the plan
            </li>
          </ul>
          {pack.meta.osm && (
            <p className="attribution">
              Path data © OpenStreetMap contributors (ODbL), extract of {pack.meta.osm.extractTimestamp.slice(0, 10)}.
            </p>
          )}
        </figcaption>
      </figure>
    </section>
  );
}
