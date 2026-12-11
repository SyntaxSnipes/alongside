import { useState } from 'react';
import { buildCheck, emptyCheckForm, type CheckForm, type EntryContext, type FieldError } from '../core/audit-entry';
import { Aspect, type CheckObservation } from '../core/schema';
import type { PackState } from '../app/sites';
import { ErrorSummary, FieldMessage, errorOf } from './ErrorSummary';
import { Check } from '../app/icons';
import { LocationFields } from './LocationFields';
import { SaveBar } from './SaveBar';
import { VerificationFields } from './VerificationFields';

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
  graph: PackState;
  maxSnapM: number;
  onSave: (c: CheckObservation, warnings: string[]) => void;
  onCancel: () => void;
}

/** "Checked, no barrier": a straight stretch walked and checked. */
export function CheckEntry({ ctx, id, graph, maxSnapM, onSave, onCancel }: Props) {
  const [form, setForm] = useState<CheckForm>(() => ({ ...emptyCheckForm(), aspects: [...Aspect.options] }));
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
    <form onSubmit={submit} noValidate aria-labelledby="check-form-title" className="card audit-form">
      <h2 id="check-form-title">Record a checked stretch ({id})</h2>
      <p className="hint">
        One straight stretch, junction to junction, checked for the things ticked below. Record its start and end. If it
        bends, record two stretches. From a desk audit, tick only what the imagery really shows.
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
        <legend>What was checked and found clear?</legend>
        <FieldMessage id="aspects-error" message={aspectsErr} />
        {/* Chips: a real checkbox spread over each chip (invisible), so keyboard, screen readers and forms work as usual.
            A ticked chip shows a check mark as well as the fill, so colour is not the only cue. */}
        <div className="chips">
          {Aspect.options.map((a, i) => {
            const on = form.aspects.includes(a);
            return (
              <div className="chip" key={a}>
                <input
                  type="checkbox"
                  id={i === 0 ? 'aspects' : `aspect-${a}`}
                  checked={on}
                  onChange={(e) => set({ aspects: e.target.checked ? [...form.aspects, a] : form.aspects.filter((x) => x !== a) })}
                />
                <label htmlFor={i === 0 ? 'aspects' : `aspect-${a}`}>
                  {on && <Check size={16} />}
                  {ASPECT_LABELS[a]}
                </label>
              </div>
            );
          })}
        </div>
      </fieldset>
      <VerificationFields value={form} onChange={set} errors={errors} verifiedLabel="I walked and checked it on site today" />
      <div className="field">
        <label htmlFor="location-note">Location note (optional)</label>
        <input id="location-note" value={form.locationNote} onChange={(e) => set({ locationNote: e.target.value })} />
      </div>
      <div className="field">
        <label htmlFor="notes">Notes (optional)</label>
        <textarea id="notes" rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
      </div>
      <SaveBar label="Save checked stretch" onCancel={onCancel} />
    </form>
  );
}
