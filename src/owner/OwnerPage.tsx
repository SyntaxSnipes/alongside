import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSite } from '../app/site-context';
import { isDemoPack } from '../core/demo-pack';
import { download } from '../app/download';
import { Download, Info, Printer } from '../app/icons';
import { hashQuery } from '../app/routes';
import { SitePicker } from '../app/SitePicker';
import { localToday, type LoadedPack } from '../app/sites';
import { barrierNumbers, buildDashboard, defaultWeights, mapModel, metricsJson, planCsv, totalCandidateCostAED, type Dashboard } from '../core/dashboard';
import { buildMetricsContext } from '../core/metrics';
import type { ProfileId } from '../core/schema';
import { Controls, type ControlValues } from './Controls';
import { FixList } from './FixList';
import { aed, shortDate } from './format';
import { Headline, MoreFigures } from './Headline';
import { Attention, TopFixes } from './Overview';
import { BarrierTable } from './BarrierTable';
import { SiteMap } from './SiteMap';
import { PlaceTable } from './PlaceTable';
import { TripTable } from './TripTable';

/** The default budget: an example amount, changed with the slider (docs/DECISIONS.md). */
const DEFAULT_BUDGET_AED = 100_000;

/**
 * The route page links to "#/owner?barrier=<id>" from a blocked route. Bring that barrier's fix into
 * view and move focus to it, so keyboard and screen reader users land on it too. Returns a note
 * when the barrier has no ranked fix.
 */
function useFocusLinkedFix(numbers: ReadonlyMap<string, number>): string | null {
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    const go = () => {
      const id = hashQuery(window.location.hash).get('barrier');
      if (!id) return setNote(null);
      const li = [...document.querySelectorAll<HTMLElement>('[data-barrier-ids]')].find((el) => el.dataset.barrierIds!.split(' ').includes(id));
      const details = li?.closest('details');
      if (details) details.open = true;
      const notRanked = document.querySelector<HTMLElement>('[data-not-ranked]')?.dataset.notRanked?.split(' ').includes(id);
      const n = numbers.get(id);
      setNote(
        li
          ? null
          : notRanked
            ? `Barrier #${n} is listed under "Not ranked" below.`
            : `Barrier #${n ?? '?'} is not in the ranked list: once the fixes listed are made, fixing it would not unlock or ease any further key trip.`,
      );
      const target = li ?? (notRanked ? document.getElementById('fixes-not-ranked') : document.getElementById('fixes-h'));
      target?.scrollIntoView({ block: 'start' });
      target?.focus();
    };
    go();
    window.addEventListener('hashchange', go);
    return () => window.removeEventListener('hashchange', go);
  }, [numbers]);
  return note;
}

function DashboardView({ loaded }: { loaded: LoadedPack }) {
  const { pack } = loaded;
  const ctx = useMemo(() => buildMetricsContext({ ...pack, config: pack.profiles, bbox: pack.meta.bbox }), [pack]);
  const model = useMemo(() => mapModel(pack), [pack]);
  const maxBudget = useMemo(() => {
    const total = totalCandidateCostAED(buildDashboard(ctx, { budgetAED: Infinity, weights: defaultWeights(ctx) }).rank);
    return Math.max(1000, Math.ceil(total / 1000) * 1000);
  }, [ctx]);
  const [values, setValues] = useState<ControlValues>(() => ({ budgetAED: Math.min(DEFAULT_BUDGET_AED, maxBudget), weights: defaultWeights(ctx) }));
  const [d, setD] = useState<Dashboard>(() => buildDashboard(ctx, values));
  const [busy, setBusy] = useState(false);
  const [tripId, setTripId] = useState<string | null>(ctx.trips[0]?.id ?? null);
  const [profile, setProfile] = useState<ProfileId>('wheelchair');
  const first = useRef(true);

  // Re-rank shortly after the controls stop moving, so dragging the slider stays smooth.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setBusy(true);
    const t = setTimeout(() => {
      setD(buildDashboard(ctx, values));
      setBusy(false);
    }, 200);
    return () => clearTimeout(t);
  }, [ctx, values]);

  const planIds = useMemo(() => new Set(d.rank.plan.flatMap((s) => s.barrierIds)), [d]);
  const numbers = useMemo(() => barrierNumbers(pack.barriers), [pack]);
  const linkedNote = useFocusLinkedFix(numbers);
  const stem = `${d.simulated ? 'SIMULATED-' : ''}alongside-${pack.meta.siteId}-${localToday()}`;
  const showTrip = (id: string) => {
    setTripId(id);
    document.getElementById('map-h')?.scrollIntoView();
    document.getElementById('map-trip')?.focus();
  };

  return (
    <>
      <p className="print-only">
        Budget {aed(d.options.budgetAED)}; group weights: wheelchair {d.options.weights.wheelchair}, blind / low vision {d.options.weights.blv}.
      </p>
      <Headline d={d} />
      <Provenance pack={pack} />
      <div className="grid-map">
        <SiteMap
          pack={pack}
          ctx={ctx}
          model={model}
          planIds={planIds}
          tripId={tripId}
          onTripChange={setTripId}
          profile={profile}
          onProfileChange={setProfile}
        />
        <div className="side-cards">
          <TopFixes d={d} barriers={pack.barriers} />
          <Attention d={d} />
        </div>
      </div>
      <BarrierTable d={d} pack={pack} model={model} />
      <MoreFigures d={d} />
      <Controls values={values} maxBudgetAED={maxBudget} onChange={setValues} />
      <p className="status" role="status">
        {busy
          ? 'Updating the plan…'
          : `Plan: ${d.headline.planSteps} ${d.headline.planSteps === 1 ? 'fix' : 'fixes'}, ${aed(d.headline.planCostAED)}, unlocking ${d.headline.unlockedWeighted.optimistic} ${d.headline.unlockedWeighted.optimistic === 1 ? 'trip' : 'trips'} across both groups.`}
      </p>
      {linkedNote && (
        <p className="notice" role="status">
          {linkedNote}
        </p>
      )}
      <FixList d={d} barriers={pack.barriers} />
      <TripTable d={d} onShow={showTrip} />
      <PlaceTable d={d} />
      <section aria-labelledby="export-h" className="card no-print">
        <h2 id="export-h" tabIndex={-1}>
          Export and print
        </h2>
        <div className="actions">
          <button type="button" onClick={() => download(`${stem}-plan.csv`, 'text/csv', planCsv(d, pack.barriers))}>
            <Download />
            Download the plan (CSV)
          </button>
          <button type="button" onClick={() => download(`${stem}-metrics.json`, 'application/json', `${JSON.stringify(metricsJson(d, pack), null, 1)}\n`)}>
            <Download />
            Download all figures (JSON)
          </button>
        </div>
        {pack.meta.osm && <p className="hint">Exports include OpenStreetMap-derived data: keep the line "© OpenStreetMap contributors" with them.</p>}
      </section>
      <section aria-labelledby="reports-h" className="card">
        <h2 id="reports-h">How reports reach this dashboard</h2>
        <p className="hint">
          A report saved on someone's phone shows on that phone's route map only, as "Your report (unverified)". It changes nothing here until the team does this:
        </p>
        <ol>
          <li>
            <strong>Export:</strong> download the phone's records from Field audit (CSV or JSON).
          </li>
          <li>
            <strong>Import:</strong> run <code>npm run import-audit</code>, which checks each record and places it on the nearest path.
          </li>
          <li>
            <strong>Review duplicates:</strong> the import lists barriers of the same type within 10 m of each other; a person decides which to keep.
          </li>
          <li>
            <strong>Rebuild:</strong> run <code>npm run build-pack</code>. The figures, ranking and routes then include the reports, as estimated until someone checks them
            on foot.
          </li>
        </ol>
      </section>
      <section aria-labelledby="caveats-h" className="card">
        <h2 id="caveats-h">Before quoting these figures</h2>
        <ul>
          <li>Costs marked "placeholder" and every threshold are unsourced starting values, not real prices or standards.</li>
          <li>Barrier effects for each group are the team's judgement and have not been reviewed by disabled people.</li>
          <li>
            {isDemoPack(pack)
              ? 'This is the demo pack: its "verified" and "estimated" path labels are invented. Nobody has surveyed those paths.'
              : 'A path is "verified" only where a teammate walked it and checked everything that group cares about.'}
          </li>
          {d.places.some((p) => p.toConfirm) && (
            <li>
              {d.places.filter((p) => p.toConfirm).length} place locations are still to be confirmed on campus (see Places)
              {d.places.some((p) => p.guess) && ', and at least one is a guess'}: trips to and from them may be routed from the wrong door.
            </li>
          )}
        </ul>
      </section>
    </>
  );
}

/** Where the figures come from, under the stat cards. */
function Provenance({ pack }: { pack: LoadedPack['pack'] }) {
  return (
    <p className="info-note provenance">
      <Info />
      <span>
        <strong>{pack.meta.areaName}</strong>. Pack built {shortDate(pack.meta.builtAt)}.{' '}
        {pack.meta.auditDates.length > 0 ? `Audit walks: ${pack.meta.auditDates.map(shortDate).join(', ')}.` : 'No audit walks yet: barriers come from map tags only.'}{' '}
        {pack.meta.osm ? `Paths from OpenStreetMap, extract of ${shortDate(pack.meta.osm.extractTimestamp)}.` : 'Paths are invented (simulated).'}
      </span>
    </p>
  );
}

/** Renders into the page header's action slot (beside the breadcrumb, as in the design). */
function HeadActions({ children }: { children: ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.getElementById('page-actions')), []);
  return el ? createPortal(children, el) : null;
}

function PageActions() {
  const goExport = () => {
    const h = document.getElementById('export-h');
    h?.scrollIntoView({ block: 'start' });
    h?.focus();
  };
  return (
    <HeadActions>
      <button type="button" onClick={() => window.print()}>
        <Printer />
        Print report
      </button>
      <button type="button" className="primary" onClick={goExport}>
        <Download />
        Export summary
      </button>
    </HeadActions>
  );
}

export function OwnerPage() {
  const { state } = useSite();
  return (
    <>
      {state.status === 'ready' && <PageActions />}
      {state.status === 'loading' && <p role="status">Loading the site data…</p>}
      {state.status === 'error' && (
        <p className="notice problem" role="alert">
          The site data could not be loaded: {state.message}
        </p>
      )}
      {state.status === 'ready' && <DashboardView key={state.data.pack.meta.siteId + state.data.pack.meta.builtAt} loaded={state.data} />}
      <SitePicker />
    </>
  );
}
