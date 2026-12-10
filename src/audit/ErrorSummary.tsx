import { useEffect, useRef } from 'react';
import type { FieldError } from '../core/audit-entry';

export const errorOf = (errors: readonly FieldError[], field: string) => errors.find((e) => e.field === field)?.message;

/** The error text under a field. Starts with "Error:" so it is not carried by colour alone. */
export function FieldMessage({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} className="field-error">
      <strong>Error:</strong> {message}
    </p>
  );
}

/**
 * Shown after a failed save: takes focus, lists every problem, and each item moves focus to
 * its field. Links use preventDefault, because a plain "#id" href would change the hash route.
 */
export function ErrorSummary({ errors, attempt }: { errors: readonly FieldError[]; attempt: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (errors.length > 0) ref.current?.focus();
  }, [errors, attempt]);
  if (errors.length === 0) return null;
  return (
    <div className="error-summary" role="alert" tabIndex={-1} ref={ref} aria-labelledby="error-summary-title">
      <h3 id="error-summary-title">Not saved: {errors.length === 1 ? 'there is a problem' : `there are ${errors.length} problems`}</h3>
      <ul>
        {errors.map((e) => (
          <li key={`${e.field}:${e.message}`}>
            <a
              href={`#${e.field}`}
              onClick={(ev) => {
                ev.preventDefault();
                document.getElementById(e.field)?.focus();
              }}
            >
              {e.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
