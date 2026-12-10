import type { Dashboard, TripRow } from '../core/dashboard';
import type { ProfileId } from '../core/schema';
import { outcomeText, PROFILE_SHORT } from './format';

function Cell({ row, p, when }: { row: TripRow; p: ProfileId; when: 'today' | 'withPlan' }) {
  const r = row.byProfile[p][when];
  const unlocked = when === 'withPlan' && r.optimistic.passable && !row.byProfile[p].today.optimistic.passable;
  const noStepFree = p === 'wheelchair' && when === 'today' && row.noStepFreeRoute;
  return (
    <td>
      {noStepFree && <strong className="badge badge-danger">No step-free route found.</strong>}
      {unlocked ? (
        <strong className="badge badge-success">Unlocked: passable</strong>
      ) : noStepFree ? (
        <span className="range">{outcomeText(r.optimistic)}</span>
      ) : (
        <span className={`badge ${r.optimistic.passable ? 'badge-success' : 'badge-danger'}`}>{outcomeText(r.optimistic)}</span>
      )}
      {r.pessimistic.outcome !== r.optimistic.outcome && <span className="range">if unknown paths are blocked: {outcomeText(r.pessimistic).toLowerCase()}</span>}
      {p === 'wheelchair' && r.optimistic.entranceUnknown && <span className="range">uses an entrance not yet checked</span>}
    </td>
  );
}

export function TripTable({ d, onShow }: { d: Dashboard; onShow(tripId: string): void }) {
  if (d.trips.length === 0) {
    return (
      <section aria-labelledby="trips-h" className="card">
        <h2 id="trips-h">Trips</h2>
        <p>This site pack has no trips yet. Add places and trips (data/sites/&lt;site&gt;/places.json) and rebuild the pack.</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="trips-h" className="card">
      <h2 id="trips-h">Trips</h2>
      <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="trips-caption">
        <table className="trips data-table">
          <caption id="trips-caption">Each key trip, today and with the plan, for each group</caption>
          <thead>
            <tr>
              <th scope="col">Trip</th>
              {(['wheelchair', 'blv'] as const).flatMap((p) => [
                <th scope="col" key={`${p}-t`}>
                  {PROFILE_SHORT[p]}: today
                </th>,
                <th scope="col" key={`${p}-p`}>
                  {PROFILE_SHORT[p]}: with plan
                </th>,
              ])}
              <th scope="col" className="no-print">
                Map
              </th>
            </tr>
          </thead>
          <tbody>
            {d.trips.map((t) => (
              <tr key={t.tripId}>
                <th scope="row">
                  {t.from} to {t.to}
                  {t.weight !== 1 && <span className="range">weight {t.weight}</span>}
                  {t.locationsToConfirm.map((l) =>
                    l.guess ? (
                      <span key={l.placeId} className="range flag-guess">
                        Location is a guess: {l.name}
                      </span>
                    ) : (
                      <span key={l.placeId} className="range flag-confirm">
                        Location to confirm: {l.name}
                      </span>
                    ),
                  )}
                </th>
                <Cell row={t} p="wheelchair" when="today" />
                <Cell row={t} p="wheelchair" when="withPlan" />
                <Cell row={t} p="blv" when="today" />
                <Cell row={t} p="blv" when="withPlan" />
                <td className="no-print">
                  <button type="button" onClick={() => onShow(t.tripId)} aria-label={`Show ${t.from} to ${t.to} on the map`}>
                    Show
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
