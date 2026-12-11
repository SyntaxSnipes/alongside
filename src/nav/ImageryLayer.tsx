import { useEffect, useMemo, useState, type RefObject } from 'react';
import type { Bounds } from '../core/dashboard';
import { mapProjection } from '../core/live-nav';
import type { SitePack } from '../core/schema';
import { chooseZoom, ESRI_IMAGERY, tileBounds, tilesFor } from '../core/tiles';

// Optional satellite imagery behind the route, online only, offered only when the build has an
// API key (src/app/imagery-key.ts). Tiles come straight from Esri's server; the service worker does not cache them (no runtime caching is configured), so nothing
// is kept for offline use. With no connection, or when a tile fails, the page shows the plain
// map and says why (docs/DECISIONS.md, 2026-12-11).

/** True while the browser reports a network connection. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** Rendered size of an element in CSS pixels (a fallback before the first layout). */
export function useSize(ref: RefObject<Element | null>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 600, h: 450 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => {
      const r = e?.contentRect;
      if (r && r.width > 0 && r.height > 0) setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Imagery tiles covering the view, placed in the map's metre coordinates. Hidden from assistive technology. */
export function ImageryLayer({ pack, view, widthPx, apiKey, onFail }: { pack: SitePack; view: Bounds; widthPx: number; apiKey: string; onFail: () => void }) {
  const proj = useMemo(() => mapProjection(pack.meta.projection), [pack]);
  const nw = proj.toLatLon([view.minX, view.minY]);
  const se = proj.toLatLon([view.maxX, view.maxY]);
  const z = chooseZoom(view.maxX - view.minX, widthPx, nw.lat);
  const tiles = tilesFor({ north: nw.lat, south: se.lat, west: nw.lon, east: se.lon }, z);
  return (
    <g className="imagery" aria-hidden="true">
      {tiles.map((t) => {
        const b = tileBounds(t.x, t.y, t.z);
        const a = proj.toXY(b.north, b.west);
        const c = proj.toXY(b.south, b.east);
        // A hair of overlap hides the seams between neighbouring tiles.
        const pad = (c[0] - a[0]) * 0.002;
        return (
          <image
            key={`${t.z}/${t.x}/${t.y}`}
            href={ESRI_IMAGERY.url(t.z, t.x, t.y, apiKey)}
            x={a[0] - pad}
            y={a[1] - pad}
            width={c[0] - a[0] + 2 * pad}
            height={c[1] - a[1] + 2 * pad}
            preserveAspectRatio="none"
            onError={onFail}
          />
        );
      })}
    </g>
  );
}

/** The imagery credit, shown on the map itself while tiles are drawn. */
export function ImageryCredit() {
  return <p className="imagery-credit">Imagery: {ESRI_IMAGERY.attribution}</p>;
}
