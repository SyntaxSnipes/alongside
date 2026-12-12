import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Chart, Chevron, Clipboard, Download, Menu, Report, Route, type IconProps } from './icons';
import { NAV_ORDER, ROUTES, TAB_ORDER, hrefFor, type RouteId } from './routes';
import { THEME_LABEL, useTheme, type ThemeChoice } from './theme';
import { SimulatedBanner } from './SimulatedBanner';
import { useSite } from './site-context';
import { UpdateNotice } from './UpdateNotice';

interface ShellProps {
  route: RouteId;
  /** True when the page shows a site pack that contains simulated data. */
  containsSimulatedData: boolean;
  children: ReactNode;
}

const NAV_ICON: Record<(typeof NAV_ORDER)[number], (p: IconProps) => React.JSX.Element> = { owner: Chart, nav: Route, audit: Clipboard, offline: Download };
const TAB_ICON: Record<(typeof TAB_ORDER)[number]['id'], (p: IconProps) => React.JSX.Element> = { nav: Route, offline: Download, audit: Report };

/** Light by default; dark or the device's setting on request (src/app/theme.ts). */
function ThemePicker() {
  const id = useId();
  const [choice, setChoice] = useTheme();
  return (
    <div className="theme-picker">
      <label htmlFor={id} className="nav-label">
        Colour theme
      </label>
      <select id={id} value={choice} onChange={(e) => setChoice(e.target.value as ThemeChoice)}>
        {(Object.keys(THEME_LABEL) as ThemeChoice[]).map((c) => (
          <option key={c} value={c}>
            {THEME_LABEL[c]}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The site the pages show, for the sidebar card and the eyebrow. */
function useSiteLabel(): { short: string; name: string } {
  const { choice } = useSite();
  return choice.kind === 'bundled' ? { short: choice.site.shortName, name: choice.site.name } : { short: 'Opened file', name: choice.fileName };
}

export function Shell({ route, containsSimulatedData, children }: ShellProps) {
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  const info = ROUTES[route];
  const site = useSiteLabel();
  const { demo } = useSite();
  const [menuOpen, setMenuOpen] = useState(false);
  // A new page closes the phone menu.
  useEffect(() => setMenuOpen(false), [route]);

  // On a single-page app, changing the hash does not tell a screen reader that a new page
  // arrived. Update the title and move focus to the new page's <h1> so it is announced.
  // Skipped on first load, where the browser's normal page-load behaviour applies.
  useEffect(() => {
    document.title = route === 'home' ? 'Alongside' : `${info.title} · Alongside`;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    // A page may already have moved focus to a linked item inside <main> (e.g. the owner
    // dashboard focusing a fix linked from the route page); child effects run first, so keep it.
    const active = document.activeElement;
    if (active && active !== document.body && mainRef.current?.contains(active)) return;
    document.getElementById('page-title')?.focus();
  }, [route, info.title]);

  return (
    <>
      {/* A plain href="#main" would change the hash and be read as a route, so the
          skip link moves focus itself. */}
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          mainRef.current?.focus();
        }}
      >
        Skip to main content
      </a>
      <div className="app">
        <header className={`sidebar${menuOpen ? ' menu-open' : ''}`}>
          <a className="brand" href={hrefFor('home')} aria-current={route === 'home' ? 'page' : undefined}>
            {/* Decorative: the wordmark beside it names the link. */}
            <img className="logo-tile" src="./favicon-96x96.png" alt="" width={36} height={36} />
            <span className="wordmark">Alongside</span>
          </a>
          {/* Phones: the pages and the theme sit behind this button; the tab bar below has the three main ones. */}
          <button type="button" className="menu-button" aria-expanded={menuOpen} aria-controls="side-menu" onClick={() => setMenuOpen((o) => !o)}>
            <Menu />
            Menu
          </button>
          <div className="side-menu" id="side-menu">
          <nav aria-label="Main" className="side-nav">
            <p className="nav-label" aria-hidden="true">
              Pages
            </p>
            <ul>
              {NAV_ORDER.map((id) => {
                const Icon = NAV_ICON[id];
                return (
                  <li key={id}>
                    <a href={hrefFor(id)} aria-current={route === id ? 'page' : undefined}>
                      <Icon />
                      <span>{ROUTES[id].navLabel}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
          <ThemePicker />
          <div className="workspace-card">
            <p className="nav-label">Site</p>
            <p className="workspace-name">{site.name}</p>
            <p className="workspace-meta">Works offline after the first visit</p>
          </div>
          </div>
        </header>
        <div className="content">
          <UpdateNotice />
          <main id="main" ref={mainRef} tabIndex={-1}>
            {/* Inside <main> so it is in a landmark and read first after "Skip to main content". */}
            {/* The demo pack is named as demo data in its site name and route text instead. */}
            <SimulatedBanner show={containsSimulatedData && !demo} />
            <div className="page-head">
              <div className="page-head-top">
              {route !== 'home' && (
                <nav aria-label="Breadcrumb" className="breadcrumb">
                  <ol>
                    <li>
                      <a href={hrefFor('home')}>Alongside</a>
                      <Chevron />
                    </li>
                    <li aria-current="page">{info.title}</li>
                  </ol>
                </nav>
              )}
                {/* A page may put its actions here (the owner dashboard's Print and Export). */}
                <div id="page-actions" className="page-actions no-print" />
              </div>
              {info.eyebrow && <p className="eyebrow">{info.eyebrow.replace('{site}', site.short)}</p>}
              <h1 id="page-title" tabIndex={-1}>
                {info.title}
              </h1>
              {info.description && <p className="page-desc">{info.description}</p>}
            </div>
            {children}
          </main>
          <footer className="site-footer">
            <div>
              <p>
                <strong>Prototype decision aid.</strong> It does not replace a cane, guide dog, orientation and mobility training or personal
                judgement.
              </p>
              <p>Prototype for the WFEO World Engineering Day Hackathon 2027, Challenge 1: Inclusive Mobility.</p>
            </div>
            <p>
              Map data{' '}
              <a href="https://www.openstreetmap.org/copyright" rel="noopener noreferrer">
                © OpenStreetMap contributors
              </a>
              , Open Database Licence.
            </p>
          </footer>
        </div>
      </div>
      {/* Phones only (CSS): the design's bottom tab bar. Hidden during live navigation, which has its own buttons there. */}
      <nav aria-label="Tab bar" className="tab-bar">
        <ul>
          {TAB_ORDER.map((t) => {
            const Icon = TAB_ICON[t.id];
            return (
              <li key={t.id}>
                <a href={hrefFor(t.id)} aria-current={route === t.id ? 'page' : undefined}>
                  <Icon size={22} />
                  <span>{t.label}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
