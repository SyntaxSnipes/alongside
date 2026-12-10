import { useEffect, useRef, type ReactNode } from 'react';
import { Butterfly, Chart, Chevron, Clipboard, Route, type IconProps } from './icons';
import { NAV_ORDER, ROUTES, hrefFor, type RouteId } from './routes';
import { SimulatedBanner } from './SimulatedBanner';
import { useSite } from './site-context';
import { UpdateNotice } from './UpdateNotice';

interface ShellProps {
  route: RouteId;
  /** True when the page shows a site pack that contains simulated data. */
  containsSimulatedData: boolean;
  children: ReactNode;
}

const NAV_ICON: Record<(typeof NAV_ORDER)[number], (p: IconProps) => React.JSX.Element> = { owner: Chart, nav: Route, audit: Clipboard };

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

  // On a single-page app, changing the hash does not tell a screen reader that a new page
  // arrived. Update the title and move focus to the new page's <h1> so it is announced.
  // Skipped on first load, where the browser's normal page-load behaviour applies.
  useEffect(() => {
    document.title = route === 'home' ? 'ButterflyNAV' : `${info.title} · ButterflyNAV`;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    // A page may already have moved focus to a linked item inside <main> (e.g. the owner
    // dashboard focusing a fix linked from ButterflyNAV); child effects run first, so keep it.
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
        <header className="sidebar">
          <a className="brand" href={hrefFor('home')} aria-current={route === 'home' ? 'page' : undefined}>
            <span className="logo-tile">
              <Butterfly size={22} />
            </span>
            <span className="wordmark">ButterflyNAV</span>
          </a>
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
          <div className="workspace-card">
            <p className="nav-label">Site</p>
            <p className="workspace-name">{site.name}</p>
            <p className="workspace-meta">Works offline after the first visit</p>
          </div>
        </header>
        <div className="content">
          <UpdateNotice />
          <main id="main" ref={mainRef} tabIndex={-1}>
            {/* Inside <main> so it is in a landmark and read first after "Skip to main content". */}
            <SimulatedBanner show={containsSimulatedData} />
            <div className="page-head">
              {route !== 'home' && (
                <nav aria-label="Breadcrumb" className="breadcrumb">
                  <ol>
                    <li>
                      <a href={hrefFor('home')}>ButterflyNAV</a>
                      <Chevron />
                    </li>
                    <li aria-current="page">{info.title}</li>
                  </ol>
                </nav>
              )}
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
    </>
  );
}
