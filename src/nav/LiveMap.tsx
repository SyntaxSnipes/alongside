import { useMemo, useRef, useState } from 'react';
import type { Bounds, MapModel, XY } from '../core/dashboard';
import type { NavResult } from '../core/directions';
import type { RouteLine } from '../core/live-nav';
import type { ReportPoint } from '../core/map-features';
import type { MetricsContext } from '../core/metrics';
import type { SitePack } from '../core/schema';
import { ImageryCredit, ImageryLayer, useSize } from './ImageryLayer';
import { RouteLayers, RouteLegend, routeView } from './RouteMap';
import type { Position } from './useLiveNav';

interface Props {
  pack: SitePack;
  ctx: MetricsContext;
  model: MapModel;
  nav: NavResult;
  line: RouteLine;
  pos: Position | null;
  selected: number | null;
  simulated: boolean;
  /** The imagery API key while satellite tiles are to be drawn (the page sets it only when online); null for none. */
  imagery: string | null;
  onImageryFail: () => void;
  reports?: readonly ReportPoint[];
}

type Mode = 'follow' | 'free' | 'route';
const SIZES = [80, 140, 240, 400, 700, 1200];

/**
 * The live map: north up, centred on the position while "Follow" is on. Dragging the map turns
 * following off; "Follow my position" turns it back on. Zoom and "Show whole route" are buttons,
 * so the map works from the keyboard too. The banner above says the same things in words.
 */
export function LiveMap({ pack, ctx, model, nav, line, pos, selected, simulated, imagery, onImageryFail, reports }: Props) {
  const [mode, setMode] = useState<Mode>('follow');
  const [sizeIx, setSizeIx] = useState(2);
  const [center, setCenter] = useState<XY>(line.points[0] ?? [0, 0]);
  const svgRef = useRef<SVGSVGElement>(null);
  const px = useSize(svgRef);
  const aspect = px.h / px.w;
  const drag = useRef<{ x: number; y: number; c: XY } | null>(null);

  const view: Bounds = useMemo(() => {
    if (mode === 'route') return routeView(model, nav, aspect);
    const c = mode === 'follow' && pos ? pos.xy : center;
    const W = SIZES[sizeIx]!;
    const H = W * aspect;
    return { minX: c[0] - W / 2, maxX: c[0] + W / 2, minY: c[1] - H / 2, maxY: c[1] + H / 2 };
  }, [mode, pos, center, sizeIx, aspect, model, nav]);
  const w = view.maxX - view.minX;
  const h = view.maxY - view.minY;
  const r = Math.max(w, h) / 45;
  const viewCenter: XY = [(view.minX + view.maxX) / 2, (view.minY + view.maxY) / 2];

  const zoom = (d: number) => {
    if (mode === 'route') {
      setCenter(viewCenter);
      setMode('free');
      setSizeIx(Math.max(0, Math.min(SIZES.length - 1, SIZES.findIndex((s) => s >= w) + d)));
      return;
    }
    setSizeIx((i) => Math.max(0, Math.min(SIZES.length - 1, i + d)));
  };

  const who = simulated ? 'the simulated position' : 'your position';
  return (
    <figure className="map-figure route-map-figure">
      <div className="map-tools" role="group" aria-label="Map view">
        <button type="button" aria-pressed={mode === 'follow'} onClick={() => setMode('follow')} disabled={!pos}>
          Follow my position
        </button>
        <button type="button" aria-pressed={mode === 'route'} onClick={() => setMode('route')}>
          Show whole route
        </button>
        <button type="button" onClick={() => zoom(-1)} aria-disabled={mode !== 'route' && sizeIx === 0}>
          Zoom in
        </button>
        <button type="button" onClick={() => zoom(1)} aria-disabled={mode !== 'route' && sizeIx === SIZES.length - 1}>
          Zoom out
        </button>
      </div>
      <div className="svg-wrap">
        <svg
          ref={svgRef}
          className={imagery !== null ? 'site-map route-map live-map on-imagery' : 'site-map route-map live-map'}
          viewBox={`${view.minX} ${view.minY} ${w} ${h}`}
          role="img"
          aria-labelledby="live-map-title live-map-desc"
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, y: e.clientY, c: viewCenter };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const k = w / px.w;
            const dx = e.clientX - d.x;
            const dy = e.clientY - d.y;
            if (mode !== 'free' && Math.hypot(dx, dy) < 6) return; // a tap, not a drag
            if (mode === 'route') setSizeIx(Math.max(0, SIZES.findIndex((s) => s >= w)));
            setMode('free');
            setCenter([d.c[0] - dx * k, d.c[1] - dy * k]);
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        >
          <title id="live-map-title">
            Live map of the route to {nav.to}, {mode === 'follow' ? `following ${who}` : mode === 'route' ? 'showing the whole route' : 'moved by hand'}
          </title>
          <desc id="live-map-desc">
            The round dot is {who}; the arrow on it points the way {simulated ? 'it is' : 'you are'} moving, and the pale circle shows how accurate the position is. The route is
            drawn as on the route map: solid verified, dashed estimated, dotted unknown. The live banner gives the same information in words.
          </desc>
          {imagery !== null && <ImageryLayer pack={pack} view={view} widthPx={px.w} apiKey={imagery} onFail={onImageryFail} />}
          <RouteLayers pack={pack} ctx={ctx} model={model} nav={nav} selected={selected} view={view} r={r} reports={reports} />
          {line.points.length > 1 && line.points[0] !== undefined && pos && <LeadIn line={line} model={model} nav={nav} />}
          {pos && <Me pos={pos} r={r} simulated={simulated} />}
        </svg>
        {imagery !== null && <ImageryCredit />}
      </div>
      <RouteLegend
        pack={pack}
        nav={nav}
        imagery={imagery !== null}
        reports={(reports?.length ?? 0) > 0}
        extra={
          <li>
            <svg width="20" height="20" viewBox="-10 -10 20 20" aria-hidden="true" className="me">
              <circle className="me-halo" r="8" />
              <circle className="me-dot" r="5.5" />
            </svg>
            {simulated ? 'SIMULATED position (not a real GPS fix)' : 'Your position (GPS)'}; arrow: direction of travel
          </li>
        }
      />
    </figure>
  );
}

/** After a reroute, the walk from the position to the route's first junction (not part of any step's paths). */
function LeadIn({ line, model, nav }: { line: RouteLine; model: MapModel; nav: NavResult }) {
  const first = model.nodeXY.get(nav.route!.nodeIds[0]!);
  if (!first) return null;
  const pts: XY[] = [];
  for (const p of line.points) {
    pts.push(p);
    if (p[0] === first[0] && p[1] === first[1]) break;
  }
  if (pts.length < 2 || pts.length === line.points.length) return null;
  const d = `M${pts.map((p) => `${p[0]},${p[1]}`).join('L')}`;
  return (
    <>
      <path className="nav-route-halo" d={d} />
      <path className="nav-route-casing" d={d} />
      <path className="nav-route nav-route-unknown" d={d} />
    </>
  );
}

/** The position: a dot with a light ring and dark halo, an arrow for the heading, and an accuracy circle. */
function Me({ pos, r, simulated }: { pos: Position; r: number; simulated: boolean }) {
  const [x, y] = pos.xy;
  return (
    <g className={simulated ? 'me sim' : 'me'}>
      {pos.accuracyM !== null && pos.accuracyM > r && <circle className="me-acc" cx={x} cy={y} r={pos.accuracyM} />}
      <circle className="me-halo" cx={x} cy={y} r={r * 1.0} />
      {/* Above the ring, under the dot: an arrowhead that reaches well beyond the ring. */}
      {pos.headingDeg !== null && (
        <path
          className="me-heading"
          d={`M${x - 0.95 * r},${y - 0.3 * r} L${x},${y - 2.8 * r} L${x + 0.95 * r},${y - 0.3 * r} Z`}
          transform={`rotate(${pos.headingDeg} ${x} ${y})`}
        />
      )}
      <circle className="me-dot" cx={x} cy={y} r={r * 0.7} />
    </g>
  );
}
