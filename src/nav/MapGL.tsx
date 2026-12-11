import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { LayerSpecification } from 'maplibre-gl';
import { GeoMap, usePalette, webglAvailable, type GeoMapHandle, type MapMarker, type MapPalette } from '../app/GeoMap';
import { hexagonPath, shapePath } from '../app/map-draw';
import { barrierNumbers, type MapModel, type XY } from '../core/dashboard';
import type { NavResult } from '../core/directions';
import type { RouteLine } from '../core/live-nav';
import {
  barrierPoints,
  boundsOfFeatures,
  circleAround,
  collection,
  lngLatOf,
  network,
  packBounds,
  type ReportPoint,
  routeByConfidence,
  routeEnds,
  stepLines,
  stepPoints,
  xyLine,
  type Collection,
} from '../core/map-features';
import type { MetricsContext } from '../core/metrics';
import type { SitePack } from '../core/schema';
import { ImageryCredit } from './ImageryLayer';
import { LiveMap as LiveMapSvg } from './LiveMap';
import { RouteLegend, RouteMap as RouteMapSvg, routeBarriers } from './RouteMap';
import type { Motion, Position } from './useLiveNav';
import { useSmoothPosition } from './useSmoothPosition';

// The route page's maps on MapLibre (src/app/GeoMap.tsx), with the SVG maps kept for browsers
// without WebGL. Route lines keep their patterns: solid = verified, dashed = estimated,
// dotted = unknown, in the route colour on a light casing (plus a dark halo over imagery).

type Line = (id: string, source: string, paint: Record<string, unknown>, cap: 'round' | 'butt', filter?: unknown[]) => LayerSpecification;
const line: Line = (id, source, paint, cap, filter) =>
  ({ id, type: 'line', source, paint, layout: { 'line-join': 'round', 'line-cap': cap }, ...(filter ? { filter } : {}) }) as LayerSpecification;
const conf = (c: string) => ['==', ['get', 'conf'], c];

/** The three route patterns, as layers on one source. Dash lengths are in line widths (6 px). */
function routeStyle(source: string, p: MapPalette, onImagery: boolean, prefix: string): LayerSpecification[] {
  return [
    ...(onImagery ? [line(`${prefix}-halo`, source, { 'line-color': p.halo, 'line-width': 16 }, 'round')] : []),
    line(`${prefix}-casing`, source, { 'line-color': p.path, 'line-width': 12 }, 'round'),
    line(`${prefix}-verified`, source, { 'line-color': p.route, 'line-width': 6 }, 'round', conf('verified')),
    line(`${prefix}-estimated`, source, { 'line-color': p.route, 'line-width': 6, 'line-dasharray': [2, 1.2] }, 'butt', conf('estimated')),
    line(`${prefix}-unknown`, source, { 'line-color': p.route, 'line-width': 6, 'line-dasharray': [0, 1.7] }, 'round', conf('unknown')),
  ];
}

interface RouteDrawing {
  sources: Record<string, Collection<unknown>>;
  layers: LayerSpecification[];
  markers: MapMarker[];
}

function useRouteDrawing(pack: SitePack, ctx: MetricsContext, model: MapModel, nav: NavResult, selected: number | null, p: MapPalette, onImagery: boolean, reports: readonly ReportPoint[]): RouteDrawing {
  const net = useMemo(() => network(pack), [pack]);
  const route = useMemo(() => routeByConfidence(pack, ctx, nav), [pack, ctx, nav]);
  const sel = useMemo(() => stepLines(pack, nav, selected), [pack, nav, selected]);
  const sources = useMemo(() => ({ net, route, sel }), [net, route, sel]);
  const layers = useMemo(
    () => [
      line('net', 'net', { 'line-color': p.path, 'line-width': onImagery ? 2 : 3 }, 'round'),
      line('step-selected', 'sel', { 'line-color': p.ink, 'line-opacity': 0.25, 'line-width': 22 }, 'round'),
      ...routeStyle('route', p, onImagery, 'route'),
    ],
    [p, onImagery],
  );
  const numbers = useMemo(() => barrierNumbers(pack.barriers), [pack]);
  const markers = useMemo(() => {
    const out: MapMarker[] = [];
    for (const b of barrierPoints(pack, model, routeBarriers(pack, nav)))
      out.push({
        key: `barrier-${b.id}`,
        lngLat: b.lngLat,
        className: 'gm-barrier',
        content: (
          <>
            <svg viewBox="-13 -13 26 26" width="26" height="26">
              <path d={shapePath(b.shape, [0, 0], 11)} />
            </svg>
            <span>{numbers.get(b.id)}</span>
          </>
        ),
      });
    // This device's own unverified reports: a dashed hexagon with a "?", named for screen readers.
    for (const r of reports)
      if (r.lngLat)
        out.push({
          key: `report-${r.id}`,
          lngLat: r.lngLat,
          className: 'gm-report',
          label: r.label,
          content: (
            <svg viewBox="-15 -15 30 30" width="30" height="30" aria-hidden="true" focusable="false">
              <path d={hexagonPath([0, 0], 13)} />
              <text y="4.5" textAnchor="middle">
                ?
              </text>
            </svg>
          ),
        });
    for (const s of stepPoints(pack, nav))
      out.push({ key: s.id, lngLat: s.lngLat, className: selected === s.n - 1 ? 'gm-step selected' : 'gm-step', content: <span>{s.n}</span> });
    const ends = routeEnds(pack, nav);
    if (ends) {
      // A name east of the route's middle runs westwards, away from the edge and the controls.
      const rb = boundsOfFeatures([route as never]);
      const midLon = rb ? (rb[0][0] + rb[1][0]) / 2 : (ends.start[0] + ends.end[0]) / 2;
      for (const [k, at, text] of [
        ['start', ends.start, `Start: ${nav.from}`],
        ['end', ends.end, `End: ${nav.to}`],
      ] as const) {
        const east = at[0] > midLon || (at[0] === midLon && k === 'end');
        out.push({ key: `${k}-dot`, lngLat: at, className: 'gm-end-dot', content: null });
        out.push({ key: `${k}-pill`, lngLat: at, className: 'gm-end-pill', anchor: east ? 'bottom-right' : 'bottom-left', offset: [east ? 8 : -8, -8], content: text });
      }
    }
    return out;
  }, [pack, model, nav, selected, numbers, route, reports]);
  return { sources, layers, markers };
}

const NONE: readonly ReportPoint[] = [];

function MapHint() {
  return (
    <p className="hint map-hint">
      Drag to move the map, pinch to zoom, twist with two fingers to turn it; the N button turns north back up. With a keyboard, Tab to the map: arrows move it, + and −
      zoom, Shift with left or right arrow turns it.
    </p>
  );
}

/** The key and how to use the map, folded into a small panel over the map's lower left corner. */
function KeyPanel({ children }: { children: ReactNode }) {
  return (
    <details className="map-key-panel">
      <summary>Map key</summary>
      <div className="map-key-body">
        <MapHint />
        {children}
      </div>
    </details>
  );
}

/** Always on the map, so the credit stays visible when the map covers the page (full screen, live). */
function MapCredit({ imagery }: { imagery: boolean }) {
  return (
    <div className="map-credit">
      <p>© OpenStreetMap contributors</p>
      {imagery && <ImageryCredit />}
    </div>
  );
}

interface RouteProps {
  pack: SitePack;
  ctx: MetricsContext;
  model: MapModel;
  nav: NavResult;
  selected: number | null;
  imagery: string | null;
  onImageryFail: () => void;
  /** Reports saved on this device, drawn as "Your report (unverified)". Display only. */
  reports?: readonly ReportPoint[];
}

function RouteMapGL({ pack, ctx, model, nav, selected, imagery, onImageryFail, reports = NONE, onFailure }: RouteProps & { onFailure: () => void }) {
  const p = usePalette();
  const d = useRouteDrawing(pack, ctx, model, nav, selected, p, imagery !== null, reports);
  const ref = useRef<GeoMapHandle>(null);
  const descId = useId();
  const bounds = useMemo(() => boundsOfFeatures([d.sources['route'] as never]) ?? packBounds(pack), [d.sources, pack]);
  const area = useMemo(() => packBounds(pack), [pack]);
  useEffect(() => {
    ref.current?.fit(bounds);
  }, [bounds]);
  const shares = nav.summary!.shares;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const img = useMemo(() => (imagery !== null ? { key: imagery, onFail: onImageryFail } : null), [imagery, onImageryFail]);
  return (
    <figure className="map-figure route-map-figure geo-figure">
      <GeoMap
        ref={ref}
        className={imagery !== null ? 'route-map on-imagery' : 'route-map'}
        label={`Map of the route from ${nav.from} to ${nav.to}`}
        describedBy={descId}
        sources={d.sources}
        layers={d.layers}
        markers={d.markers}
        initialBounds={bounds}
        area={area}
        palette={p}
        imagery={img}
        onFailure={onFailure}
      />
      <p id={descId} className="visually-hidden">
        The route is {pct(shares.verified)} verified (solid line), {pct(shares.estimated)} estimated (dashed) and {pct(shares.unknown)} unknown (dotted). Numbered circles
        mark where each step starts; the numbered list of steps gives the same information as text.
      </p>
      <KeyPanel>
        <RouteLegend pack={pack} nav={nav} imagery={imagery !== null} reports={reports.length > 0} bare />
      </KeyPanel>
      <MapCredit imagery={imagery !== null} />
    </figure>
  );
}

/** The route map: MapLibre where WebGL works, otherwise the SVG map, which says why. */
export function RouteMapView(props: RouteProps) {
  const [gl, setGl] = useState(webglAvailable);
  if (gl) return <RouteMapGL {...props} onFailure={() => setGl(false)} />;
  return (
    <div className="map-fallback">
      <p className="hint">This browser cannot draw the interactive map (no WebGL), so a simpler map is shown.</p>
      <RouteMapSvg {...props} />
    </div>
  );
}

interface LiveProps extends RouteProps {
  line: RouteLine;
  pos: Position | null;
  /** Where to draw the position each frame. */
  motion: () => Motion | null;
  simulated: boolean;
  /** Pixels of the map covered by the live banner (top) and the bottom bar. */
  insets?: { top: number; bottom: number };
  /** More controls for the corner panel under "Recenter and follow" (the imagery switch). */
  tools?: ReactNode;
}

type Mode = 'follow' | 'free' | 'route';
const FOLLOW_ZOOM = 18;

/** After a reroute, the walk from the position to the route's first junction (not part of any step). */
function leadIn(line: RouteLine, model: MapModel, nav: NavResult): XY[] {
  const first = model.nodeXY.get(nav.route!.nodeIds[0]!);
  if (!first) return [];
  const pts: XY[] = [];
  for (const q of line.points) {
    pts.push(q);
    if (q[0] === first[0] && q[1] === first[1]) break;
  }
  return pts.length < 2 || pts.length === line.points.length ? [] : pts;
}

function LiveMapGL({ pack, ctx, model, nav, selected, imagery, onImageryFail, line: rl, pos, motion, simulated, insets, tools, reports = NONE, onFailure }: LiveProps & { onFailure: () => void }) {
  const p = usePalette();
  const d = useRouteDrawing(pack, ctx, model, nav, selected, p, imagery !== null, reports);
  const ref = useRef<GeoMapHandle>(null);
  const descId = useId();
  const [mode, setMode] = useState<Mode>('follow');
  const toLngLat = useMemo(() => lngLatOf(pack), [pack]);
  const routeBounds = useMemo(() => boundsOfFeatures([d.sources['route'] as never]) ?? packBounds(pack), [d.sources, pack]);
  const area = useMemo(() => packBounds(pack), [pack]);

  const hasPos = pos !== null;
  const lead = useMemo(() => xyLine(pack, hasPos ? leadIn(rl, model, nav) : []), [pack, rl, model, nav, hasPos]);
  // Filled every frame below, so the sources (and with them the layers) are not rebuilt each second.
  const acc = useMemo(() => collection([]), []);
  const sources = useMemo(() => ({ ...d.sources, lead: { ...lead, features: lead.features.map((f) => ({ ...f, properties: { conf: 'unknown' } })) }, acc }), [d.sources, lead, acc]);
  const layers = useMemo(
    () => [
      ...d.layers,
      ...routeStyle('lead', p, imagery !== null, 'lead'),
      { id: 'acc-fill', type: 'fill', source: 'acc', paint: { 'fill-color': p.route, 'fill-opacity': 0.12 } } as LayerSpecification,
      line('acc-line', 'acc', { 'line-color': p.route, 'line-width': 1, 'line-dasharray': [4, 3] }, 'butt'),
    ],
    [d.layers, p, imagery],
  );
  const markers = useMemo(
    () =>
      pos
        ? [
            ...d.markers,
            {
              key: 'me',
              lngLat: toLngLat(pos.xy),
              className: simulated ? 'gm-me sim' : 'gm-me',
              rotation: pos.headingDeg ?? 0,
              driven: true,
              content: (
                <svg viewBox="-24 -24 48 48" width="48" height="48">
                  <circle className="me-halo" r="10" />
                  {pos.headingDeg !== null && <path className="me-heading" d="M-9.5,-3 L0,-28 L9.5,-3 Z" />}
                  <circle className="me-dot" r="7" />
                </svg>
              ),
            },
          ]
        : d.markers,
    [d.markers, pos, simulated, toLngLat],
  );

  // The dot, its accuracy circle and, while following, the camera move together every frame.
  const posLngLat = pos ? toLngLat(pos.xy) : null;
  const first = useRef(true);
  const followed = useRef('');
  useSmoothPosition(motion, (at) => {
    const map = ref.current;
    const c = toLngLat(at.xy);
    if (!map?.drive('me', c, at.headingDeg ?? 0)) return false;
    map.setData('acc', at.accuracyM !== null && at.accuracyM > 3 ? circleAround(pack, at.xy, at.accuracyM) : collection([]));
    if (mode !== 'follow') {
      followed.current = '';
      return true;
    }
    const key = c.join(',');
    if (key === followed.current) return true;
    if (!map.follow(c, first.current ? FOLLOW_ZOOM : undefined)) return false;
    first.current = false;
    followed.current = key;
    return true;
  });
  useEffect(() => {
    if (mode === 'route') ref.current?.fit(routeBounds);
  }, [mode, routeBounds]);

  const who = simulated ? 'the simulated position' : 'your position';
  const img = useMemo(() => (imagery !== null ? { key: imagery, onFail: onImageryFail } : null), [imagery, onImageryFail]);
  return (
    <figure className="map-figure route-map-figure geo-figure live-figure">
      <div className="map-overlay live-tools">
        <div className="map-tools" role="group" aria-label="Map view">
          <button
            type="button"
            onClick={() => {
              first.current = true;
              setMode('follow');
              if (posLngLat) ref.current?.centerOn(posLngLat, FOLLOW_ZOOM, true);
            }}
            disabled={!pos}
            aria-pressed={mode === 'follow'}
          >
            Recenter and follow
          </button>
          <button type="button" aria-pressed={mode === 'route'} onClick={() => setMode('route')}>
            Show whole route
          </button>
        </div>
        <p className="follow-state">
          {mode === 'follow'
            ? `Following ${who}. Drag the map to look around.`
            : mode === 'route'
              ? 'Showing the whole route. Recenter to follow again.'
              : 'Moved by hand. Recenter to follow again.'}
        </p>
        {tools}
      </div>
      <GeoMap
        ref={ref}
        className={imagery !== null ? 'route-map live-map on-imagery' : 'route-map live-map'}
        label={`Live map of the route to ${nav.to}, ${mode === 'follow' ? `following ${who}` : mode === 'route' ? 'showing the whole route' : 'moved by hand'}`}
        describedBy={descId}
        sources={sources}
        layers={layers}
        markers={markers}
        initialBounds={routeBounds}
        area={area}
        palette={p}
        imagery={img}
        insets={insets}
        onUserMove={() => setMode('free')}
        onFailure={onFailure}
      />
      <p id={descId} className="visually-hidden">
        The round dot is {who}; the arrow on it points the way {simulated ? 'it is' : 'you are'} moving, and the pale circle shows how accurate the position is. The route
        is drawn as on the route map: solid verified, dashed estimated, dotted unknown. The live banner gives the same information in words.
      </p>
      <KeyPanel>
        <RouteLegend
          pack={pack}
          nav={nav}
          imagery={imagery !== null}
          reports={reports.length > 0}
          bare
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
      </KeyPanel>
      <MapCredit imagery={imagery !== null} />
    </figure>
  );
}

/** The live map: MapLibre where WebGL works, otherwise the SVG live map. */
export function LiveMapView(props: LiveProps) {
  const [gl, setGl] = useState(webglAvailable);
  if (gl) return <LiveMapGL {...props} onFailure={() => setGl(false)} />;
  return (
    <div className="map-fallback">
      <p className="hint">This browser cannot draw the interactive map (no WebGL), so a simpler map is shown.</p>
      <LiveMapSvg {...props} />
    </div>
  );
}
