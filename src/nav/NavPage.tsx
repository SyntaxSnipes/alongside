import { useEffect, useMemo, useRef, useState } from 'react';
import { useSite } from '../app/site-context';
import { SitePicker } from '../app/SitePicker';
import type { LoadedPack } from '../app/sites';
import { AUDIT_DEFAULTS } from '../core/audit-config';
import { barrierTypeInfo } from '../core/barrier-types';
import { barrierNumbers, mapModel } from '../core/dashboard';
import { endNearSnap, navigate, NAV_DEFAULTS, type NavEnd, type NavOptions, type NavResult } from '../core/directions';
import { buildMetricsContext } from '../core/metrics';
import type { UnknownMode } from '../core/route';
import type { ProfileId } from '../core/schema';
import { km, PROFILE_LABEL } from '../owner/format';
import { PlacePicker } from './PlacePicker';
import { RouteMap } from './RouteMap';
import { canSpeak, speak, stopSpeaking } from './speech';
import { StepList } from './StepList';

const HERE = '__here';

const UNKNOWN_CHOICES: { value: UnknownMode; label: string; hint: string }[] = [
  { value: 'penalty', label: 'Prefer checked paths', hint: 'Takes a slightly longer route if it avoids paths nobody has checked.' },
  { value: 'passable', label: 'Shortest route', hint: 'Treats unchecked paths as fine. They may hold barriers nobody has recorded.' },
  { value: 'blocked', label: 'Checked paths only', hint: 'Uses only paths someone has checked. Often finds no route while the audit is incomplete.' },
];
const DETOUR_CHOICES = [1.25, 1.5, 2, 3];

interface Location {
  status: 'idle' | 'finding' | 'found' | 'error';
  message?: string;
  end?: NavEnd & { offsetM: number };
}

interface Request {
  from: string;
  to: string;
  opts: NavOptions;
}

function RouteView({ loaded }: { loaded: LoadedPack }) {
  const { pack, snap } = loaded;
  const ctx = useMemo(() => buildMetricsContext({ ...pack, config: pack.profiles, bbox: pack.meta.bbox }), [pack]);
  const model = useMemo(() => mapModel(pack), [pack]);
  const numbers = useMemo(() => barrierNumbers(pack.barriers), [pack]);
  const places = useMemo(() => [...pack.places].sort((a, b) => a.name.localeCompare(b.name)), [pack]);

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [profile, setProfile] = useState<ProfileId>('wheelchair');
  const [unknownMode, setUnknownMode] = useState<UnknownMode>('penalty');
  const [detourRatio, setDetourRatio] = useState(pack.profiles.thresholds.detourRatio.value);
  const [loc, setLoc] = useState<Location>({ status: 'idle' });
  const [shown, setShown] = useState<{ req: Request; nav: NavResult } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => () => stopSpeaking(), []);

  const opts: NavOptions = { profile, unknownMode, detourRatio };
  const stale = shown !== null && (shown.req.from !== from || shown.req.to !== to || JSON.stringify(shown.req.opts) !== JSON.stringify(opts));

  const findLocation = () => {
    if (!('geolocation' in navigator)) return setLoc({ status: 'error', message: 'This browser cannot give a location. Choose a place instead.' });
    setLoc({ status: 'finding' });
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const maxM = AUDIT_DEFAULTS.maxSnapM.value;
        const s = snap.nearest({ lat: p.coords.latitude, lon: p.coords.longitude }, maxM);
        if (!s) {
          setLoc({ status: 'error', message: `Your location is more than ${maxM} m from any mapped path of this site. Choose a place instead.` });
          return;
        }
        setLoc({ status: 'found', end: endNearSnap(ctx, s, 'your location') });
        setFrom(HERE);
      },
      (e) => setLoc({ status: 'error', message: e.code === e.PERMISSION_DENIED ? 'Location permission was refused. Choose a place instead.' : 'The location could not be found. Choose a place instead.' }),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
    );
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    stopSpeaking();
    setSpeaking(false);
    const problem = !from ? 'Choose where you start.' : !to ? 'Choose where you are going.' : from === to ? 'Start and destination are the same place.' : null;
    if (problem) {
      setFormError(problem);
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }
    setFormError(null);
    const end = (v: string): NavEnd => (v === HERE ? loc.end! : { kind: 'place', placeId: v });
    setShown({ req: { from, to, opts }, nav: navigate(ctx, end(from), end(to), opts) });
    setSelected(null);
    requestAnimationFrame(() => resultHeading.current?.focus());
  };

  const nav = shown?.nav;
  const fixable = (id: string) => pack.barriers.find((b) => b.id === id)?.fix != null;

  return (
    <>
      <form onSubmit={submit} noValidate aria-labelledby="plan-h">
        <h2 id="plan-h">Plan a route</h2>
        {formError && (
          <p className="notice problem" role="alert" tabIndex={-1} ref={errorRef}>
            {formError}
          </p>
        )}
        <div className="row">
          <div>
            <PlacePicker
              label="Start"
              places={places}
              value={from}
              onChange={setFrom}
              extra={loc.status === 'found' ? [{ value: HERE, label: `Your location (about ${Math.round(loc.end!.offsetM)} m from the nearest junction)` }] : []}
            />
            <button type="button" onClick={findLocation} disabled={loc.status === 'finding'}>
              Use my location as the start
            </button>
            <p className="hint" role="status">
              {loc.status === 'finding' ? 'Finding your location…' : loc.status === 'found' ? 'Location found: "Your location" is now the start.' : (loc.message ?? '')}
            </p>
          </div>
          <PlacePicker label="Destination" places={places} value={to} onChange={setTo} />
        </div>

        <fieldset>
          <legend>Route for</legend>
          {(['wheelchair', 'blv'] as const).map((p) => (
            <div className="choice" key={p}>
              <input type="radio" id={`nav-profile-${p}`} name="nav-profile" checked={profile === p} onChange={() => setProfile(p)} />
              <label htmlFor={`nav-profile-${p}`}>{PROFILE_LABEL[p]}</label>
            </div>
          ))}
        </fieldset>

        <details className="nav-options">
          <summary>Route options</summary>
          <fieldset>
            <legend>Paths nobody has checked</legend>
            {UNKNOWN_CHOICES.map((c) => (
              <div className="choice" key={c.value}>
                <input
                  type="radio"
                  id={`nav-unknown-${c.value}`}
                  name="nav-unknown"
                  checked={unknownMode === c.value}
                  onChange={() => setUnknownMode(c.value)}
                  aria-describedby={`nav-unknown-${c.value}-hint`}
                />
                <label htmlFor={`nav-unknown-${c.value}`}>{c.label}</label>
                <p className="hint" id={`nav-unknown-${c.value}-hint`}>
                  {c.hint}
                </p>
              </div>
            ))}
          </fieldset>
          <div className="field">
            <label htmlFor="nav-detour">Longest detour I accept, compared with the shortest path</label>
            <select id="nav-detour" value={detourRatio} onChange={(e) => setDetourRatio(Number(e.target.value))} aria-describedby="nav-detour-hint">
              {DETOUR_CHOICES.map((d) => (
                <option key={d} value={d}>
                  {d} times{d === pack.profiles.thresholds.detourRatio.value ? ' (default)' : ''}
                </option>
              ))}
            </select>
            <p className="hint" id="nav-detour-hint">
              Barriers count as extra distance. A route longer than this is reported as too long. The default is a placeholder, not a standard.
            </p>
          </div>
        </details>

        <div className="actions">
          <button type="submit" className="primary">
            Find route
          </button>
          <button
            type="button"
            onClick={() => {
              setFrom(to === HERE ? '' : to);
              setTo(from === HERE ? '' : from);
            }}
          >
            Swap start and destination
          </button>
        </div>
        {stale && (
          <p className="status warn" role="status">
            The choices changed since this route was found. Press "Find route" to update it.
          </p>
        )}
      </form>

      {nav && (
        <section aria-labelledby="route-h" className="nav-result">
          <h2 id="route-h" tabIndex={-1} ref={resultHeading}>
            Route from {nav.from} to {nav.to}, for {PROFILE_LABEL[nav.profile].toLowerCase()}
          </h2>

          {nav.blocked && (
            <div className="notice problem">
              <p>
                <strong>{nav.route ? 'No usable route. ' : ''}</strong>
                {nav.blocked.text}
              </p>
              {nav.route && <p>The route below is the best one available. It is shown so you can judge it, not as a recommendation.</p>}
              {nav.blocked.barrierIds.length > 0 && (
                <ul>
                  {nav.blocked.barrierIds.map((id) => {
                    const b = pack.barriers.find((x) => x.id === id)!;
                    const name = `barrier #${numbers.get(id)}, ${barrierTypeInfo(b.type).label.toLowerCase()}`;
                    return (
                      <li key={id}>
                        {fixable(id) ? <a href={`#/owner?barrier=${encodeURIComponent(id)}`}>See the fix for {name} on the owner dashboard</a> : `${name}: no fix recorded.`}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {nav.summary && (
            <>
              <ul className="route-summary">
                <li>
                  <strong>{km(nav.summary.lengthM)}</strong>, about {nav.summary.minutes} min at {NAV_DEFAULTS.walkingSpeedMps.value} m/s (a placeholder speed; yours may differ).
                </li>
                <li>
                  {nav.summary.crossings} {nav.summary.crossings === 1 ? 'road crossing' : 'road crossings'}.
                </li>
                <li>
                  How well this route is known: {Math.round(nav.summary.shares.verified * 100)}% verified on foot, {Math.round(nav.summary.shares.estimated * 100)}% estimated,{' '}
                  {Math.round(nav.summary.shares.unknown * 100)}% unknown.
                </li>
              </ul>
              {canSpeak() && (
                <div className="actions">
                  <button
                    type="button"
                    aria-pressed={speaking}
                    onClick={() => {
                      if (speaking) {
                        stopSpeaking();
                        setSpeaking(false);
                      } else {
                        setSpeaking(true);
                        speak(
                          nav.steps.map((s, i) => `Step ${i + 1}. ${s.text} ${s.confidenceText}`),
                          () => setSpeaking(false),
                        );
                      }
                    }}
                  >
                    Read the steps aloud
                  </button>
                </div>
              )}
              <div className="nav-layout">
                <div>
                  <h3>Steps</h3>
                  <StepList nav={nav} selected={selected} onSelect={setSelected} />
                </div>
                <div>
                  <h3>Map</h3>
                  <RouteMap pack={pack} ctx={ctx} model={model} nav={nav} selected={selected} />
                </div>
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}

export function NavPage() {
  const { state } = useSite();
  return (
    <>
      <p className="notice decision-aid">
        <strong>A decision aid, not a guide for travelling alone.</strong> Routes come from a partial audit and map data. Parts marked unknown have
        not been checked by anyone, and conditions change (works, parked cars, closed doors). Check the route yourself or with someone you trust
        before relying on it.
      </p>
      {state.status === 'loading' && <p role="status">Loading the site data…</p>}
      {state.status === 'error' && (
        <p className="notice problem" role="alert">
          The site data could not be loaded: {state.message}
        </p>
      )}
      {state.status === 'ready' &&
        (state.data.pack.places.length === 0 ? (
          <p className="notice">
            This site pack has no places yet, so there is nothing to route between. Choose another site below, or add a places.json and rebuild the pack.
          </p>
        ) : (
          <RouteView key={state.data.pack.meta.siteId + state.data.pack.meta.builtAt} loaded={state.data} />
        ))}
      <details className="no-print">
        <summary>Change site</summary>
        <SitePicker />
      </details>
    </>
  );
}
