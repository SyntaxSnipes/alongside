import { AuditPage } from '../audit/AuditPage';
import { NavPage } from '../nav/NavPage';
import { OwnerPage } from '../owner/OwnerPage';
import { HomePage } from './HomePage';
import { NotFoundPage } from './NotFoundPage';
import { useHashRoute, type RouteId } from './routes';
import { Shell } from './Shell';

const PAGES: Record<RouteId, () => React.JSX.Element> = {
  home: HomePage,
  owner: OwnerPage,
  nav: NavPage,
  audit: AuditPage,
  not_found: NotFoundPage,
};

export function App() {
  const route = useHashRoute();
  const Page = PAGES[route];
  // No site pack is loaded yet (M1), so there is no simulated data to flag.
  return (
    <Shell route={route} containsSimulatedData={false}>
      <Page />
    </Shell>
  );
}
