import { useState } from 'react';
import { barrierTypeInfo } from '../core/barrier-types';
import type { AuditFile } from '../core/schema';
import { ASPECT_LABELS } from './CheckEntry';

const where = (p: { lat: number; lon: number; accuracyM?: number } | undefined, note: string | undefined) =>
  [p ? `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}${p.accuracyM !== undefined ? ` (±${p.accuracyM} m)` : ''}` : 'not placed yet', note]
    .filter(Boolean)
    .join(' · ');

interface Row {
  id: string;
  title: string;
  details: string[];
}

/** Everything recorded on this phone for the site, newest first, with a two-step delete. */
export function RecordList({ file, onDelete }: { file: AuditFile; onDelete: (id: string) => void }) {
  const [confirming, setConfirming] = useState<string | undefined>();
  const rows: Row[] = [
    ...file.observations.map((o) => ({
      id: o.id,
      title: barrierTypeInfo(o.type).label,
      details: [
        where(o.location.from, o.location.note),
        `${o.recorded.date}, ${o.verification.status === 'estimated' ? `estimated (${o.verification.basis.replace('_', ' ')})` : o.verification.status}`,
        o.notes,
        o.photoRef ? 'Photo on this phone' : '',
      ].filter(Boolean),
    })),
    ...file.checks.map((c) => ({
      id: c.id,
      title: 'Checked, no barrier',
      details: [where(c.from, c.locationNote), `${c.recorded.date}, ${c.check.status === 'estimated' ? `estimated (${c.check.basis.replace('_', ' ')})` : 'verified'}: ${c.aspects.map((a) => ASPECT_LABELS[a]).join(', ')}`, c.notes ?? ''].filter(Boolean),
    })),
  ].sort((a, b) => b.id.localeCompare(a.id, 'en', { numeric: true }));

  if (rows.length === 0) return <p>No records on this phone yet.</p>;
  return (
    <ul className="record-list">
      {rows.map((r) => (
        <li key={r.id}>
          <p className="record-title">
            <strong>{r.id}</strong> · {r.title}
          </p>
          {r.details.map((d) => (
            <p key={d} className="record-detail">
              {d}
            </p>
          ))}
          {confirming === r.id ? (
            <div className="actions" role="group" aria-label={`Delete ${r.id}?`}>
              <button type="button" className="danger" onClick={() => onDelete(r.id)}>
                Yes, delete {r.id}
              </button>
              <button type="button" onClick={() => setConfirming(undefined)} autoFocus>
                Keep it
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirming(r.id)} aria-label={`Delete ${r.id}`}>
              Delete
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
