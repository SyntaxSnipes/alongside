import { Device } from '../app/icons';

/** Save and Cancel for an audit form. On phones it stays at the bottom of the screen while the form scrolls. */
export function SaveBar({ label, onCancel }: { label: string; onCancel: () => void }) {
  return (
    <div className="sticky-actions">
      <div className="actions">
        <button type="submit" className="primary">
          {label}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <p className="offline-line">
        <Device size={16} />
        Saves on this phone. No connection needed.
      </p>
    </div>
  );
}
