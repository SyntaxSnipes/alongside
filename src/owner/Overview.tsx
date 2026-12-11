import type { ReactNode } from 'react';
import { Alert, Chevron, Coins, Crossing, Pin, Shield, Steps, Wheelchair } from '../app/icons';
import { barrierTypeInfo } from '../core/barrier-types';
import { barrierNumbers, type Dashboard } from '../core/dashboard';
import type { Barrier, BarrierType } from '../core/schema';
import { aed, pct } from './format';

// The dashboard's at-a-glance row: the plan as a bar list (every bar has its number) and the
// things that need the team's attention. Both repeat figures that are detailed further down.

const MAX_ROWS = 6;

/** The plan's first fixes, in the design's row style: what it is, its cost, and trips it unlocks. */
export function TopFixes({ d, barriers }: { d: Dashboard; barriers: readonly Barrier[] }) {
  const byId = new Map(barriers.map((b) => [b.id, b]));
  const numbers = barrierNumbers(barriers);
  const steps = d.rank.plan.slice(0, MAX_ROWS);
  const goDetail = () => {
    const h = document.getElementById('fixes-h');
    h?.scrollIntoView({ block: 'start' });
    h?.focus();
  };
  return (
    <section aria-labelledby="top-fixes-h" className="card">
      <div className="card-head">
        <h2 id="top-fixes-h">Top fixes in the plan</h2>
        <span className="badge">Trips unlocked</span>
      </div>
      <p className="card-sub">In the order the ranking funds them, within {aed(d.options.budgetAED)}.</p>
      {steps.length === 0 ? (
        <p>No fix within this budget makes a blocked trip passable.</p>
      ) : (
        <ol className="attn-list">
          {steps.map((s, i) => {
            const first = byId.get(s.barrierIds[0]!)!;
            const unlocked = s.byProfile.wheelchair.unlocked.length + s.byProfile.blv.unlocked.length;
            return (
              <Row
                key={s.barrierIds.join('+')}
                icon={TYPE_ICON[first.type] ?? <Alert />}
                tone={i === 0 ? 'danger' : undefined}
                title={`${i + 1}. ${s.barrierIds.map((id) => `#${numbers.get(id)} ${barrierTypeInfo(byId.get(id)!.type).label.toLowerCase()}`).join(' + ')}`}
                sub={`${aed(s.costAED)}${s.helpsBoth ? ' · helps both groups' : ''}`}
                count={
                  <>
                    {unlocked}
                    <span className="visually-hidden"> {unlocked === 1 ? 'trip' : 'trips'} unlocked</span>
                  </>
                }
              />
            );
          })}
        </ol>
      )}
      {d.rank.plan.length > MAX_ROWS && <p className="hint">and {d.rank.plan.length - MAX_ROWS} more in the plan.</p>}
      <p className="info-note">
        <Shield />
        <span>Costs are placeholders, not real prices. A trip unlocked for both groups counts twice.</span>
      </p>
      <button type="button" className="link-button" onClick={goDetail}>
        <Chevron /> Every fix in detail
      </button>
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
