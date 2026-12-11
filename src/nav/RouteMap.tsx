import { useMemo } from 'react';
import { pathD, shapePath } from '../app/map-draw';
import { barrierTypeInfo } from '../core/barrier-types';
import type { Confidence } from '../core/confidence';
import { MARKER_GROUPS, barrierNumbers, barrierXY, boundsOf, markerShape, type Bounds, type MapModel, type XY } from '../core/dashboard';
import type { NavResult } from '../core/directions';
import type { MetricsContext } from '../core/metrics';
import type { SitePack } from '../core/schema';
import { ConfidenceSwatch } from './StepList';

interface Props {
  pack: SitePack;
  ctx: MetricsContext;
  model: MapModel;
  nav: NavResult;
  selected: number | null;
}

const ORDER: Confidence[] = ['unknown', 'estimated', 'verified'];

/**
 * The route drawn over the paths, each part styled by how well it is known for this profile:
 * solid = verified, dashed = estimated, dotted = unknown (colour is extra, never the only cue).
 * Numbered circles mark where each step starts, matching the numbered list of steps.
 */
/**
 * Start or end of the route: a dot on the path and a filled pill with its name above it. Pills on
 * the right half of the map run leftwards, so they stay inside it. SVG cannot measure text, so the
 * pill's width is estimated from the number of characters (generous for Atkinson Hyperlegible bold).
 */
function PlacePill({ xy, label, r, leftward, view }: { xy: XY; label: string; r: number; leftward: boolean; view: Bounds }) {
  const fs = r * 1.1;
  const padX = r * 0.7;
  const ph = fs * 1.8;
  const edge = r * 0.3;
  const pw = Math.min(label.length * fs * 0.62 + 2 * padX, view.maxX - view.minX - 2 * edge);
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  // Beside the point, then pushed back inside the map if it would cross an edge.
  const px = clamp(leftward ? xy[0] + r * 0.6 - pw : xy[0] - r * 0.6, view.minX + edge, view.maxX - edge - pw);
  const above = xy[1] - r * 0.9 - ph;
  const py = above < view.minY + edge ? xy[1] + r * 0.9 : above;
  return (
    <g className="place-end">
      <circle cx={xy[0]} cy={xy[1]} r={r * 0.55} />
      <rect x={px} y={py} width={pw} height={ph} rx={ph / 2} />
      <text x={px + pw / 2} y={py + ph / 2 + fs * 0.36} fontSize={fs} textAnchor="middle">
        {label}
      </text>
    </g>
  );
}

export function RouteMap({ pack, ctx, model, nav, selected }: Props) {
  const route = nav.route!;
  const profile = nav.profile;
  const numbers = useMemo(() => barrierNumbers(pack.barriers), [pack]);
  const byId = useMemo(() => new Map(pack.barriers.map((b) => [b.id, b])), [pack]);
  const netD = useMemo(() => pathD(model.edges.map((e) => e.points)), [model]);

  const parts = useMemo(() => {
    const by: Record<Confidence, XY[][]> = { verified: [], estimated: [], unknown: [] };
    for (const id of route.edgeIds) by[ctx.confidence.get(id)?.[profile] ?? 'unknown'].push(model.edgeById.get(id) ?? []);
    return by;
  }, [route, ctx, profile, model]);
  const routeLines = useMemo(() => route.edgeIds.map((id) => model.edgeById.get(id) ?? []), [route, model]);
  const selectedLines = selected === null ? [] : nav.steps[selected]!.edgeIds.map((id) => model.edgeById.get(id) ?? []);

  const view: Bounds = useMemo(() => {
    const b = boundsOf(routeLines.flat());
    const pad = Math.max(25, 0.1 * Math.max(b.maxX - b.minX, b.maxY - b.minY));
    return { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
  }, [routeLines]);
  const w = view.maxX - view.minX;
  const h = view.maxY - view.minY;
  const r = Math.max(w, h) / 45;

  const barriers = [...new Set(nav.steps.flatMap((s) => s.barriers.map((b) => b.barrierId)))].map((id) => byId.get(id)!);
  const startXY = model.nodeXY.get(route.nodeIds[0]!)!;
  const endXY = model.nodeXY.get(route.nodeIds.at(-1)!)!;
  const shares = nav.summary!.shares;
  const pct = (x: number) => `${Math.round(x * 100)}%`;

  return (
    <figure className="map-figure route-map-figure">
      <svg className="site-map route-map" viewBox={`${view.minX} ${view.minY} ${w} ${h}`} role="img" aria-labelledby="route-map-title route-map-desc">
        <title id="route-map-title">
          Map of the route from {nav.from} to {nav.to}
        </title>
        <desc id="route-map-desc">
          The route is {pct(shares.verified)} verified (solid line), {pct(shares.estimated)} estimated (dashed) and {pct(shares.unknown)} unknown
          (dotted). Numbered circles mark where each step starts; the numbered list of steps gives the same information as text.
        </desc>
        <path className="nav-net" d={netD} />
        {selectedLines.length > 0 && <path className="nav-route-selected" d={pathD(selectedLines)} />}
        <path className="nav-route-casing" d={pathD(routeLines)} />
        {ORDER.map((c) => parts[c].length > 0 && <path key={c} className={`nav-route nav-route-${c}`} d={pathD(parts[c])} />)}
        {barriers.map((b) => {
          const xy = barrierXY(model, b);
          return (
            xy && (
              <g key={b.id} className="marker">
                <path d={shapePath(markerShape(b.type), xy, r * 1.3)} />
                <text x={xy[0]} y={xy[1] + r * 0.4} fontSize={r * 1.1} textAnchor="middle">
                  {numbers.get(b.id)}
                </text>
              </g>
            )
          );
        })}
        {nav.steps.map((s, i) => {
          const xy = model.nodeXY.get(s.atNodeId);
          if (!xy || s.kind === 'arrive') return null;
          return (
            <g key={i} className={selected === i ? 'step-dot selected' : 'step-dot'}>
              <circle cx={xy[0]} cy={xy[1]} r={r * 0.75} />
              <text x={xy[0]} y={xy[1] + r * 0.3} fontSize={r * 0.85} textAnchor="middle">
                {i + 1}
              </text>
            </g>
          );
        })}
        {/* Last, so the start and end names sit on top of the step numbers. */}
        {[
          { xy: startXY, label: `Start: ${nav.from}` },
          { xy: endXY, label: `End: ${nav.to}` },
        ].map((e) => (
          <PlacePill key={e.label} xy={e.xy} label={e.label} r={r} leftward={e.xy[0] > view.minX + w / 2} view={view} />
        ))}
      </svg>
      <figcaption>
        <ul className="legend">
          {(['verified', 'estimated', 'unknown'] as const).map((c) => (
            <li key={c}>
              <ConfidenceSwatch c={c} />
              Route, {c} ({c === 'verified' ? 'solid' : c === 'estimated' ? 'dashed' : 'dotted'})
            </li>
          ))}
          <li>
            <svg width="20" height="20" viewBox="-10 -10 20 20" aria-hidden="true" className="step-dot">
              <circle r="8" />
            </svg>
            Numbered circle: where a step starts
          </li>
          {MARKER_GROUPS.filter((g) => barriers.some((b) => markerShape(b.type) === g.shape)).map((g) => (
            <li key={g.shape}>
              <svg width="20" height="20" viewBox="-10 -10 20 20" aria-hidden="true" className="marker">
                <path d={shapePath(g.shape, [0, 0], 8)} />
              </svg>
              {g.label} (barrier number inside)
            </li>
          ))}
        </ul>
        {barriers.length > 0 && (
          <p className="hint">
            Barriers on this route: {barriers.map((b) => `#${numbers.get(b.id)} ${barrierTypeInfo(b.type).label.toLowerCase()}`).join(', ')}.
          </p>
        )}
        {pack.meta.osm && <p className="attribution">Path data © OpenStreetMap contributors (ODbL), extract of {pack.meta.osm.extractTimestamp.slice(0, 10)}.</p>}
      </figcaption>
    </figure>
  );
}
