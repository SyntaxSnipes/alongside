import { AuditPage } from '../audit/AuditPage';
import { NavPage } from '../nav/NavPage';
import { OwnerPage } from '../owner/OwnerPage';
import { HomePage } from './HomePage';
import { NotFoundPage } from './NotFoundPage';
import { OfflinePage } from './OfflinePage';
import { useHashRoute, type RouteId } from './routes';
import { Shell } from './Shell';
import { SiteProvider, useSite } from './site-context';

const PAGES: Record<RouteId, () => React.JSX.Element> = {
  home: HomePage,
  owner: OwnerPage,
  nav: NavPage,
  audit: AuditPage,
  offline: OfflinePage,
  not_found: NotFoundPage,
};

/** Pages that show the chosen site pack, and so carry its SIMULATED banner. */
const SHOWS_PACK: ReadonlySet<RouteId> = new Set(['owner', 'nav']);

function Routed() {
  const route = useHashRoute();
  const { simulated } = useSite();
  const Page = PAGES[route];
  return (
    <Shell route={route} containsSimulatedData={SHOWS_PACK.has(route) && simulated}>
      <Page />
    </Shell>
  );
}

export function App() {
  return (
    <SiteProvider>
      <Routed />
    </SiteProvider>
  );
}
