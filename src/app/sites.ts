import { useEffect, useState } from 'react';
import { GraphFile, formatZodError, type BBox } from '../core/schema';
import { buildSnapIndex, type SnapIndex } from '../core/snap';
// `?url`: Vite copies the file into the build as its own asset (cached by the service worker
// for offline use) instead of bundling 1 MB of JSON into the JavaScript.
import ausGraphUrl from '../../data/sites/aus/graph.json?url';

export interface SiteInfo {
  id: string;
  name: string;
  graphUrl: string;
  /** Same box as the import (scripts/import-osm.ts), used to check recorded coordinates. */
  bbox: BBox;
  simulated: boolean;
}

export const SITES: readonly SiteInfo[] = [
  {
    id: 'aus',
    name: 'American University of Sharjah (pilot)',
    graphUrl: ausGraphUrl,
    bbox: { south: 25.3027, west: 55.4832, north: 25.3193, east: 55.5007 },
    simulated: false,
  },
];

export interface LoadedGraph {
  graph: GraphFile;
  snap: SnapIndex;
}

const cache = new Map<string, Promise<LoadedGraph>>();

export function loadGraph(site: SiteInfo): Promise<LoadedGraph> {
  let p = cache.get(site.id);
  if (!p) {
    p = fetch(site.graphUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`could not load the path data (HTTP ${r.status})`);
        return r.json() as Promise<unknown>;
      })
      .then((json) => {
        const parsed = GraphFile.safeParse(json);
        if (!parsed.success) throw new Error(`the path data is not valid:\n${formatZodError(parsed.error)}`);
        return { graph: parsed.data, snap: buildSnapIndex(parsed.data.edges, parsed.data.meta.projection) };
      });
    p.catch(() => cache.delete(site.id)); // allow a retry
    cache.set(site.id, p);
  }
  return p;
}

export type GraphState = { status: 'loading' } | { status: 'ready'; data: LoadedGraph } | { status: 'error'; message: string };

export function useGraph(site: SiteInfo): GraphState {
  const [state, setState] = useState<GraphState>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    setState({ status: 'loading' });
    loadGraph(site).then(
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
