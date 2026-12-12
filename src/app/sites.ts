import { useEffect, useState } from 'react';
import { SitePack, formatZodError, type BBox } from '../core/schema';
import { buildSnapIndex, type SnapIndex } from '../core/snap';
// `?url`: Vite copies each pack into the build as its own asset (cached by the service worker
// for offline use) instead of bundling 1 MB of JSON into the JavaScript.
import ausPackUrl from '../../data/sites/aus/pack.json?url';
import ausDemoPackUrl from '../../data/sites/aus-demo/pack.json?url';
import samplePackUrl from '../../data/sites/sample/pack.json?url';

export interface SiteInfo {
  id: string;
  name: string;
  /** For the page eyebrow and the sidebar, e.g. "AUS campus". */
  shortName: string;
  packUrl: string;
  simulated: boolean;
  /** The AUS demo pack: real paths, invented confidence checks (src/core/demo-pack.ts). */
  demo?: true;
  /** Present for sites the team audits: the import's box, used to check recorded coordinates. */
  audit?: { bbox: BBox };
}

export const SITES: readonly SiteInfo[] = [
  {
    id: 'aus',
    name: 'American University of Sharjah (pilot)',
    shortName: 'AUS campus',
    packUrl: ausPackUrl,
    simulated: false,
    audit: { bbox: { south: 25.3027, west: 55.4832, north: 25.3193, east: 55.5007 } },
  },
  { id: 'aus-demo', name: 'AUS (demo data)', shortName: 'AUS (demo data)', packUrl: ausDemoPackUrl, simulated: true, demo: true },
  { id: 'sample', name: 'Sample campus (SIMULATED)', shortName: 'Sample campus (simulated)', packUrl: samplePackUrl, simulated: true },
];

/** The site the dashboard and the route page open first: the AUS pilot (it has places and trips since 2026-12-10). */
export const DEFAULT_SITE_ID = 'aus';

export interface LoadedPack {
  pack: SitePack;
  snap: SnapIndex;
}

export function preparePack(pack: SitePack): LoadedPack {
  return { pack, snap: buildSnapIndex(pack.edges, pack.meta.projection) };
}

/** Validates a pack from any source (bundled or a file the user opened). */
export function parsePack(json: unknown): LoadedPack {
  const parsed = SitePack.safeParse(json);
  if (!parsed.success) throw new Error(`this is not a valid site pack:\n${formatZodError(parsed.error)}`);
  return preparePack(parsed.data);
}

const cache = new Map<string, Promise<LoadedPack>>();

export function loadPack(site: SiteInfo): Promise<LoadedPack> {
  let p = cache.get(site.id);
  if (!p) {
    p = fetch(site.packUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`could not load the site data (HTTP ${r.status})`);
        return r.json() as Promise<unknown>;
      })
      .then(parsePack);
    p.catch(() => cache.delete(site.id)); // allow a retry
    cache.set(site.id, p);
  }
  return p;
}

export type PackState = { status: 'loading' } | { status: 'ready'; data: LoadedPack } | { status: 'error'; message: string };

export function usePack(site: SiteInfo): PackState {
  const [state, setState] = useState<PackState>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    setState({ status: 'loading' });
    loadPack(site).then(
      (data) => live && setState({ status: 'ready', data }),
      (e: unknown) => live && setState({ status: 'error', message: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [site]);
  return state;
}

/** Today's date on this device, YYYY-MM-DD (local time, not UTC). */
export function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
