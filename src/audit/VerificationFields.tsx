import { FORM_BASES, type FieldError, type FormBasis, type VerificationChoice } from '../core/audit-entry';
import { FieldMessage, errorOf } from './ErrorSummary';

interface Props {
  value: { verification: VerificationChoice; estimateBasis: FormBasis | '' };
  onChange(patch: { verification?: VerificationChoice; estimateBasis?: FormBasis | '' }): void;
  errors: FieldError[];
  /** e.g. "I saw it on site today" or "I walked and checked it on site today". */
  verifiedLabel: string;
}

/** Verified or estimated, with no default: a desk audit must never be saved as verified by accident. */
export function VerificationFields({ value, onChange, errors, verifiedLabel }: Props) {
  const choiceErr = errorOf(errors, 'verification-verified');
  const basisErr = errorOf(errors, 'estimate-basis');
  return (
    <fieldset aria-describedby={choiceErr ? 'verification-verified-error' : undefined}>
      <legend>How do you know?</legend>
      <FieldMessage id="verification-verified-error" message={choiceErr} />
      <div className="choice">
        <input
          type="radio"
          id="verification-verified"
          name="verification"
          checked={value.verification === 'verified'}
          aria-invalid={choiceErr ? true : undefined}
          onChange={() => onChange({ verification: 'verified', estimateBasis: '' })}
        />
        <label htmlFor="verification-verified">{verifiedLabel} (verified)</label>
      </div>
      <div className="choice">
        <input
          type="radio"
          id="verification-estimated"
          name="verification"
          checked={value.verification === 'estimated'}
          onChange={() => onChange({ verification: 'estimated' })}
        />
        <label htmlFor="verification-estimated">Estimated, not checked on site today (a desk audit is always this)</label>
      </div>
      {value.verification === 'estimated' && (
        <div className="field">
          <label htmlFor="estimate-basis">Based on</label>
          <select
            id="estimate-basis"
            value={value.estimateBasis}
            aria-invalid={basisErr ? true : undefined}
            aria-describedby={['estimate-basis-hint', basisErr ? 'estimate-basis-error' : ''].filter(Boolean).join(' ')}
            onChange={(e) => onChange({ estimateBasis: e.target.value as FormBasis | '' })}
          >
            <option value="">Choose…</option>
            {FORM_BASES.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
          <p className="hint" id="estimate-basis-hint">
            In the notes, name the imagery and its date if you used any (for example "street-level imagery, March 2023").
          </p>
          <FieldMessage id="estimate-basis-error" message={basisErr} />
        </div>
      )}
    </fieldset>
  );
}
