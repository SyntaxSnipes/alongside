import type { ProfileId } from '../core/schema';
import { aed, PROFILE_LABEL } from './format';

export interface ControlValues {
  budgetAED: number;
  weights: Record<ProfileId, number>;
}

export function Controls({ values, maxBudgetAED, onChange }: { values: ControlValues; maxBudgetAED: number; onChange(v: ControlValues): void }) {
  const setBudget = (raw: string) => {
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) onChange({ ...values, budgetAED: Math.min(n, maxBudgetAED) });
  };
  const setWeight = (p: ProfileId, raw: string) => {
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0 && n <= 5) onChange({ ...values, weights: { ...values.weights, [p]: n } });
  };
  return (
    <section aria-labelledby="controls-h" className="card controls no-print">
      <h2 id="controls-h">Budget and priorities</h2>
      <div className="field">
        <label htmlFor="budget-range">Budget: {aed(values.budgetAED)}</label>
        <input
          id="budget-range"
          type="range"
          min={0}
          max={maxBudgetAED}
          step={1000}
          value={values.budgetAED}
          aria-valuetext={aed(values.budgetAED)}
          aria-describedby="budget-hint"
          onChange={(e) => setBudget(e.target.value)}
        />
        <p className="hint" id="budget-hint">
          Up to {aed(maxBudgetAED)}, the cost of every fix that has a cost. Use the arrow keys for steps of 1,000 AED.
        </p>
      </div>
      <div className="field">
        <label htmlFor="budget-number">Budget in AED (type an exact amount)</label>
        <input id="budget-number" type="number" inputMode="numeric" min={0} max={maxBudgetAED} step={1000} value={values.budgetAED} onChange={(e) => setBudget(e.target.value)} />
      </div>
      <fieldset>
        <legend>How much each group's trips count in the ranking</legend>
        <p className="hint">1 = equal. 0 leaves a group out of the ranking (its figures are still shown).</p>
        <div className="row">
          {(['wheelchair', 'blv'] as const).map((p) => (
            <div className="field" key={p}>
              <label htmlFor={`weight-${p}`}>Weight for {PROFILE_LABEL[p].toLowerCase()}</label>
              <input id={`weight-${p}`} type="number" min={0} max={5} step={0.5} value={values.weights[p]} onChange={(e) => setWeight(p, e.target.value)} />
            </div>
          ))}
        </div>
      </fieldset>
    </section>
  );
}
