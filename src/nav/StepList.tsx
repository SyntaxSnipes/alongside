import type { Confidence } from '../core/confidence';
import type { NavResult } from '../core/directions';

/** A short line in the same pattern as the route on the map (solid / dashed / dotted). */
export function ConfidenceSwatch({ c }: { c: Confidence }) {
  return (
    <svg width="36" height="12" aria-hidden="true" className="swatch">
      <line className={`nav-route nav-route-${c}`} x1="3" y1="6" x2="33" y2="6" />
    </svg>
  );
}

interface Props {
  nav: NavResult;
  selected: number | null;
  onSelect(i: number | null): void;
  /** "Blocked here" on step i: avoid its paths from now on and re-route from where it starts. */
  onBlocked(i: number): void;
}

export function StepList({ nav, selected, onSelect, onBlocked }: Props) {
  return (
    // role="list": Safari drops list semantics from a list styled with list-style: none.
    <ol className="step-list" role="list">
      {nav.steps.map((s, i) => (
        <li key={i} className={selected === i ? 'step selected' : 'step'}>
          <p className="step-text">{s.text}</p>
          {s.kind !== 'arrive' && (
            <p className="step-conf">
              <ConfidenceSwatch c={s.confidence} />
              {/* The text starts with the label word (Verified / Estimated / Unknown), so colour is never needed. */}
              <span>{s.confidenceText}</span>
            </p>
          )}
          {s.kind !== 'arrive' && (
            <div className="step-actions">
              <button type="button" className="link-button" aria-pressed={selected === i} onClick={() => onSelect(selected === i ? null : i)}>
                Highlight step {i + 1} on the map
              </button>
              {/* The accessible name starts with the visible words, and says which step (WCAG 2.5.3). */}
              <button type="button" className="blocked-here" onClick={() => onBlocked(i)} aria-label={`Blocked here: step ${i + 1}`} aria-describedby="blocked-here-hint">
                Blocked here
              </button>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
