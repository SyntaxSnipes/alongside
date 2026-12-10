import { useEffect, useMemo, useRef, useState } from 'react';
import { useSite } from '../app/site-context';
import { SITES, localToday, type LoadedPack } from '../app/sites';
import { buildDashboard, defaultWeights, mapModel, metricsJson, planCsv, totalCandidateCostAED, type Dashboard } from '../core/dashboard';
import { buildMetricsContext } from '../core/metrics';
import type { ProfileId } from '../core/schema';
import { Controls, type ControlValues } from './Controls';
import { FixList } from './FixList';
import { aed, shortDate } from './format';
import { Headline } from './Headline';
import { SiteMap } from './SiteMap';
import { TripTable } from './TripTable';

/** The default budget: an example amount, changed with the slider (docs/DECISIONS.md). */
const DEFAULT_BUDGET_AED = 100_000;

function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function SitePicker() {
  const { choice, chooseBundled, openFile } = useSite();
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <section aria-labelledby="site-h" className="no-print">
      <h2 id="site-h">Site</h2>
      <div className="row">
        <div className="field">
          <label htmlFor="site-select">Site pack</label>
          <select id="site-select" value={choice.kind === 'bundled' ? choice.site.id : '__file'} onChange={(e) => e.target.value !== '__file' && chooseBundled(e.target.value)}>
            {SITES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            {choice.kind === 'file' && <option value="__file">File: {choice.fileName}</option>}
          </select>
        </div>
        <div className="field">
          <label htmlFor="site-file">Or open a site pack file</label>
          <input
            id="site-file"
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            aria-describedby={error ? 'site-file-error' : 'site-file-hint'}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void openFile(f).then(setError);
            }}
          />
          <p className="hint" id="site-file-hint">
            A pack.json made with npm run build-pack. It stays on this device.
          </p>
          {error && (
            <p className="field-error" id="site-file-error">
              Error: {error}
            </p>
          )}
        </div>
      </div>
    </section>
  );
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
  const stem = `${d.simulated ? 'SIMULATED-' : ''}butterflynav-${pack.meta.siteId}-${localToday()}`;
  const showTrip = (id: string) => {
    setTripId(id);
    document.getElementById('map-h')?.scrollIntoView();
    document.getElementById('map-trip')?.focus();
  };

  return (
    <>
      <p className="lede">
        <strong>{pack.meta.areaName}</strong>. Pack built {shortDate(pack.meta.builtAt)}.{' '}
        {pack.meta.auditDates.length > 0 ? `Audit walks: ${pack.meta.auditDates.map(shortDate).join(', ')}.` : 'No audit walks yet: barriers come from map tags only.'}{' '}
        {pack.meta.osm ? `Paths from OpenStreetMap, extract of ${shortDate(pack.meta.osm.extractTimestamp)}.` : 'Paths are invented (simulated).'}
      </p>
      <p className="print-only">
        Budget {aed(d.options.budgetAED)}; group weights: wheelchair {d.options.weights.wheelchair}, blind / low vision {d.options.weights.blv}.
      </p>
      <Controls values={values} maxBudgetAED={maxBudget} onChange={setValues} />
      <p className="status" role="status">
        {busy
          ? 'Updating the plan…'
          : `Plan: ${d.headline.planSteps} ${d.headline.planSteps === 1 ? 'fix' : 'fixes'}, ${aed(d.headline.planCostAED)}, unlocking ${d.headline.unlockedWeighted.optimistic} ${d.headline.unlockedWeighted.optimistic === 1 ? 'trip' : 'trips'} across both groups.`}
      </p>
      <Headline d={d} />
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
      <FixList d={d} barriers={pack.barriers} />
      <TripTable d={d} onShow={showTrip} />
      <section aria-labelledby="export-h" className="no-print">
        <h2 id="export-h">Export and print</h2>
        <div className="actions">
          <button type="button" onClick={() => download(`${stem}-plan.csv`, 'text/csv', planCsv(d, pack.barriers))}>
            Download the plan (CSV)
          </button>
          <button type="button" onClick={() => download(`${stem}-metrics.json`, 'application/json', `${JSON.stringify(metricsJson(d, pack), null, 1)}\n`)}>
            Download all figures (JSON)
          </button>
          <button type="button" onClick={() => window.print()}>
            Print report
          </button>
        </div>
        {pack.meta.osm && <p className="hint">Exports include OpenStreetMap-derived data: keep the line "© OpenStreetMap contributors" with them.</p>}
      </section>
      <section aria-labelledby="caveats-h">
        <h2 id="caveats-h">Before quoting these figures</h2>
        <ul>
          <li>Costs marked "placeholder" and every threshold are unsourced starting values, not real prices or standards.</li>
          <li>Barrier effects for each group are the team's judgement and have not been reviewed by disabled people.</li>
          <li>A path is "verified" only where a teammate walked it and checked everything that group cares about.</li>
        </ul>
      </section>
    </>
  );
}

export function OwnerPage() {
  const { state } = useSite();
  return (
    <>
      <SitePicker />
      {state.status === 'loading' && <p role="status">Loading the site data…</p>}
      {state.status === 'error' && (
        <p className="notice problem" role="alert">
          The site data could not be loaded: {state.message}
        </p>
      )}
      {state.status === 'ready' && <DashboardView key={state.data.pack.meta.siteId + state.data.pack.meta.builtAt} loaded={state.data} />}
    </>
  );
}
