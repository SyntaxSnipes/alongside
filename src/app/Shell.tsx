import { useEffect, useRef, type ReactNode } from 'react';
import { NAV_ORDER, ROUTES, hrefFor, type RouteId } from './routes';
import { SimulatedBanner } from './SimulatedBanner';
import { UpdateNotice } from './UpdateNotice';

interface ShellProps {
  route: RouteId;
  /** True when the page shows a site pack that contains simulated data. */
  containsSimulatedData: boolean;
  children: ReactNode;
}

export function Shell({ route, containsSimulatedData, children }: ShellProps) {
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  const info = ROUTES[route];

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
      <SimulatedBanner show={containsSimulatedData} />
      <header className="site-header">
        <div className="wrap site-header-inner">
          <a className="brand" href={hrefFor('home')} aria-current={route === 'home' ? 'page' : undefined}>
            ButterflyNAV
          </a>
          <nav aria-label="Main">
            <ul className="site-nav">
              {NAV_ORDER.map((id) => (
                <li key={id}>
                  <a href={hrefFor(id)} aria-current={route === id ? 'page' : undefined}>
                    {ROUTES[id].navLabel}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <UpdateNotice />
      <main id="main" ref={mainRef} tabIndex={-1} className="band">
        <div className="wrap">
          <h1 id="page-title" tabIndex={-1}>
            {info.title}
          </h1>
          {children}
        </div>
      </main>
      <footer className="site-footer band">
        <div className="wrap">
          <p>
            <strong>Prototype decision aid.</strong> It does not replace a cane, guide dog, orientation and
            mobility training or personal judgement.
          </p>
          <p>
            Map data{' '}
            <a href="https://www.openstreetmap.org/copyright" rel="noopener noreferrer">
              © OpenStreetMap contributors
            </a>
            , available under the Open Database Licence.
          </p>
          <p>Prototype for the WFEO World Engineering Day Hackathon 2027, Challenge 1: Inclusive Mobility.</p>
        </div>
      </footer>
    </>
  );
}
