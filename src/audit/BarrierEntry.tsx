import { useState } from 'react';
import { BARRIER_TYPES, barrierTypeInfo, type MeasureField } from '../core/barrier-types';
import { buildBarrier, emptyBarrierForm, type BarrierForm, type EntryContext, type FieldError } from '../core/audit-entry';
import type { BarrierObservation, BarrierType } from '../core/schema';
import type { GraphState } from '../app/sites';
import { ErrorSummary, FieldMessage, errorOf } from './ErrorSummary';
import { LocationFields } from './LocationFields';

const MEASURE_LABELS: Record<MeasureField, { label: string; hint: string }> = {
  gradient_pct: { label: 'Gradient (%)', hint: 'spirit level: the gap in cm under a 1 m level is the gradient in %' },
  clear_width_cm: { label: 'Clear width (cm)', hint: 'narrowest point' },
  height_cm: { label: 'Height (cm)', hint: 'kerb height, or headroom for overhangs' },
  step_count: { label: 'Number of steps', hint: '' },
  length_m: { label: 'Length (m)', hint: 'of the whole barrier' },
};

interface Props {
  ctx: Omit<EntryContext, 'id'>;
  id: string;
  siteId: string;
  graph: GraphState;
  maxSnapM: number;
  onSave: (o: BarrierObservation, warnings: string[], photo?: File) => void;
  onCancel: () => void;
}

export function BarrierEntry({ ctx, id, siteId, graph, maxSnapM, onSave, onCancel }: Props) {
  const [form, setForm] = useState<BarrierForm>(emptyBarrierForm);
  const [photo, setPhoto] = useState<File | undefined>();
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const info = form.type === '' ? undefined : barrierTypeInfo(form.type);
  const set = (patch: Partial<BarrierForm>) => setForm((f) => ({ ...f, ...patch }));
  const err = (field: string) => errorOf(errors, field);
  const described = (field: string, hint?: string) =>
    [err(field) ? `${field}-error` : '', hint ?? ''].filter(Boolean).join(' ') || undefined;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const photoRef = photo ? `photo:${siteId}:${id}` : undefined;
    const r = buildBarrier({ ...form, ...(photoRef && { photoRef }) }, { ...ctx, id });
    setAttempt((a) => a + 1);
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    setErrors([]);
    onSave(r.value, r.warnings, photo);
  };

  return (
    <form onSubmit={submit} noValidate aria-labelledby="barrier-form-title">
      <h2 id="barrier-form-title">Record a barrier ({id})</h2>
      <ErrorSummary errors={errors} attempt={attempt} />

      <div className="field">
        <label htmlFor="type">Barrier type</label>
        <select
          id="type"
          value={form.type}
          aria-invalid={err('type') ? true : undefined}
          aria-describedby={described('type', info ? 'type-definition' : undefined)}
          onChange={(e) => set({ type: e.target.value as BarrierType | '' })}
        >
          <option value="">Choose a type…</option>
          {BARRIER_TYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <FieldMessage id="type-error" message={err('type')} />
        {info && (
          <p id="type-definition" className="hint">
            {info.definition}
          </p>
        )}
      </div>

      <LocationFields
        prefix="from"
        legend={info && info.where !== 'point' ? 'Where does it start?' : 'Where is it?'}
        hint="Stand at the barrier. If there is no signal, type the coordinates or describe the place below."
        value={form.from}
        onChange={(from) => set({ from })}
        errors={errors}
        graph={graph}
        maxSnapM={maxSnapM}
      />
      {info && info.where !== 'point' && (
        <LocationFields
          prefix="to"
          legend="Where does it end? (optional, for a long barrier)"
          value={form.to}
          onChange={(to) => set({ to })}
          errors={errors}
          graph={graph}
          maxSnapM={maxSnapM}
        />
      )}
      <div className="field">
        <label htmlFor="location-note">
          Location note <span className="hint">e.g. "north door of the library"</span>
        </label>
        <input id="location-note" value={form.locationNote} onChange={(e) => set({ locationNote: e.target.value })} />
      </div>

      {info && info.record.length > 0 && (
        <fieldset>
          <legend>Measurements (optional)</legend>
          <div className="row">
            {info.record.map((m) => {
              const fid = `measure-${m}`;
              const meta = MEASURE_LABELS[m];
              return (
                <div className="field" key={m}>
                  <label htmlFor={fid}>
                    {meta.label}
                    {meta.hint && <span className="hint"> {meta.hint}</span>}
                  </label>
                  <input
                    id={fid}
                    inputMode="decimal"
                    value={form.measures[m]}
                    aria-invalid={err(fid) ? true : undefined}
                    aria-describedby={described(fid)}
                    onChange={(e) => set({ measures: { ...form.measures, [m]: e.target.value } })}
                  />
                  <FieldMessage id={`${fid}-error`} message={err(fid)} />
                </div>
              );
            })}
          </div>
        </fieldset>
      )}

      <div className="field">
        <label htmlFor="notes">
          Notes {info?.notesRequired ? '(required for this type)' : '(optional)'}
          {info?.noteHint && <span className="hint"> {info.noteHint}</span>}
        </label>
        <textarea
          id="notes"
          rows={3}
          value={form.notes}
          aria-invalid={err('notes') ? true : undefined}
          aria-describedby={described('notes')}
          onChange={(e) => set({ notes: e.target.value })}
        />
        <FieldMessage id="notes-error" message={err('notes')} />
      </div>

      <fieldset>
        <legend>How do you know?</legend>
        <div className="choice">
          <input
            type="radio"
            id="verification-verified"
            name="verification"
            checked={form.verification === 'verified'}
            onChange={() => set({ verification: 'verified', estimateBasis: '' })}
          />
          <label htmlFor="verification-verified">I saw it on site today (verified)</label>
        </div>
        <div className="choice">
          <input
            type="radio"
            id="verification-estimated"
            name="verification"
            checked={form.verification === 'estimated'}
            onChange={() => set({ verification: 'estimated' })}
          />
          <label htmlFor="verification-estimated">Estimated, not checked on site today</label>
        </div>
        {form.verification === 'estimated' && (
          <div className="field">
            <label htmlFor="estimate-basis">Based on</label>
            <select
              id="estimate-basis"
              value={form.estimateBasis}
              aria-invalid={err('estimate-basis') ? true : undefined}
              aria-describedby={described('estimate-basis')}
              onChange={(e) => set({ estimateBasis: e.target.value as BarrierForm['estimateBasis'] })}
            >
              <option value="">Choose…</option>
              <option value="memory">A teammate's memory</option>
              <option value="imagery">Photos or imagery</option>
              <option value="other">Other (say in notes)</option>
            </select>
            <FieldMessage id="estimate-basis-error" message={err('estimate-basis')} />
          </div>
        )}
      </fieldset>

      <div className="field">
        <label htmlFor="photo">
          Photo (optional) <span className="hint">kept on this phone only; not included in exports</span>
        </label>
        <input id="photo" type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto(e.target.files?.[0])} />
      </div>

      <div className="actions">
        <button type="submit" className="primary">
          Save barrier
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
