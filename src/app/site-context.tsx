import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { packIsSimulated } from '../core/dashboard';
import { isDemoPack } from '../core/demo-pack';
import { DEFAULT_SITE_ID, SITES, loadPack, parsePack, type LoadedPack, type PackState, type SiteInfo } from './sites';

// The site the dashboard and the route page show: a bundled pack, or a pack file opened from the
// device (kept in memory only). The bundled choice is remembered on this device.

export type SiteChoice = { kind: 'bundled'; site: SiteInfo } | { kind: 'file'; fileName: string };

interface SiteContextValue {
  choice: SiteChoice;
  state: PackState;
  /** True as soon as the chosen site is known to contain simulated data. */
  simulated: boolean;
  /** True while the demo pack is loaded: its label then shows on every page. */
  demo: boolean;
  chooseBundled(id: string): void;
  /** Opens a pack file; resolves to an error message, or null when it loaded. */
  openFile(file: File): Promise<string | null>;
}

const STORAGE_KEY = 'butterflynav:site';
const Ctx = createContext<SiteContextValue | null>(null);

function initialSite(): SiteInfo {
  let id: string | null = null;
  try {
    id = localStorage.getItem(STORAGE_KEY);
  } catch {
    // storage unavailable (private mode): use the default
  }
  return SITES.find((s) => s.id === id) ?? SITES.find((s) => s.id === DEFAULT_SITE_ID)!;
}

export function SiteProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState<SiteChoice>(() => ({ kind: 'bundled', site: initialSite() }));
  const [state, setState] = useState<PackState>({ status: 'loading' });

  useEffect(() => {
    if (choice.kind !== 'bundled') return;
    let live = true;
    setState({ status: 'loading' });
    loadPack(choice.site).then(
      (data) => live && setState({ status: 'ready', data }),
      (e: unknown) => live && setState({ status: 'error', message: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [choice]);

  const chooseBundled = useCallback((id: string) => {
    const site = SITES.find((s) => s.id === id);
    if (!site) return;
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // not remembered; still switch
    }
    setChoice({ kind: 'bundled', site });
  }, []);

  const openFile = useCallback(async (file: File) => {
    let data: LoadedPack;
    try {
      data = parsePack(JSON.parse(await file.text()));
    } catch (e) {
      return e instanceof SyntaxError ? 'this file is not JSON' : e instanceof Error ? e.message : String(e);
    }
    setChoice({ kind: 'file', fileName: file.name });
    setState({ status: 'ready', data });
    return null;
  }, []);

  const simulated =
    (state.status === 'ready' && packIsSimulated(state.data.pack)) || (state.status !== 'ready' && choice.kind === 'bundled' && choice.site.simulated);
  const demo = state.status === 'ready' ? isDemoPack(state.data.pack) : choice.kind === 'bundled' && choice.site.demo === true;
  const value = useMemo(() => ({ choice, state, simulated, demo, chooseBundled, openFile }), [choice, state, simulated, demo, chooseBundled, openFile]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSite(): SiteContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSite outside SiteProvider');
  return v;
}
