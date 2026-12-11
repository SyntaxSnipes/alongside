import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { LayerSpecification, Map as MLMap, Marker as MLMarker } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Collection, LngLat, LngLatBounds } from '../core/map-features';
import { ESRI_IMAGERY } from '../core/tiles';

// The interactive map (MapLibre GL JS, bundled: no CDN). The style has no tiles, glyphs or sprites:
// a plain background, the pack's paths and routes as GeoJSON layers, and numbers and labels as
// small HTML markers, so it works fully offline. Esri imagery is an optional raster layer under
// the same rules as before (online only, key required, never cached). The map is a picture for
// sighted people: the text beside it (steps, trip summaries, tables) is the main answer, and every
// control below is a real button or slider with a name.

/** True if this browser can draw WebGL. Without it the pages show the simpler SVG map. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Map colours, read from the design tokens so they follow the theme and the contrast checks. */
export interface MapPalette {
  land: string;
  path: string;
  halo: string;
  route: string;
  ink: string;
  surface: string;
  verified: string;
  estimated: string;
  unknown: string;
  today: string;
  plan: string;
}

function readPalette(): MapPalette {
  const s = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => s.getPropertyValue(name).trim() || fallback;
  return {
    land: v('--map-land', '#ebedf0'),
    path: v('--map-path', '#ffffff'),
    halo: v('--map-halo', '#111111'),
    route: v('--primary-route', '#38277b'),
    ink: v('--ink', '#1d1932'),
    surface: v('--surface', '#ffffff'),
    verified: v('--map-verified', '#38277b'),
    estimated: v('--map-estimated', '#555169'),
    unknown: v('--map-unknown', '#6a677c'),
    today: v('--map-today', '#8c254b'),
    plan: v('--map-plan', '#34521a'),
  };
}

/** The palette, re-read when the theme changes (data-theme on <html>, or the device setting). */
export function usePalette(): MapPalette {
  const [p, setP] = useState(readPalette);
  useEffect(() => {
    const update = () => setP(readPalette());
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', update);
    return () => {
      mo.disconnect();
      mq.removeEventListener('change', update);
    };
  }, []);
  return p;
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface MapMarker {
  key: string;
  lngLat: LngLat;
  className: string;
  content: ReactNode;
  anchor?: 'center' | 'bottom' | 'top' | 'left' | 'right' | 'bottom-left' | 'bottom-right';
  offset?: [number, number];
  /** Degrees clockwise from north; the marker turns with the map. */
  rotation?: number;
  /** An accessible name: the marker is then an image the reader can find. Without it, markers are hidden (the text says the same). */
  label?: string;
  /** Moved by drive() every frame: lngLat and rotation above only place it the first time. */
  driven?: boolean;
}

export interface GeoMapHandle {
  /** Move a driven marker. False while it does not exist yet. */
  drive(key: string, lngLat: LngLat, rotation: number): boolean;
  /** Replace one source's data without a React render. */
  setData(source: string, data: Collection<unknown>): void;
  /** Keep c in the middle, once per frame; holds still while the person or a control is moving the map. */
  follow(c: LngLat, zoom?: number): boolean;
  fit(b: LngLatBounds): void;
  /** Move the view to c; animated only when asked (following a position moves it without animation). */
  centerOn(c: LngLat, zoom?: number, animate?: boolean): void;
}

interface Props {
  /** The map's name for screen readers (on the focusable map area). */
  label: string;
  /** Id of the text that describes what the map shows. */
  describedBy: string;
  sources: Record<string, Collection<unknown>>;
  /** Vector layers, bottom first. Each may only use the sources above. */
  layers: LayerSpecification[];
  markers: MapMarker[];
  initialBounds: LngLatBounds;
  /** Panning stops a little beyond this box, so nobody gets lost. */
  area: LngLatBounds;
  palette: MapPalette;
  imagery: { key: string; onFail: () => void } | null;
  /** The person dragged the map or moved it with the arrow keys. */
  onUserMove?: () => void;
  /** WebGL failed after all (the page then shows the SVG map). */
  onFailure?: () => void;
  /** Pixels covered by panels over the map (live navigation's banner and bottom bar): centring and
      fitting use the space between them. */
  insets?: { top: number; bottom: number };
  className?: string;
}

const MIN_ZOOM = 13;
const MAX_ZOOM = 21;
const ROTATE_STEP = 15;
/** Room around a fitted route: clear of the corner buttons (top and bottom left), the controls (right) and the start and end labels, which stand above their points. */
const PAD = { top: 92, bottom: 64, left: 40, right: 84 };

function grow([[w, s], [e, n]]: LngLatBounds, m: number): LngLatBounds {
  const dLat = m / 111_320;
  const dLon = m / (111_320 * Math.cos(((s + n) / 2) * (Math.PI / 180)));
  return [
    [w - dLon, s - dLat],
    [e + dLon, n + dLat],
  ];
}

export const GeoMap = forwardRef<GeoMapHandle, Props>(function GeoMap(props, ref) {
  const { label, describedBy, sources, layers, markers, initialBounds, area, palette, imagery, insets, className } = props;
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  const ml = useRef<typeof import('maplibre-gl') | null>(null);
  const added = useRef<{ layers: string[]; sources: Set<string> }>({ layers: [], sources: new Set() });
  const markerRefs = useRef(new Map<string, { m: MLMarker; el: HTMLDivElement; cls: string }>());
  const [els, setEls] = useState<ReadonlyMap<string, HTMLDivElement>>(new Map());
  const [zoom, setZoom] = useState(16);
  const [bearing, setBearing] = useState(0);
  const latest = useRef(props);
  latest.current = props;
  /** A finger or the mouse is on the map: following would cancel the drag or pinch. */
  const held = useRef(false);

  // Create the map once.
  useEffect(() => {
    let dead = false;
    let m: MLMap | undefined;
    const release = () => (held.current = false);
    void import('maplibre-gl')
      .then((lib) => {
        if (dead || !box.current) return;
        ml.current = lib;
        lib.setWorkerUrl(workerUrl);
        m = new lib.Map({
          container: box.current,
          style: { version: 8, sources: {}, layers: [{ id: 'land', type: 'background', paint: { 'background-color': latest.current.palette.land } }] },
          bounds: initialBounds,
          fitBoundsOptions: { padding: PAD },
          maxBounds: grow(area, 1000),
          minZoom: MIN_ZOOM,
          maxZoom: MAX_ZOOM,
          maxPitch: 0,
          pitchWithRotate: false,
          touchPitch: false,
          attributionControl: false,
          renderWorldCopies: false,
          fadeDuration: 0,
          locale: { 'Map.Title': label },
        });
        m.on('error', (ev) => {
          const e = ev as unknown as { error?: Error; sourceId?: string };
          if (e.sourceId === 'imagery') latest.current.imagery?.onFail();
          else if (/webgl/i.test(e.error?.message ?? '')) latest.current.onFailure?.();
        });
        m.on('zoom', () => setZoom(m!.getZoom()));
        m.on('rotate', () => setBearing(m!.getBearing()));
        m.on('dragstart', () => latest.current.onUserMove?.());
        m.getCanvasContainer().addEventListener('keydown', (e) => {
          if (!e.shiftKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) latest.current.onUserMove?.();
        });
        m.getCanvasContainer().addEventListener('pointerdown', () => (held.current = true));
        for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, release);
        m.on('load', () => {
          if (dead) return;
          setZoom(m!.getZoom());
          setMap(m!);
        });
      })
      .catch(() => latest.current.onFailure?.());
    return () => {
      dead = true;
      for (const type of ['pointerup', 'pointercancel'] as const) window.removeEventListener(type, release);
      markerRefs.current.forEach(({ m: mk }) => mk.remove());
      markerRefs.current.clear();
      m?.remove();
    };
    // Created once; later changes go through the effects below.
  }, []);

  // Keep the centre and fitted views clear of panels drawn over the map.
  const insetTop = insets?.top ?? 0;
  const insetBottom = insets?.bottom ?? 0;
  useEffect(() => {
    map?.setPadding({ top: insetTop, bottom: insetBottom, left: 0, right: 0 });
  }, [map, insetTop, insetBottom]);

  // The name screen readers hear on the focusable map area, and what describes it.
  useEffect(() => {
    if (!map) return;
    const c = map.getCanvas();
    c.setAttribute('aria-label', `${label}. Arrow keys move the map, plus and minus zoom, Shift with left or right arrow turns it.`);
    c.setAttribute('aria-describedby', describedBy);
  }, [map, label, describedBy]);

  // Imagery, sources and layers. Layers are re-added in order each time, which is cheap for a
  // handful of layers and keeps the bottom-to-top order exactly as given.
  useEffect(() => {
    if (!map) return;
    map.setPaintProperty('land', 'background-color', palette.land);
    for (const id of [...added.current.layers].reverse()) if (map.getLayer(id)) map.removeLayer(id);
    added.current.layers = [];

    if (imagery) {
      if (!map.getSource('imagery'))
        map.addSource('imagery', {
          type: 'raster',
          tiles: [ESRI_IMAGERY.template(imagery.key)],
          tileSize: 256,
          minzoom: ESRI_IMAGERY.minZoom,
          maxzoom: ESRI_IMAGERY.maxZoom,
        });
      if (!map.getLayer('imagery')) map.addLayer({ id: 'imagery', type: 'raster', source: 'imagery' });
    } else {
      if (map.getLayer('imagery')) map.removeLayer('imagery');
      if (map.getSource('imagery')) map.removeSource('imagery');
    }

    for (const [id, data] of Object.entries(sources)) {
      const src = map.getSource(id);
      if (src && 'setData' in src) (src as unknown as { setData(d: unknown): void }).setData(data);
      else map.addSource(id, { type: 'geojson', data: data as never });
      added.current.sources.add(id);
    }
    for (const id of [...added.current.sources]) {
      if (!(id in sources)) {
        if (map.getSource(id)) map.removeSource(id);
        added.current.sources.delete(id);
      }
    }
    for (const l of layers) {
      map.addLayer(l);
      added.current.layers.push(l.id);
    }
  }, [map, sources, layers, imagery, palette]);

  // Markers: one element each, filled by React through a portal.
  useEffect(() => {
    if (!map || !ml.current) return;
    const lib = ml.current;
    const have = markerRefs.current;
    const want = new Set(markers.map((k) => k.key));
    let changed = false;
    for (const [k, { m }] of have) {
      if (!want.has(k)) {
        m.remove();
        have.delete(k);
        changed = true;
      }
    }
    for (const spec of markers) {
      const cur = have.get(spec.key);
      if (cur) {
        if (!spec.driven) cur.m.setLngLat(spec.lngLat);
        // Swap only our own classes: MapLibre's (maplibregl-marker …) position the element.
        if (cur.cls !== spec.className) {
          cur.el.classList.remove(...cur.cls.split(' ').filter(Boolean));
          cur.el.classList.add(...spec.className.split(' ').filter(Boolean));
          cur.cls = spec.className;
        }
        if (spec.rotation !== undefined && !spec.driven) cur.m.setRotation(spec.rotation);
        continue;
      }
      const el = document.createElement('div');
      el.className = `geo-marker ${spec.className}`;
      if (spec.label) {
        el.setAttribute('role', 'img');
        el.setAttribute('aria-label', spec.label);
      } else el.setAttribute('aria-hidden', 'true');
      const m = new lib.Marker({ element: el, anchor: spec.anchor ?? 'center', offset: spec.offset ?? [0, 0], rotation: spec.rotation ?? 0, rotationAlignment: 'map' })
        .setLngLat(spec.lngLat)
        .addTo(map);
      // MapLibre makes markers focusable buttons; these are pictures.
      if (!spec.label) el.removeAttribute('role');
      el.removeAttribute('tabindex');
      have.set(spec.key, { m, el, cls: spec.className });
      changed = true;
    }
    if (changed) setEls(new Map([...have].map(([k, v]) => [k, v.el])));
  }, [map, markers]);

  useImperativeHandle(
    ref,
    () => ({
      drive: (key, lngLat, rotation) => {
        const cur = markerRefs.current.get(key);
        if (!cur) return false;
        cur.m.setLngLat(lngLat).setRotation(rotation);
        cur.el.dataset['at'] = `${lngLat[0].toFixed(7)},${lngLat[1].toFixed(7)}`;
        return true;
      },
      setData: (id, data) => {
        (map?.getSource(id) as unknown as { setData(d: unknown): void } | undefined)?.setData(data);
      },
      follow: (c, z) => {
        if (!map || held.current || map.isMoving()) return false;
        map.jumpTo({ center: c, ...(z !== undefined ? { zoom: z } : {}) });
        return true;
      },
      fit: (b) => {
        map?.fitBounds(b, { padding: PAD, bearing: map.getBearing(), duration: reducedMotion() ? 0 : 400, maxZoom: 19 });
      },
      centerOn: (c, z, animate = false) => {
        const view = { center: c, ...(z !== undefined ? { zoom: z } : {}) };
        if (animate && !reducedMotion()) map?.easeTo({ ...view, duration: 500 });
        else map?.jumpTo(view);
      },
    }),
    [map],
  );

  const turn = (d: number) => map?.rotateTo(map.getBearing() + d, { duration: reducedMotion() ? 0 : 250 });
  const zoomTo = (z: number) => map?.zoomTo(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z)), { duration: reducedMotion() ? 0 : 200 });
  const turned = Math.round(((bearing % 360) + 360) % 360);
  const byKey = new Map(markers.map((m) => [m.key, m]));
  const drawn = Object.entries(sources)
    .filter(([, fc]) => fc.features.length > 0)
    .map(([id]) => id);

  return (
    // data-*: what the map was asked to draw, bottom first (the canvas itself cannot be inspected).
    <div
      className={`geo-map ${className ?? ''}`}
      data-sources={drawn.sort().join(' ')}
      data-layers={[...(imagery ? ['imagery'] : []), ...layers.map((l) => l.id)].join(' ')}
      data-ready={map ? 'true' : 'false'}
    >
      <div ref={box} className="geo-map-canvas" />
      <div className="map-controls" role="group" aria-label="Map controls">
        <button type="button" className="mc-zoom-in" aria-label="Zoom in" disabled={!map || zoom >= MAX_ZOOM - 0.01} onClick={() => zoomTo(zoom + 1)}>
          <span aria-hidden="true">+</span>
        </button>
        <input
          type="range"
          className="mc-slider"
          aria-label="Zoom level"
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.5}
          value={Math.round(zoom * 2) / 2}
          aria-valuetext={`Zoom level ${(Math.round(zoom * 2) / 2).toString()} of ${MAX_ZOOM}`}
          disabled={!map}
          onChange={(e) => zoomTo(Number(e.target.value))}
        />
        <button type="button" className="mc-zoom-out" aria-label="Zoom out" disabled={!map || zoom <= MIN_ZOOM + 0.01} onClick={() => zoomTo(zoom - 1)}>
          <span aria-hidden="true">−</span>
        </button>
        <button type="button" className="mc-rotate" aria-label={`Turn the map left ${ROTATE_STEP}°`} disabled={!map} onClick={() => turn(-ROTATE_STEP)}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
            <path d="M5 12a7 7 0 1 0 2-5M5 4v4h4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" className="mc-rotate" aria-label={`Turn the map right ${ROTATE_STEP}°`} disabled={!map} onClick={() => turn(ROTATE_STEP)}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
            <path d="M19 12a7 7 0 1 1-2-5M19 4v4h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button
          type="button"
          className="mc-compass"
          aria-label={turned === 0 ? 'North is up' : `Turn north back up (the map is turned ${turned}°)`}
          disabled={!map}
          onClick={() => map?.resetNorth({ duration: reducedMotion() ? 0 : 300 })}
        >
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" style={{ transform: `rotate(${-bearing}deg)` }}>
            <path d="M12 3l4 9h-8z" className="needle-n" />
            <path d="M12 21l-4-9h8z" className="needle-s" />
          </svg>
          <span className="mc-n" aria-hidden="true">
            N
          </span>
        </button>
      </div>
      {[...els].map(([k, el]) => (byKey.has(k) ? createPortal(byKey.get(k)!.content, el, k) : null))}
    </div>
  );
});
