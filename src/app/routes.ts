import { useSyncExternalStore } from 'react';

// Hash routes (#/owner, #/nav, #/audit): no server rewrites needed, so the build works offline
// and from any folder or static host. See docs/DECISIONS.md.

export type RouteId = 'home' | 'owner' | 'nav' | 'audit' | 'offline' | 'not_found';

export interface RouteInfo {
  id: RouteId;
  /** Text of the page's <h1> and its <title>. */
  title: string;
  /** Label in the main navigation; absent for pages not listed there. */
  navLabel?: string;
  /** Small uppercase line above the <h1>; "{site}" becomes the chosen site's short name. */
  eyebrow?: string;
  /** One muted line under the <h1>. */
  description?: string;
}

export const ROUTES: Record<RouteId, RouteInfo> = {
  home: { id: 'home', title: 'Alongside' },
  owner: {
    id: 'owner',
    title: 'Owner dashboard',
    navLabel: 'Owner dashboard',
    eyebrow: '{site} / Access audit',
    description: 'Which fixes open the most key trips per dirham, for wheelchair users and blind or low-vision people.',
  },
  nav: {
    id: 'nav',
    title: 'Find a route',
    navLabel: 'Find a route',
    eyebrow: 'Alongside / Directions',
    description: 'Step-by-step routes for wheelchair users and blind or low-vision people, with how well each part of the route is known.',
  },
  audit: {
    id: 'audit',
    title: 'Field audit',
    navLabel: 'Field audit',
    eyebrow: 'Alongside / Field audit',
    description: 'Record barriers and stretches checked clear, on site or from a desk audit. Records stay on this phone until you export them.',
  },
  offline: {
    id: 'offline',
    title: 'Offline use',
    navLabel: 'Offline use',
    eyebrow: 'Alongside / Offline',
    description: 'What works with no connection, and which sites are saved on this device.',
  },
  not_found: { id: 'not_found', title: 'Page not found' },
};

/** Order of links in the main navigation. */
export const NAV_ORDER = ['owner', 'nav', 'audit', 'offline'] as const satisfies readonly RouteId[];

/** The phone tab bar (under 900 px): the three things people do on the move, with short labels. */
export const TAB_ORDER = [
  { id: 'nav', label: 'Route' },
  { id: 'offline', label: 'Offline' },
  { id: 'audit', label: 'Report' },
] as const satisfies readonly { id: RouteId; label: string }[];

const PATHS: Record<string, RouteId> = { '': 'home', '/': 'home', '/owner': 'owner', '/nav': 'nav', '/audit': 'audit', '/offline': 'offline' };

/** "#/owner" → "owner". Ignores a trailing slash and anything after "?". Unknown → "not_found". */
export function parseHash(hash: string): RouteId {
  const path = (hash.startsWith('#') ? hash.slice(1) : hash).split('?')[0]?.replace(/(.)\/+$/, '$1') ?? '';
  return PATHS[path] ?? 'not_found';
}

/** "#/owner?barrier=x" → URLSearchParams with barrier=x. */
export function hashQuery(hash: string): URLSearchParams {
  const i = hash.indexOf('?');
  return new URLSearchParams(i < 0 ? '' : hash.slice(i + 1));
}

export function hrefFor(id: Exclude<RouteId, 'not_found'>): string {
  return id === 'home' ? '#/' : `#/${id}`;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/** Current route, re-rendering whenever the hash changes (links, back/forward, typed URL). */
export function useHashRoute(): RouteId {
  return useSyncExternalStore(subscribe, () => parseHash(window.location.hash));
}
