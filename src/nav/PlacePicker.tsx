import { useId, useState } from 'react';
import type { Place } from '../core/schema';

interface Props {
  label: string;
  places: readonly Place[];
  value: string;
  onChange(id: string): void;
  /** Extra choices listed first, e.g. "Your location". */
  extra?: { value: string; label: string }[];
}

const CATEGORY: Record<string, string> = {
  dorm: 'dorm',
  classroom: 'teaching',
  library: 'library',
  clinic: 'clinic',
  gate: 'gate',
  bus_stop: 'bus stop',
  parking: 'parking',
  services: 'services',
  sports: 'sport',
  prayer: 'prayer',
  other: 'other',
};

/**
 * A native select with a search box that narrows its list. Native controls keep keyboard and
 * screen reader behaviour predictable on every phone, unlike a custom combobox.
 */
export function PlacePicker({ label, places, value, onChange, extra = [] }: Props) {
  const id = useId();
  const [q, setQ] = useState('');
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = places.filter((p) => {
    const hay = `${p.name} ${CATEGORY[p.category] ?? p.category}`.toLowerCase();
    return words.every((w) => hay.includes(w)) || p.id === value;
  });
  return (
    <div className="place-picker">
      <div className="field">
        <label htmlFor={`${id}-q`}>Search: {label.toLowerCase()}</label>
        <input id={`${id}-q`} type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-describedby={`${id}-count`} autoComplete="off" />
        <p className="hint" id={`${id}-count`} aria-live="polite">
          {words.length ? `${shown.length} of ${places.length} places match.` : `${places.length} places.`}
        </p>
      </div>
      <div className="field">
        <label htmlFor={`${id}-s`}>{label}</label>
        <select id={`${id}-s`} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose…</option>
          {extra.map((x) => (
            <option key={x.value} value={x.value}>
              {x.label}
            </option>
          ))}
          {shown.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({CATEGORY[p.category] ?? p.category})
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
