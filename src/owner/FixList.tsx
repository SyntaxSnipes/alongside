import { barrierTypeInfo } from '../core/barrier-types';
import { barrierNumbers, verificationText, type Dashboard } from '../core/dashboard';
import type { PlanStep } from '../core/rank';
import type { Barrier } from '../core/schema';
import { aed } from './format';

function costSource(b: Barrier): string {
  const s = b.fix?.costSource ?? '';
  return s.startsWith('placeholder') ? 'placeholder cost, not a real price' : `source: ${s}`;
}

function Step({ s, n, byId, numbers }: { s: PlanStep; n: number; byId: ReadonlyMap<string, Barrier>; numbers: ReadonlyMap<string, number> }) {
  const wc = s.byProfile.wheelchair;
  const blv = s.byProfile.blv;
  const trips = (k: number) => `${k} ${k === 1 ? 'trip' : 'trips'}`;
  return (
    <li className="fix" id={`fix-${s.barrierIds[0]}`} data-barrier-ids={s.barrierIds.join(' ')} tabIndex={-1}>
      <h3>
        Step {n}: {s.barrierIds.map((id) => `barrier #${numbers.get(id)}, ${barrierTypeInfo(byId.get(id)!.type).label.toLowerCase()}`).join(' together with ')}
        {s.helpsBoth && <span className="badge badge-success">Helps both groups</span>}
      </h3>
      {s.barrierIds.map((id) => {
        const b = byId.get(id)!;
        return (
          <p key={id}>
            Fix: {b.fix?.description}. {aed(b.fix?.costAED ?? 0)} ({costSource(b)}
            {b.fix?.quantityAssumed ? '; quantity not measured, 1 assumed' : ''}). Barrier {verificationText(b)}
            {b.provenance === 'osm' ? ', from OpenStreetMap tags' : ''}.
          </p>
        );
      })}
      <p>
        Unlocks {trips(wc.unlocked.length)} for wheelchair users and {trips(blv.unlocked.length)} for blind or low-vision people
        {wc.cheaper.length + blv.cheaper.length > 0 ? `; makes ${trips(wc.cheaper.length + blv.cheaper.length)} at least 10% easier` : ''}
        {s.viaPairCheck ? '. Chosen as a pair: neither barrier alone opens a trip' : ''}.
      </p>
      <p className="hint">
        Running total: {aed(s.cumulativeCostAED)} unlocks {s.cumulativeUnlocked.optimistic} (if unknown paths are blocked: {s.cumulativeUnlocked.pessimistic}).
      </p>
    </li>
  );
}

export function FixList({ d, barriers }: { d: Dashboard; barriers: readonly Barrier[] }) {
  const byId = new Map(barriers.map((b) => [b.id, b]));
  const numbers = barrierNumbers(barriers);
  const bf = d.barriers;
  const listed = (ids: readonly string[]) => ids.map((id) => `#${numbers.get(id)} ${barrierTypeInfo(byId.get(id)!.type).label.toLowerCase()}`).join(', ');
  return (
    <section aria-labelledby="fixes-h" className="card">
      <h2 id="fixes-h" tabIndex={-1}>
        Ranked fixes
      </h2>
      <p className="hint">
        Each step funds the fix that unlocks the most trips per dirham, until the budget runs out. A trip is unlocked when its route, including
        barrier costs, is no more than 1.5 times the shortest path (placeholder threshold).
      </p>
      {d.rank.plan.length === 0 ? (
        <p>No fix within this budget makes a blocked trip passable.</p>
      ) : (
        <ol className="fix-list">
          {d.rank.plan.map((s, i) => (
            <Step key={s.barrierIds.join('+')} s={s} n={i + 1} byId={byId} numbers={numbers} />
          ))}
        </ol>
      )}
      {d.rank.more.length > 0 && (
        <details>
          <summary>Next if the budget grows ({d.rank.more.length})</summary>
          <ol className="fix-list" start={d.rank.plan.length + 1}>
            {d.rank.more.map((s, i) => (
              <Step key={s.barrierIds.join('+')} s={s} n={d.rank.plan.length + i + 1} byId={byId} numbers={numbers} />
            ))}
          </ol>
        </details>
      )}
      {(bf.needsCost.length > 0 || bf.noFix.length > 0 || bf.unresolvedStretch.length > 0) && (
        <>
          <h3 id="fixes-not-ranked" tabIndex={-1}>
            Not ranked
          </h3>
          <ul data-not-ranked={[...bf.needsCost, ...bf.noFix, ...bf.unresolvedStretch].join(' ')}>
            {bf.needsCost.length > 0 && <li>Fix needs a cost first: {listed(bf.needsCost)}.</li>}
            {bf.noFix.length > 0 && <li>No capital fix (for example a temporary closure): {listed(bf.noFix)}.</li>}
            {bf.unresolvedStretch.length > 0 && <li>Stretch not yet placed on the paths: {listed(bf.unresolvedStretch)}.</li>}
          </ul>
        </>
      )}
    </section>
  );
}
