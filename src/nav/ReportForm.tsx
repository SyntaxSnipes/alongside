import { useId, useState } from 'react';
import { BARRIER_TYPES } from '../core/barrier-types';
import type { BarrierType } from '../core/schema';

interface Props {
  stepNumber: number;
  stepText: string;
  simulated: boolean;
  onSave(type: BarrierType | '', notes: string): Promise<{ field: 'type' | 'notes'; message: string } | null>;
  onDismiss(): void;
}

/**
 * The offer after "Blocked here": save the obstacle as an audit record for the team. Optional, and
 * clearly separate from the personal block, which already applies whatever the person chooses.
 */
export function ReportForm({ stepNumber, stepText, simulated, onSave, onDismiss }: Props) {
  const id = useId();
  const [type, setType] = useState<BarrierType | ''>('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<{ field: 'type' | 'notes'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="report-form"
      aria-labelledby={`${id}-h`}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void onSave(type, notes).then((err) => {
          setBusy(false);
          setError(err);
          if (err) requestAnimationFrame(() => document.getElementById(`${id}-${err.field}`)?.focus());
        });
      }}
    >
      <h3 id={`${id}-h`}>Tell the audit team about it?</h3>
      <p>
        You can save what blocked step {stepNumber} as a report on this device. It is marked "estimated, user report" and the team checks it
        before it changes any figure. {simulated && 'This is the SIMULATED sample site, so the report is marked simulated too.'}
      </p>
      <p className="hint">Step {stepNumber}: {stepText}</p>
      <div className="field">
        <label htmlFor={`${id}-type`}>What is in the way?</label>
        <select
          id={`${id}-type`}
          value={type}
          onChange={(e) => setType(e.target.value as BarrierType | '')}
          aria-invalid={error?.field === 'type' || undefined}
          aria-describedby={error?.field === 'type' ? `${id}-type-err` : undefined}
        >
          <option value="">Choose…</option>
          {BARRIER_TYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        {error?.field === 'type' && (
          <p className="field-error" id={`${id}-type-err`}>
            Error: {error.message}
          </p>
        )}
      </div>
      <div className="field">
        <label htmlFor={`${id}-notes`}>Anything else? (optional unless you chose "Other")</label>
        <textarea
          id={`${id}-notes`}
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          aria-invalid={error?.field === 'notes' || undefined}
          aria-describedby={error?.field === 'notes' ? `${id}-notes-err` : `${id}-notes-hint`}
        />
        <p className="hint" id={`${id}-notes-hint`}>
          For example "parked van across the footpath". Do not write names or anything personal.
        </p>
        {error?.field === 'notes' && (
          <p className="field-error" id={`${id}-notes-err`}>
            Error: {error.message}
          </p>
        )}
      </div>
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>
          Save report
        </button>
        <button type="button" onClick={onDismiss}>
          Not now
        </button>
      </div>
    </form>
  );
}
