import type { ReactNode } from 'react';
import { Alert, Coins, Crossing, Pin, Shield, Steps, Wheelchair } from '../app/icons';
import { barrierTypeInfo } from '../core/barrier-types';
import { barrierNumbers, type Dashboard } from '../core/dashboard';
import type { Barrier, BarrierType } from '../core/schema';
import { aed, pct } from './format';

// The dashboard's at-a-glance row: the plan as a bar list (every bar has its number) and the
// things that need the team's attention. Both repeat figures that are detailed further down.

const MAX_BARS = 8;

/** Ranked fixes as bars of trips unlocked per 10,000 AED. Darkest bar = first funded. */
export function FixBars({ d, barriers }: { d: Dashboard; barriers: readonly Barrier[] }) {
  const byId = new Map(barriers.map((b) => [b.id, b]));
  const numbers = barrierNumbers(barriers);
  const steps = d.rank.plan.slice(0, MAX_BARS);
  const max = Math.max(...steps.map((s) => s.per10kAED ?? 0), 0);
  const name = (ids: readonly string[]) => ids.map((id) => `#${numbers.get(id)} ${barrierTypeInfo(byId.get(id)!.type).label.toLowerCase()}`).join(' + ');
  return (
    <section aria-labelledby="bars-h" className="card">
      <div className="card-head">
        <h2 id="bars-h">The plan at a glance</h2>
        <span className="badge">Per 10,000 AED</span>
      </div>
      {steps.length === 0 ? (
        <p>No fix within this budget makes a blocked trip passable.</p>
      ) : (
        <ol className="bar-list">
          {steps.map((s, i) => {
            const v = s.per10kAED ?? 0;
            return (
              <li key={s.barrierIds.join('+')}>
                <span className="bar-label">
                  Step {i + 1}: {name(s.barrierIds)}
                </span>
                <span className="bar-track" aria-hidden="true">
                  <span className={`bar bar-${Math.min(i + 1, 4)}`} style={{ width: `${max > 0 ? Math.max(2, (v / max) * 100) : 0}%` }} />
                </span>
                <span className="bar-value">
                  {v.toFixed(2)} <span className="bar-unit">trips per 10,000 AED</span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {d.rank.plan.length > MAX_BARS && <p className="hint">and {d.rank.plan.length - MAX_BARS} more steps in the plan (see Ranked fixes).</p>}
      <p className="info-note">
        <Shield />
        <span>
          Trips are counted for both groups. Costs are placeholders, not real prices: {aed(d.headline.planCostAED)} in total for this plan.
        </span>
      </p>
    </section>
  );
}

function Row({ icon, tone, title, sub, count }: { icon: ReactNode; tone?: 'danger' | 'success'; title: string; sub: string; count: ReactNode }) {
  return (
    <li>
      <span className={`icon-tile${tone ? ` ${tone}` : ''}`}>{icon}</span>
      <span className="attn-text">
        <span className="attn-title">{title}</span>
        <span className="attn-sub">{sub}</span>
      </span>
      <span className="attn-count">{count}</span>
    </li>
  );
}

const TYPE_ICON: Partial<Record<BarrierType, ReactNode>> = { steps_no_ramp: <Steps />, uncontrolled_crossing: <Crossing /> };

/** What the team should look at next: barriers by type, then open questions with counts. */
export function Attention({ d }: { d: Dashboard }) {
  const types = (Object.entries(d.barriers.byType) as [BarrierType, number][]).sort((a, b) => b[1] - a[1]);
  const noStepFree = d.trips.filter((t) => t.noStepFreeRoute).length;
  const toConfirm = d.places.filter((p) => p.toConfirm).length;
  const unknownShare = d.routes.sets[0]?.byProfile.wheelchair.share.unknown ?? 0;
  return (
    <section aria-labelledby="attn-h" className="card">
      <h2 id="attn-h">What needs attention</h2>
      <ul className="attn-list">
        {types.map(([t, n]) => (
          <Row key={t} icon={TYPE_ICON[t] ?? <Alert />} tone="danger" title={barrierTypeInfo(t).label} sub="Barriers found" count={n} />
        ))}
        {d.trips.length > 0 && (
          <Row icon={<Wheelchair />} tone="danger" title="No step-free route found" sub={`Key trips, of ${d.trips.length}`} count={noStepFree} />
        )}
        {toConfirm > 0 && <Row icon={<Pin />} title="Locations to confirm" sub="Check these entrances on campus" count={toConfirm} />}
        {d.barriers.needsCost.length > 0 && <Row icon={<Coins />} title="Fixes that need a cost" sub="Not ranked until priced" count={d.barriers.needsCost.length} />}
        {d.trips.length > 0 && <Row icon={<Shield />} title="Key route length unknown" sub="For wheelchair users; nobody has checked it" count={pct(unknownShare)} />}
      </ul>
    </section>
  );
}
