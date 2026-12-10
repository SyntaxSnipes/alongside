import type { Dashboard, PlaceRow } from '../core/dashboard';
import { COORD_CONFIDENCE_WORDS, STEP_FREE_WORDS } from '../core/places';

// Every place the trips use: how sure we are of where its entrance is, and whether that
// entrance is step-free. "Location to confirm" lists what the team must check on campus.

const CATEGORY_WORDS: Record<PlaceRow['category'], string> = {
  dorm: 'Residence',
  classroom: 'Teaching',
  library: 'Library',
  gate: 'Gate',
  bus_stop: 'Bus stop',
  parking: 'Parking',
  clinic: 'Clinic',
  services: 'Services',
  sports: 'Sport',
  prayer: 'Prayer',
  other: 'Other',
};

function Location({ p }: { p: PlaceRow }) {
  return (
    <td>
      {p.guess ? (
        <strong className="badge badge-danger">Guess: check on campus</strong>
      ) : p.toConfirm ? (
        <strong className="badge badge-outline">Location to confirm</strong>
      ) : null}
      <span className="range">{p.coordConfidence ? COORD_CONFIDENCE_WORDS[p.coordConfidence] : 'not recorded'}</span>
    </td>
  );
}

export function PlaceTable({ d }: { d: Dashboard }) {
  if (d.places.length === 0) return null;
  const guesses = d.places.filter((p) => p.guess);
  const toConfirm = d.places.filter((p) => p.toConfirm);
  return (
    <section aria-labelledby="places-h" className="card">
      <h2 id="places-h" tabIndex={-1}>
        Places
      </h2>
      {guesses.map((p) => (
        <p key={p.id} className="notice problem">
          <strong>The location of {p.name} is a guess</strong> and could be about 100 m out. Its {p.trips}{' '}
          {p.trips === 1 ? 'trip' : 'trips'} may start or end in the wrong place: check it on campus before quoting figures for{' '}
          {p.trips === 1 ? 'it' : 'them'}.
        </p>
      ))}
      <p>
        {toConfirm.length === 0
          ? 'Every place location comes straight from OpenStreetMap.'
          : `${toConfirm.length} of ${d.places.length} place locations were assigned or estimated at a desk and are marked "Location to confirm".`}{' '}
        A step-free entrance counts only once the team has checked it: one the university reports is treated as not known in every figure.
      </p>
      <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="places-caption">
        <table className="places data-table">
          <caption id="places-caption">Each place, where its entrance is, and whether that entrance is step-free</caption>
          <thead>
            <tr>
              <th scope="col">Place</th>
              <th scope="col">Location</th>
              <th scope="col">Step-free entrance</th>
              <th scope="col">Trips</th>
              <th scope="col">Note</th>
            </tr>
          </thead>
          <tbody>
            {d.places.map((p) => (
              <tr key={p.id}>
                <th scope="row">
                  {p.name}
                  <span className="range">{CATEGORY_WORDS[p.category]}</span>
                </th>
                <Location p={p} />
                <td>
                  <ul className="plain">
                    {p.entrances.map((e, i) => (
                      <li key={i}>
                        {e.name && <>{e.name}: </>}
                        {STEP_FREE_WORDS[e.stepFree]}
                        {e.stepFreeSource && <span className="range">{e.stepFreeSource}</span>}
                      </li>
                    ))}
                  </ul>
                </td>
                <td>{p.trips}</td>
                <td>{p.note ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
