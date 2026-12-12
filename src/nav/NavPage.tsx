import { useEffect, useMemo, useRef, useState } from 'react';
import { download } from '../app/download';
import { Alert, Check, Crossing, Device, Expand, Info, Play, Route, Shrink } from '../app/icons';
import { inertOthers } from '../app/inert';
import { DemoTag } from '../app/SimulatedBanner';
import { useSite } from '../app/site-context';
import { isDemoPack } from '../core/demo-pack';
import { SitePicker } from '../app/SitePicker';
import { localToday, type LoadedPack } from '../app/sites';
import { loadAudit, saveAudit } from '../audit/store';
import { AUDIT_DEFAULTS } from '../core/audit-config';
import { auditToCsv } from '../core/audit-csv';
import { barrierTypeInfo } from '../core/barrier-types';
import { barrierNumbers, mapModel, packIsSimulated } from '../core/dashboard';
import { reportPoints } from '../core/map-features';
import { STEP_FREE_SHORT, locationIsGuess, locationToConfirm, placeStepFree } from '../core/places';
import { endNearSnap, navigate, NAV_DEFAULTS, type NavEnd, type NavOptions, type NavResult, type Step } from '../core/directions';
import { buildMetricsContext } from '../core/metrics';
import {
  addBlock,
  addUserReport,
  blockedEdgeIds,
  blockFromStep,
  removeBlock,
  setReportId,
  type PersonalBlocks,
} from '../core/personal-blocks';
import type { UnknownMode } from '../core/route';
import type { AuditFile, BarrierType, Place, ProfileId } from '../core/schema';
import { km, PROFILE_LABEL } from '../owner/format';
import { loadBlocks, saveBlocks } from './blocks-store';
import { PlaceCombobox } from './PlaceCombobox';
import { ReportForm } from './ReportForm';
import { ESRI_KEY } from '../app/imagery-key';
import { useOnline } from './ImageryLayer';
import { LiveBanner, LiveSetup } from './LiveBanner';
import { LiveMapView, RouteMapView } from './MapGL';
import { canSpeak, speak, stopSpeaking } from './speech';
import { StepIcon } from './StepIcon';
import { StepList } from './StepList';
import { useLiveNav } from './useLiveNav';

const HERE = '__here';
/** Start label for a route found after "Blocked here". */
const AFTER_BLOCK = 'the junction before the blockage';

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
  /** The personal blocks in force when it was found, to tell when it is out of date. */
  blocksKey: string;
}

interface Shown {
  req: Request;
  nav: NavResult;
  /** Set when this route was found after "Blocked here" on a step of the previous one. */
  reroute?: { stepNumber: number; stepText: string };
}

const keyOf = (ids: ReadonlySet<string>) => [...ids].sort().join(' ');

/** Barriers the route passes that still affect this person (their effect is not "none"), once each. */
function barriersOnRoute(nav: NavResult) {
  const seen = new Map<string, Step['barriers'][number]>();
  for (const s of nav.steps) for (const b of s.barriers) if (b.effect !== 'none' && !seen.has(b.barrierId)) seen.set(b.barrierId, b);
  return [...seen.values()];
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
  const [shown, setShown] = useState<Shown | null>(null);
  const simulated = useMemo(() => packIsSimulated(pack), [pack]);
  const demo = useMemo(() => isDemoPack(pack), [pack]);
  const [blocks, setBlocksState] = useState<PersonalBlocks>(() => loadBlocks(pack.meta.siteId));
  const updateBlocks = (f: (b: PersonalBlocks) => PersonalBlocks) =>
    setBlocksState((prev) => {
      const next = f(prev);
      saveBlocks(next);
      return next;
    });
  const personal = useMemo(() => blockedEdgeIds(blocks), [blocks]);
  // This device's unverified reports, drawn on the map and listed below it. Display only.
  const [saved, setSaved] = useState<AuditFile | null>(null);
  const reports = useMemo(() => (saved ? reportPoints(saved) : []), [saved]);
  useEffect(() => {
    let live = true;
    void loadAudit(pack.meta.siteId)
      .then((r) => live && setSaved(r.file))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [pack]);
  const [report, setReport] = useState<{ blockId: string; stepNumber: number; step: NavResult['steps'][number] } | null>(null);
  const [reportNote, setReportNote] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [speaking, setSpeaking] = useState(false);
  /** Step-by-step mode: the turn banner shows step `selected`, moved on by hand (no GPS tracking). */
  const [guiding, setGuiding] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const [imagery, setImagery] = useState(false);
  /** "Full screen map": the route map covers the page; everything else is inert until it closes. */
  const [full, setFull] = useState(false);
  const mapCardRef = useRef<HTMLDivElement>(null);
  const [imageryFailed, setImageryFailed] = useState(false);
  const online = useOnline();
  const startNavRef = useRef<HTMLButtonElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const turnRef = useRef<HTMLParagraphElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => () => stopSpeaking(), []);

  const opts: NavOptions = { profile, unknownMode, detourRatio };
  /** The route as planned when navigation began, and whether and where a reroute started from. */
  const session = useRef<{ planned: Shown; simulated: boolean; rerouteStart: (NavEnd & { offsetM: number }) | null } | null>(null);
  const live = useLiveNav({
    loaded,
    ctx,
    model,
    nav: shown?.nav ?? null,
    toEnd: shown ? (shown.req.to === HERE ? null : { kind: 'place', placeId: shown.req.to }) : null,
    opts: shown?.req.opts ?? opts,
    personal,
    // A reroute lives only inside the navigation session: it replaces the route on show, and
    // closeLive() restores the planned one (or keeps it, for real GPS, with the form to match).
    onReroute: (n, start) => {
      if (session.current) session.current.rerouteStart = start;
      setShown((s) => (s ? { ...s, nav: n, reroute: undefined } : s));
    },
  });
  const liveOn = live.status !== 'off';
  // The step list and the map follow the live position.
  useEffect(() => {
    if (liveOn) setSelected(live.state.step);
  }, [liveOn, live.state.step]);
  // Phones: live navigation replaces the tab bar with its own buttons (base.css).
  useEffect(() => {
    document.body.classList.toggle('live-nav', liveOn);
    return () => document.body.classList.remove('live-nav');
  }, [liveOn]);
  useEffect(() => {
    const card = mapCardRef.current;
    if (!full || !card) return;
    const undo = inertOthers(card);
    document.body.classList.add('map-full');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFull(false);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      undo();
      document.body.classList.remove('map-full');
      document.removeEventListener('keydown', onKey);
    };
  }, [full]);
  const closeLive = () => {
    live.stop();
    setLiveOpen(false);
    const s = session.current;
    session.current = null;
    if (!s?.rerouteStart) return;
    setSelected(null);
    if (s.simulated) {
      // A simulated position is never "your position" outside the simulation: back to the plan.
      setShown(s.planned);
    } else {
      // A real GPS reroute is kept; the form says so, so it and the route always match.
      setLoc({ status: 'found', end: s.rerouteStart });
      setFrom(HERE);
      setShown((sh) => (sh ? { ...sh, req: { ...sh.req, from: HERE } } : sh));
    }
  };
  const stale =
    shown !== null &&
    (shown.req.from !== from || shown.req.to !== to || JSON.stringify(shown.req.opts) !== JSON.stringify(opts) || shown.req.blocksKey !== keyOf(personal));
  const end = (v: string): NavEnd => (v === HERE ? loc.end! : { kind: 'place', placeId: v });
  // Focus the result's heading (screen readers start there) and bring the whole layout into view:
  // on phones the map then fills the top of the screen with the sheet's heading under it.
  const focusResult = () =>
    requestAnimationFrame(() => {
      const h = resultHeading.current;
      if (!h) return;
      h.focus({ preventScroll: true });
      (h.closest('.nav-layout') ?? h).scrollIntoView({ block: 'start' });
    });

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
    closeLive();
    setFull(false);
    setShown({ req: { from, to, opts, blocksKey: keyOf(personal) }, nav: navigate(ctx, end(from), end(to), { ...opts, personalBlocked: personal }) });
    setSelected(null);
    setGuiding(false);
    setReport(null);
    setReportNote(null);
    focusResult();
  };

  /** "Blocked here" on step i of the route shown: block its paths for this person and route around them. */
  const blockedHere = (i: number) => {
    if (!shown) return;
    stopSpeaking();
    setSpeaking(false);
    closeLive();
    setFull(false);
    const step = shown.nav.steps[i]!;
    const block = blockFromStep(step, i + 1, new Date().toISOString());
    const nextIds = blockedEdgeIds(addBlock(blocks, block));
    updateBlocks((b) => addBlock(b, block));
    const nav = navigate(ctx, { kind: 'node', nodeId: step.atNodeId, label: AFTER_BLOCK }, end(shown.req.to), { ...shown.req.opts, personalBlocked: nextIds });
    setShown({ req: { ...shown.req, blocksKey: keyOf(nextIds) }, nav, reroute: { stepNumber: i + 1, stepText: step.text } });
    setReport({ blockId: block.id, stepNumber: i + 1, step });
    setReportNote(null);
    setSelected(null);
    setGuiding(false);
    focusResult();
  };

  const saveReport = async (type: BarrierType | '', notes: string) => {
    if (!report) return null;
    try {
      const { file } = await loadAudit(pack.meta.siteId);
      const r = addUserReport(ctx, file, { type, notes, step: report.step, stepNumber: report.stepNumber, date: localToday(), provenance: simulated ? 'simulated' : 'audit' });
      if (!r.ok) return { field: r.field, message: r.message };
      await saveAudit(r.file);
      setSaved(r.file);
      updateBlocks((b) => setReportId(b, report.blockId, r.record.id));
      setReport(null);
      setReportNote(`Saved as report ${r.record.id} on this device. The audit team can export it from "Field audit", or you can download your reports below.`);
      return null;
    } catch (e) {
      return { field: 'type' as const, message: `The report could not be saved on this device (${e instanceof Error ? e.message : String(e)}).` };
    }
  };

  const downloadReports = async () => {
    const { file } = await loadAudit(pack.meta.siteId);
    const mine = file.observations.filter((o) => o.verification.status === 'estimated' && o.verification.basis === 'user_report');
    download(`${simulated ? 'SIMULATED-' : ''}alongside-user-reports-${pack.meta.siteId}-${localToday()}.csv`, 'text/csv', auditToCsv({ ...file, observations: mine, checks: [] }));
  };

  const nav = shown?.nav;
  const startGuide = () => {
    closeLive();
    setGuiding(true);
    setSelected(0);
    requestAnimationFrame(() => turnRef.current?.focus());
  };
  const endGuide = () => {
    setGuiding(false);
    requestAnimationFrame(() => startRef.current?.focus());
  };
  const openLive = () => {
    stopSpeaking();
    setSpeaking(false);
    setGuiding(false);
    setFull(false);
    setLiveOpen(true);
  };
  const endLive = () => {
    closeLive();
    requestAnimationFrame(() => startNavRef.current?.focus());
  };
  // Offered only when the build has an Esri API key (VITE_ESRI_KEY).
  const tilesKey = ESRI_KEY !== null && imagery && online && !imageryFailed ? ESRI_KEY : null;
  const showTiles = tilesKey !== null;
  const fixable = (id: string) => pack.barriers.find((b) => b.id === id)?.fix != null;
  // The result's heading and notices: first in the steps column (the sheet on phones), so they
  // are read and reached before the map.
  const head = nav && (
    <>
          <div className="route-head">
            {/* Read as one sentence; shown as the destination in large type, with "From …" under it (hidden from screen readers, which hear it first). */}
            <h2 id="route-h" tabIndex={-1} ref={resultHeading}>
              <span className="visually-hidden">Route from {nav.from} to </span>
              <span className="route-to">{nav.to}</span>
              <span className="route-for">, for {PROFILE_LABEL[nav.profile].toLowerCase()}</span>
            </h2>
            <p className="route-from" aria-hidden="true">
              From {nav.from}
            </p>
          </div>

          {shown &&
            [...new Set([shown.req.from, shown.req.to])]
              .map((id) => pack.places.find((p) => p.id === id))
              .filter((p) => p !== undefined && locationToConfirm(p))
              .map((p) => (
                <p key={p!.id} className={locationIsGuess(p!) ? 'notice problem' : 'notice'}>
                  {locationIsGuess(p!)
                    ? `The location of ${p!.name} is a guess and could be about 100 m out: this route may start or end in the wrong place.`
                    : `The entrance location of ${p!.name} has not yet been confirmed on campus: the route may start or end at a different door.`}
                </p>
              ))}
          {shown?.reroute && (
            <p className="notice" role="status">
              Step {shown.reroute.stepNumber} ("{shown.reroute.stepText}") is now marked blocked for you on this device. This new route starts where
              that step began and avoids it.
            </p>
          )}
          {report && (
            <ReportForm
              key={report.blockId}
              stepNumber={report.stepNumber}
              stepText={report.step.text}
              simulated={simulated}
              onSave={saveReport}
              onDismiss={() => {
                setReport(null);
                focusResult();
              }}
            />
          )}
          {reportNote && (
            <p className="notice" role="status">
              {reportNote}
            </p>
          )}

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

    </>
  );

  return (
    <>
      <form onSubmit={submit} noValidate aria-labelledby="plan-h" className="card plan-form">
        <h2 id="plan-h">Plan a route</h2>
        {formError && (
          <p className="notice problem" role="alert" tabIndex={-1} ref={errorRef}>
            {formError}
          </p>
        )}
        <div className="row">
          <div>
            <PlaceCombobox
              label="Start"
              places={places}
              value={from}
              onChange={setFrom}
              location={{
                value: HERE,
                chosenText: loc.status === 'found' ? `My location (about ${Math.round(loc.end!.offsetM)} m from the nearest junction)` : null,
                onPick: findLocation,
              }}
            />
            <p className="hint" role="status">
              {loc.status === 'finding' ? 'Finding your location…' : loc.status === 'found' ? 'Location found: "My location" is now the start.' : (loc.message ?? '')}
            </p>
          </div>
          <PlaceCombobox label="Destination" places={places} value={to} onChange={setTo} />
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
            <Route size={18} />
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
          {!nav.summary && head}
          {nav.summary &&
            (() => {
              const summary = nav.summary;
              const onRoute = barriersOnRoute(nav);
              const allVerified = summary.shares.verified >= 1 && onRoute.length === 0 && !nav.blocked;
              const current = selected === null ? null : nav.steps[selected];
              const toPlace = shown ? pack.places.find((p) => p.id === shown.req.to) : undefined;
              const imageryToggle = (
                <>
                      {ESRI_KEY !== null && (
                        <div className="choice">
                          <input
                            type="checkbox"
                            id="map-imagery"
                            checked={imagery}
                            onChange={(e) => {
                              setImagery(e.target.checked);
                              setImageryFailed(false);
                            }}
                            aria-describedby="map-imagery-hint"
                          />
                          <label htmlFor="map-imagery">Satellite imagery</label>
                        </div>
                      )}
                    </>
              );
              const imageryNotes = (
                <>
                    {ESRI_KEY !== null && (
                      <p className="visually-hidden" id="map-imagery-hint">
                        Online only: Esri World Imagery behind the route. Never stored for offline use.
                      </p>
                    )}
                    {imagery && !online && (
                      <p className="notice" role="status">
                        Satellite imagery needs an internet connection. Showing the map without it.
                      </p>
                    )}
                    {imagery && online && imageryFailed && (
                      <p className="notice" role="status">
                        Satellite imagery could not be loaded. Showing the map without it.
                      </p>
                    )}
                </>
              );
              const last = nav.steps.length - 1;
              return (
                <div className={liveOn ? 'nav-layout live' : full ? 'nav-layout full-map' : 'nav-layout'}>
                  <div className="nav-main">
                    {/* Phones: the steps column is a sheet over the map; scrolling the page drags it up. */}
                    <span className="sheet-grip" aria-hidden="true" />
                    {head}
                    {!liveOn && (
                    <div className="route-card">
                      {/* The same figures are in the first line of the list below, with the speed they assume. */}
                      <p className="eta" aria-hidden="true">
                        <span className="eta-time">{summary.minutes} min</span>
                        <span className="badge eta-dist">{km(summary.lengthM)}</span>
                      </p>
                      <ul className="route-summary">
                        <li className="sum-row muted">
                          <span className="icon-tile">
                            <Route size={18} />
                          </span>
                          <span>
                            <strong>{km(summary.lengthM)}</strong>, about {summary.minutes} min at {NAV_DEFAULTS.walkingSpeedMps.value} m/s (a placeholder speed; yours may differ).
                          </span>
                        </li>
                        <li className="sum-row">
                          <span className={allVerified ? 'icon-tile success' : 'icon-tile'}>{allVerified ? <Check size={18} /> : <Info size={18} />}</span>
                          <span>
                            How well this route is known: {Math.round(summary.shares.verified * 100)}% {demo ? 'verified (demo data)' : 'verified on foot'}, {Math.round(summary.shares.estimated * 100)}% estimated,{' '}
                            {Math.round(summary.shares.unknown * 100)}% unknown.
                          </span>
                        </li>
                        {nav.steps[0] && (
                          <li className="sum-row">
                            <span className="icon-tile">
                              <StepIcon step={nav.steps[0]} />
                            </span>
                            <span>First step: {nav.steps[0].text}</span>
                          </li>
                        )}
                        <li className="sum-row">
                          <span className="icon-tile">
                            <Crossing size={18} />
                          </span>
                          <span>
                            {summary.crossings} {summary.crossings === 1 ? 'road crossing' : 'road crossings'}.
                          </span>
                        </li>
                      </ul>
                      {/* The design's pink alert banner: words first, the icon and colour are extra cues. */}
                      {onRoute.length > 0 && (
                        <p className="alert-banner">
                          <Alert size={18} />
                          <span>
                            Passes {onRoute.length} recorded {onRoute.length === 1 ? 'barrier' : 'barriers'}: {onRoute.map((b) => `${b.label} (#${b.number})`).join(', ')}. The steps
                            say where.
                          </span>
                        </p>
                      )}
                      {blocks.blocks.length > 0 && (
                        <p className="alert-banner">
                          <Alert size={18} />
                          <span>
                            Avoids {blocks.blocks.length} {blocks.blocks.length === 1 ? 'path' : 'paths'} you marked blocked (listed below).
                          </span>
                        </p>
                      )}
                      {toPlace && <DestinationPills place={toPlace} />}
                      <p className="offline-line">
                        <Device size={16} />
                        {showTiles
                          ? 'Worked out on this device. Satellite imagery is on: map tiles for the area shown are downloaded from Esri, which can see which area was requested.'
                          : 'Worked out on this device. Nothing about your trip is sent anywhere.'}
                      </p>
                      {!guiding && !liveOpen && (
                        <div className="start-buttons">
                          {!nav.blocked && (
                            <button type="button" className="primary wide" ref={startNavRef} onClick={openLive}>
                              <Play size={18} />
                              Start navigation
                            </button>
                          )}
                          <button type="button" className={nav.blocked ? 'primary wide' : 'wide'} ref={startRef} onClick={startGuide}>
                            Start step by step
                          </button>
                        </div>
                      )}
                    </div>
                    )}

                    {liveOpen && !liveOn && (
                      <LiveSetup
                        blv={nav.profile === 'blv'}
                        problem={live.message}
                        onStart={(o) => {
                          session.current = shown ? { planned: shown, simulated: o.simulate, rerouteStart: null } : null;
                          live.start(o);
                        }}
                        onCancel={() => {
                          setLiveOpen(false);
                          requestAnimationFrame(() => startNavRef.current?.focus());
                        }}
                      />
                    )}
                    {liveOn && (
                      <LiveBanner
                        live={live}
                        nav={nav}
                        onEnd={endLive}
                        onReport={() => blockedHere(live.state.step)}
                        toPlace={toPlace}
                        offline={tilesKey === null}
                        map={(insets) =>
                          live.line && (
                            <LiveMapView
                              pack={pack}
                              ctx={ctx}
                              model={model}
                              nav={nav}
                              line={live.line}
                              pos={live.pos}
                              motion={live.motion}
                              selected={selected}
                              simulated={live.simulated}
                              imagery={tilesKey}
                              onImageryFail={() => setImageryFailed(true)}
                              reports={reports}
                              insets={insets}
                              tools={
                                <>
                                  {ESRI_KEY !== null && <div className="map-chip">{imageryToggle}</div>}
                                  {imageryNotes}
                                </>
                              }
                            />
                          )
                        }
                      />
                    )}

                    {guiding && current && (
                      <section className="turn-banner" aria-label="Current step">
                        <div className="turn-live" aria-live="polite">
                          <span className="icon-tile lime">
                            <StepIcon step={current} />
                          </span>
                          <div>
                            <p className="turn-eyebrow">
                              Step {selected! + 1} of {nav.steps.length}
                              {current.kind !== 'arrive' ? ` · ${km(current.distanceM)}` : ''}
                            </p>
                            <p className="turn-text" tabIndex={-1} ref={turnRef}>
                              {current.text}
                            </p>
                            {current.kind !== 'arrive' && <p className="turn-conf">{current.confidenceText}</p>}
                          </div>
                        </div>
                        <p className="turn-note">Moves on only when you press "Next step": it does not track where you are.</p>
                        <div className="turn-actions">
                          <button type="button" aria-disabled={selected === 0} onClick={() => selected! > 0 && setSelected(selected! - 1)}>
                            Previous step
                          </button>
                          {selected! < last ? (
                            <button type="button" className="lime" onClick={() => setSelected(selected! + 1)}>
                              Next step
                            </button>
                          ) : (
                            <button type="button" className="lime" onClick={endGuide}>
                              Finish
                            </button>
                          )}
                          <button type="button" onClick={endGuide}>
                            End step by step
                          </button>
                        </div>
                      </section>
                    )}

                    <div className="card steps-card">
                      <div className="card-head">
                        <h3>Steps</h3>
                        {canSpeak() && (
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
                        )}
                      </div>
                      <p className="hint" id="blocked-here-hint">
                        "Blocked here" avoids that step's paths in your routes, on this device only, and finds a new route from where the step starts.
                      </p>
                      <StepList nav={nav} selected={selected} onSelect={setSelected} onBlocked={blockedHere} />
                    </div>
                  </div>

                  {!liveOn && (
                    <div className={full ? 'map-card full' : 'map-card'} ref={mapCardRef}>
                      <h3 className="visually-hidden">Map</h3>
                      <div className="map-overlay map-tools-tl">
                        <button type="button" className="map-chip map-full-toggle" aria-pressed={full} onClick={() => setFull(!full)}>
                          {full ? <Shrink size={18} /> : <Expand size={18} />}
                          Full screen map
                        </button>
                        {ESRI_KEY !== null && <div className="map-chip">{imageryToggle}</div>}
                        {imageryNotes}
                        {demo && <DemoTag />}
                        {allVerified && (
                          <p className="map-pill">
                            <Check size={16} />
                            {demo ? 'Every part marked verified in demo data' : nav.profile === 'wheelchair' ? 'Step-free route, checked on foot' : 'Every part checked on foot'}
                          </p>
                        )}
                      </div>
                      {full && (
                        // The steps stay readable over the full-screen map, one at a time.
                        <div className="map-overlay full-steps">
                          <p aria-live="polite">
                            {current
                              ? `Step ${selected! + 1} of ${nav.steps.length}: ${current.text}`
                              : `Whole route, ${nav.steps.length} steps. "Next step" highlights each one. Esc leaves full screen.`}
                          </p>
                          <div className="full-steps-buttons">
                            <button type="button" aria-disabled={selected === null || selected === 0} onClick={() => selected !== null && selected > 0 && setSelected(selected - 1)}>
                              Previous step
                            </button>
                            <button type="button" aria-disabled={selected === last} onClick={() => selected !== last && setSelected(selected === null ? 0 : selected + 1)}>
                              Next step
                            </button>
                          </div>
                        </div>
                      )}
                      <RouteMapView pack={pack} ctx={ctx} model={model} nav={nav} selected={selected} imagery={tilesKey} onImageryFail={() => setImageryFailed(true)} reports={reports} />
                    </div>
                  )}
                </div>
              );
            })()}
        </section>
      )}

      {reports.length > 0 && (
        <section aria-labelledby="my-reports-h" className="card">
          <h2 id="my-reports-h">Your saved reports ({reports.length})</h2>
          <p className="hint">
            Saved on this device only. They appear on the map as "Your report (unverified)" and are not used in routes or in the owner dashboard's figures until the team
            imports them and rebuilds the data.
          </p>
          <ul className="record-list">
            {reports.map((q) => (
              <li key={q.id}>
                <p className="record-title">
                  {q.id}: {q.typeLabel}
                </p>
                <p className="record-detail">{q.lngLat ? `Near ${q.where}.` : `Not on the map: ${q.where}.`}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {blocks.blocks.length > 0 && (
        <section aria-labelledby="my-blocks-h" className="card">
          <h2 id="my-blocks-h">Paths you marked blocked</h2>
          <p className="hint">
            Kept on this device only and used in your routes, never in the owner dashboard's figures. Remove one when the way is clear again.
          </p>
          <ul className="record-list">
            {blocks.blocks.map((b) => (
              <li key={b.id}>
                <p className="record-title">{b.description}</p>
                <p className="record-detail">
                  Marked {b.createdAt.slice(0, 10)}
                  {b.reportId ? `; reported as ${b.reportId}` : '; not reported'}.
                </p>
                <button type="button" onClick={() => updateBlocks((f) => removeBlock(f, b.id))} aria-label={`Remove: ${b.description}`}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <div className="actions">
            <button type="button" onClick={() => updateBlocks((f) => ({ ...f, blocks: [] }))}>
              Remove all
            </button>
            {blocks.blocks.some((b) => b.reportId) && (
              <button type="button" onClick={() => void downloadReports()}>
                Download my reports (CSV)
              </button>
            )}
          </div>
        </section>
      )}
    </>
  );
}

/** The destination's entrance and location status as pills (design B3): the words carry the meaning. */
function DestinationPills({ place }: { place: Place }) {
  const status = placeStepFree(place);
  const step = { text: STEP_FREE_SHORT[status], cls: status === 'verified' ? 'pill pill-lime' : status === 'not_step_free' ? 'pill pill-danger' : 'pill' };
  return (
    <ul className="pill-row" aria-label={`About ${place.name}`}>
      <li className={step.cls}>
        {step.cls.includes('lime') ? <Check size={16} /> : <Info size={16} />} {step.text}
      </li>
      {locationToConfirm(place) && (
        <li className="pill">
          <Info size={16} /> Location to confirm
        </li>
      )}
    </ul>
  );
}

export function NavPage() {
  const { state } = useSite();
  return (
    <>
      <div className="notice decision-aid">
        <span className="icon-tile">
          <Alert size={18} />
        </span>
        <p>
          <strong>A decision aid, not a guide for travelling alone.</strong> Routes come from a partial audit and map data. Parts marked unknown have
          not been checked by anyone, and conditions change (works, parked cars, closed doors). Check the route yourself or with someone you trust
          before relying on it.
        </p>
      </div>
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
