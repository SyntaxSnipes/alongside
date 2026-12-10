import type { Dashboard } from '../core/dashboard';
import { aed, pct, PROFILE_LABEL } from './format';

/** The figures the video and the written submission quote, with the uncertainty range beside each. */
export function Headline({ d }: { d: Dashboard }) {
  const h = d.headline;
  const pess = (n: number) => <span className="range">if unknown paths are blocked: {n}</span>;
  const all = d.routes.sets[0]!;
  return (
    <section aria-labelledby="headline-h">
      <h2 id="headline-h">Headline figures</h2>
      <p className="hint">
        Main figures count only barriers we know about (unknown paths treated as passable). The second figure treats
        every unknown path as blocked: the true value lies between the two.
      </p>
      <dl className="figures">
        <div>
          <dt>Barriers found</dt>
          <dd>
            <strong>{h.barriers}</strong>
            <span>
              {h.barriersByProfile.wheelchair} affect wheelchair users, {h.barriersByProfile.blv} affect blind or low-vision people, {h.barriersAffectingBoth} affect both
            </span>
          </dd>
        </div>
        {(['wheelchair', 'blv'] as const).map((p) => (
          <div key={p}>
            <dt>Trips blocked today: {PROFILE_LABEL[p].toLowerCase()}</dt>
            <dd>
              <strong>
                {h.blocked[p].optimistic} of {h.trips}
              </strong>
              {pess(h.blocked[p].pessimistic)}
            </dd>
          </div>
        ))}
        <div>
          <dt>Trips unlocked by the plan</dt>
          <dd>
            <strong>
              {h.unlocked.wheelchair.optimistic} wheelchair, {h.unlocked.blv.optimistic} blind / low vision
            </strong>
            <span className="range">
              if unknown paths are blocked: {h.unlocked.wheelchair.pessimistic} and {h.unlocked.blv.pessimistic}
            </span>
          </dd>
        </div>
        <div>
          <dt>Plan cost</dt>
          <dd>
            <strong>{aed(h.planCostAED)}</strong>
            <span>
              {h.planSteps} {h.planSteps === 1 ? 'fix' : 'fixes'} within the budget of {aed(d.options.budgetAED)}
            </span>
          </dd>
        </div>
        <div>
          <dt>Cost per trip unlocked</dt>
          <dd>
            <strong>{h.aedPerTripUnlocked === null ? 'None unlocked' : aed(h.aedPerTripUnlocked)}</strong>
            <span>a trip unlocked for both groups counts twice</span>
          </dd>
        </div>
        <div>
          <dt>Fixes helping both groups</dt>
          <dd>
            <strong>
              {h.stepsHelpingBoth} of {h.planSteps}
            </strong>
          </dd>
        </div>
        <div>
          <dt>Key trip routes verified on foot</dt>
          <dd>
            <strong>
              {pct(all.byProfile.wheelchair.share.verified)} wheelchair, {pct(all.byProfile.blv.share.verified)} blind / low vision
            </strong>
            <span>
              of route length. Campus paths walked: {pct(d.coverage.walked.shareByLength)}; checked from the desk (estimated):{' '}
              {pct(d.coverage.checkedFromDesk.shareByLength)}
            </span>
          </dd>
        </div>
      </dl>
    </section>
  );
}
