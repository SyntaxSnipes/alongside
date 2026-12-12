import type { ReactNode } from 'react';
import { useSite } from '../app/site-context';
import { Alert, Check, Chart, Coins, Eye, Route, Shield, Wheelchair } from '../app/icons';
import type { Dashboard } from '../core/dashboard';
import { aed, pct, PROFILE_LABEL } from './format';

/** One stat card: label and icon tile, big number, muted caption. The icon is decorative. */
function Stat({ label, icon, tone, value, children }: { label: string; icon: ReactNode; tone?: 'danger' | 'success'; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="stat">
      <dt>
        {label}
        <span className={`icon-tile${tone ? ` ${tone}` : ''}`}>{icon}</span>
      </dt>
      <dd>
        {/* Values naming both groups are long: a smaller size keeps them in a quarter-width card. */}
        <strong className={typeof value === 'string' && value.length > 14 ? 'stat-value long' : 'stat-value'}>{value}</strong>
        {children}
      </dd>
    </div>
  );
}

/**
 * The figures the video and the written submission quote, as the design's four stat cards, with the
 * uncertainty range under each. The other headline figures follow as a short list.
 */
export function Headline({ d }: { d: Dashboard }) {
  const h = d.headline;
  const pess = (n: number) => <span className="range">if unknown paths are blocked: {n}</span>;
  return (
    <section aria-labelledby="headline-h" className="headline">
      <h2 id="headline-h" className="visually-hidden">
        Headline figures
      </h2>
      <dl className="figures">
        <Stat label="Barriers found" icon={<Alert />} tone="danger" value={h.barriers}>
          <span className="range">
            {h.barriersByProfile.wheelchair} affect wheelchair users, {h.barriersByProfile.blv} blind or low-vision people
          </span>
        </Stat>
        {(['wheelchair', 'blv'] as const).map((p) => (
          <Stat
            key={p}
            label={`Trips blocked today: ${PROFILE_LABEL[p].toLowerCase()}`}
            icon={p === 'wheelchair' ? <Wheelchair /> : <Eye />}
            value={`${h.blocked[p].optimistic} of ${h.trips}`}
          >
            {pess(h.blocked[p].pessimistic)}
          </Stat>
        ))}
        <Stat label="Trips unlocked by the plan" icon={<Check />} tone="success" value={h.unlockedWeighted.optimistic}>
          <span className="range">
            {h.unlocked.wheelchair.optimistic} wheelchair, {h.unlocked.blv.optimistic} blind / low vision, for {aed(h.planCostAED)}; if unknown
            paths are blocked: {h.unlockedWeighted.pessimistic}
          </span>
        </Stat>
      </dl>
      <p className="hint figures-note">
        Main figures count only barriers we know about (unknown paths treated as passable). The second figure treats every unknown path as
        blocked: the true value lies between the two.
      </p>
    </section>
  );
}

/** The other headline figures, after the barrier table. */
export function MoreFigures({ d }: { d: Dashboard }) {
  const { demo } = useSite();
  const h = d.headline;
  const all = d.routes.sets[0]!;
  return (
    <section aria-labelledby="more-figures-h" className="card">
      <h2 id="more-figures-h">More figures</h2>
      <dl className="more-figures">
        <div>
          <dt>
            <Coins /> Plan cost
          </dt>
          <dd>
            {aed(h.planCostAED)}{' '}
            <span className="range">
              {h.planSteps} {h.planSteps === 1 ? 'fix' : 'fixes'} within the budget of {aed(d.options.budgetAED)}
            </span>
          </dd>
        </div>
        <div>
          <dt>
            <Chart /> Cost per trip unlocked
          </dt>
          <dd>
            {h.aedPerTripUnlocked === null ? 'None unlocked' : aed(h.aedPerTripUnlocked)} <span className="range">a trip unlocked for both groups counts twice</span>
          </dd>
        </div>
        <div>
          <dt>
            <Route /> Fixes helping both groups
          </dt>
          <dd>
            {h.stepsHelpingBoth} of {h.planSteps}
          </dd>
        </div>
        <div>
          <dt>
            <Shield /> {demo ? 'Key trip routes marked verified (demo data)' : 'Key trip routes verified on foot'}
          </dt>
          <dd>
            {pct(all.byProfile.wheelchair.share.verified)} wheelchair, {pct(all.byProfile.blv.share.verified)} blind / low vision{' '}
            <span className="range">
              of route length. {demo ? 'Campus paths marked as walked (demo data)' : 'Campus paths walked'}: {pct(d.coverage.walked.shareByLength)}; checked from the desk (estimated):{' '}
              {pct(d.coverage.checkedFromDesk.shareByLength)}
            </span>
          </dd>
        </div>
      </dl>
    </section>
  );
}
