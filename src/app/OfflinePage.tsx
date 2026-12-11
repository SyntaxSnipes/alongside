import { useEffect, useState } from 'react';
import { useOnline } from '../nav/ImageryLayer';
import { Check, Download, Info, Wifi } from './icons';
import { ESRI_KEY } from './imagery-key';
import { hrefFor } from './routes';
import { SITES } from './sites';

type Saved = { status: 'checking' } | { status: 'saved'; bytes: number } | { status: 'not_saved' } | { status: 'unknown' };

/** Whether this browser's offline cache holds `url` (the service worker's precache), and its size. */
async function savedCopy(url: string): Promise<Saved> {
  if (!('caches' in window)) return { status: 'unknown' };
  try {
    const r = await caches.match(new URL(url, window.location.href).href, { ignoreSearch: true });
    return r ? { status: 'saved', bytes: (await r.blob()).size } : { status: 'not_saved' };
  } catch {
    return { status: 'unknown' };
  }
}

const mb = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

/**
 * Offline use, in the style of the design's "03 · Offline maps". Nothing here is a claim: the list
 * reads this device's own cache, and the connection line reads the browser's online state.
 */
export function OfflinePage() {
  const online = useOnline();
  const [saved, setSaved] = useState<Record<string, Saved>>(() => Object.fromEntries(SITES.map((s) => [s.id, { status: 'checking' } as Saved])));
  const [appSaved, setAppSaved] = useState<boolean | null>(null);

  useEffect(() => {
    let live = true;
    const check = () => {
      void Promise.all(SITES.map(async (s) => [s.id, await savedCopy(s.packUrl)] as const)).then((rows) => live && setSaved(Object.fromEntries(rows)));
      setAppSaved('serviceWorker' in navigator ? navigator.serviceWorker.controller !== null : false);
    };
    check();
    // On the very first visit the service worker is still saving: check again once it is active.
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.ready.then(() => live && check());
      navigator.serviceWorker.addEventListener('controllerchange', check);
    }
    return () => {
      live = false;
      if ('serviceWorker' in navigator) navigator.serviceWorker.removeEventListener('controllerchange', check);
    };
  }, []);

  const total = Object.values(saved).reduce((n, s) => n + (s.status === 'saved' ? s.bytes : 0), 0);
  return (
    <>
      <section className="feature-card" aria-labelledby="no-signal-h">
        <h2 id="no-signal-h">
          <Download />
          Use it without signal
        </h2>
        <p>
          After the first visit with a connection, routes, the owner dashboard and field audit records all work with no signal. Nothing about a
          trip is sent anywhere.
        </p>
      </section>

      <p className={`status-line${online ? '' : ' offline'}`} role="status">
        <Wifi />
        {online ? 'You are online now.' : 'You are offline now: everything below still works.'}
      </p>

      <section aria-labelledby="saved-h">
        <div className="section-head">
          <h2 id="saved-h">Saved on this device</h2>
          {total > 0 && <span className="section-meta">{mb(total)} of site data</span>}
        </div>
        <ul className="row-cards">
          {SITES.map((s) => {
            const v = saved[s.id]!;
            return (
              <li key={s.id} className="row-card">
                <span className={`icon-tile${v.status === 'saved' ? ' lime-sm' : ''}`}>{v.status === 'saved' ? <Check /> : <Download />}</span>
                <span className="row-text">
                  <span className="row-title">{s.name}</span>
                  <span className="row-sub">
                    {v.status === 'checking'
                      ? 'Checking…'
                      : v.status === 'saved'
                        ? `${mb(v.bytes)} · saved on this device`
                        : v.status === 'not_saved'
                          ? 'Not saved yet: open Alongside once with a connection'
                          : 'This browser cannot say whether it is saved'}
                  </span>
                </span>
                <span className={`badge ${v.status === 'saved' ? 'badge-success' : 'badge-outline'}`}>{v.status === 'saved' ? 'Saved' : 'Not saved'}</span>
              </li>
            );
          })}
          <li className="row-card">
            <span className={`icon-tile${appSaved ? ' lime-sm' : ''}`}>{appSaved ? <Check /> : <Download />}</span>
            <span className="row-text">
              <span className="row-title">The app itself</span>
              <span className="row-sub">{appSaved ? 'Pages, font and icons: saved on this device' : 'Not saved yet: it saves itself on the first visit with a connection'}</span>
            </span>
            <span className={`badge ${appSaved ? 'badge-success' : 'badge-outline'}`}>{appSaved ? 'Saved' : 'Not saved'}</span>
          </li>
        </ul>
      </section>

      <section aria-labelledby="needs-h">
        <h2 id="needs-h">What needs a connection</h2>
        <ul className="plain-list">
          {ESRI_KEY !== null && <li>Satellite imagery behind the route map: online only, and never saved on the device.</li>}
          <li>Getting a new version of Alongside or of a site's map data. You are asked before the page reloads.</li>
          <li>
            Sending audit records to the team: they stay on this device until you export them from <a href={hrefFor('audit')}>Field audit</a>.
          </li>
        </ul>
      </section>

      <p className="info-note">
        <Info />
        <span>GPS works with no signal, but the location it gives can be less accurate indoors or between tall buildings.</span>
      </p>
    </>
  );
}
