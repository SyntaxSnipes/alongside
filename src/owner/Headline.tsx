import type { ReactNode } from 'react';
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

/** The figures the video and the written submission quote, with the uncertainty range beside each. */
export function Headline({ d }: { d: Dashboard }) {
  const h = d.headline;
  const pess = (n: number) => <span className="range">if unknown paths are blocked: {n}</span>;
  const all = d.routes.sets[0]!;
  return (
    <section aria-labelledby="headline-h" className="headline">
      <h2 id="headline-h">Headline figures</h2>
      <p className="hint">
        Main figures count only barriers we know about (unknown paths treated as passable). The second figure treats every unknown path as
        blocked: the true value lies between the two.
      </p>
      <dl className="figures">
        <Stat label="Barriers found" icon={<Alert />} tone="danger" value={h.barriers}>
          <span className="range">
            {h.barriersByProfile.wheelchair} affect wheelchair users, {h.barriersByProfile.blv} affect blind or low-vision people,{' '}
            {h.barriersAffectingBoth} affect both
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
        <Stat label="Trips unlocked by the plan" icon={<Check />} tone="success" value={`${h.unlocked.wheelchair.optimistic} wheelchair, ${h.unlocked.blv.optimistic} blind / low vision`}>
          <span className="range">
            if unknown paths are blocked: {h.unlocked.wheelchair.pessimistic} and {h.unlocked.blv.pessimistic}
          </span>
        </Stat>
        <Stat label="Plan cost" icon={<Coins />} value={aed(h.planCostAED)}>
          <span className="range">
            {h.planSteps} {h.planSteps === 1 ? 'fix' : 'fixes'} within the budget of {aed(d.options.budgetAED)}
          </span>
        </Stat>
        <Stat label="Cost per trip unlocked" icon={<Chart />} value={h.aedPerTripUnlocked === null ? 'None unlocked' : aed(h.aedPerTripUnlocked)}>
          <span className="range">a trip unlocked for both groups counts twice</span>
        </Stat>
        <Stat label="Fixes helping both groups" icon={<Route />} value={`${h.stepsHelpingBoth} of ${h.planSteps}`} />
        <Stat
          label="Key trip routes verified on foot"
          icon={<Shield />}
          value={`${pct(all.byProfile.wheelchair.share.verified)} wheelchair, ${pct(all.byProfile.blv.share.verified)} blind / low vision`}
        >
          <span className="range">
            of route length. Campus paths walked: {pct(d.coverage.walked.shareByLength)}; checked from the desk (estimated):{' '}
            {pct(d.coverage.checkedFromDesk.shareByLength)}
          </span>
        </Stat>
      </dl>
    </section>
  );
}
