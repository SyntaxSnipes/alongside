import { useState } from 'react';
import { buildCheck, emptyPoint, type CheckForm, type EntryContext, type FieldError } from '../core/audit-entry';
import { Aspect, type CheckObservation } from '../core/schema';
import type { GraphState } from '../app/sites';
import { ErrorSummary, FieldMessage, errorOf } from './ErrorSummary';
import { LocationFields } from './LocationFields';

export const ASPECT_LABELS: Record<Aspect, string> = {
  steps: 'Steps',
  kerb: 'Kerbs',
  slope: 'Slope',
  surface: 'Surface',
  width: 'Width',
  obstruction: 'Obstructions',
  head_height: 'Head-height hazards',
  crossing_signal: 'Crossing signals',
  tactile: 'Tactile paving',
  shoreline: 'Guiding edge (shoreline)',
};

interface Props {
  ctx: Omit<EntryContext, 'id'>;
  id: string;
  graph: GraphState;
  maxSnapM: number;
  onSave: (c: CheckObservation, warnings: string[]) => void;
  onCancel: () => void;
}

/** "Checked, no barrier": a straight stretch walked and checked. */
export function CheckEntry({ ctx, id, graph, maxSnapM, onSave, onCancel }: Props) {
  const [form, setForm] = useState<CheckForm>(() => ({
    from: emptyPoint(),
    to: emptyPoint(),
    aspects: [...Aspect.options],
    locationNote: '',
    notes: '',
  }));
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const set = (patch: Partial<CheckForm>) => setForm((f) => ({ ...f, ...patch }));
  const aspectsErr = errorOf(errors, 'aspects');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = buildCheck(form, { ...ctx, id });
    setAttempt((a) => a + 1);
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    setErrors([]);
    onSave(r.value, r.warnings);
  };

  return (
    <form onSubmit={submit} noValidate aria-labelledby="check-form-title">
      <h2 id="check-form-title">Record a checked stretch ({id})</h2>
      <p className="hint">
        Walk one straight stretch, junction to junction, and check it. Record its start and end. If it bends, record two
        stretches.
      </p>
      <ErrorSummary errors={errors} attempt={attempt} />
      <LocationFields prefix="from" legend="Start of the stretch" value={form.from} onChange={(from) => set({ from })} errors={errors} graph={graph} maxSnapM={maxSnapM} />
      <LocationFields
        prefix="to"
        legend="End of the stretch (optional: leave blank to mark only the nearest path)"
        value={form.to}
        onChange={(to) => set({ to })}
        errors={errors}
        graph={graph}
        maxSnapM={maxSnapM}
      />
      <fieldset aria-describedby={aspectsErr ? 'aspects-error' : undefined}>
        <legend>What did you check and find no barrier?</legend>
        <FieldMessage id="aspects-error" message={aspectsErr} />
        <div className="checks">
          {Aspect.options.map((a, i) => (
            <div className="choice" key={a}>
              <input
                type="checkbox"
                id={i === 0 ? 'aspects' : `aspect-${a}`}
                checked={form.aspects.includes(a)}
                onChange={(e) => set({ aspects: e.target.checked ? [...form.aspects, a] : form.aspects.filter((x) => x !== a) })}
              />
              <label htmlFor={i === 0 ? 'aspects' : `aspect-${a}`}>{ASPECT_LABELS[a]}</label>
            </div>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor="location-note">Location note (optional)</label>
        <input id="location-note" value={form.locationNote} onChange={(e) => set({ locationNote: e.target.value })} />
      </div>
      <div className="field">
        <label htmlFor="notes">Notes (optional)</label>
        <textarea id="notes" rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
      </div>
      <div className="actions">
        <button type="submit" className="primary">
          Save checked stretch
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
