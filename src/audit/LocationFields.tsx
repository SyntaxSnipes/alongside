import { useState } from 'react';
import { parseNumber, type FieldError, type PointInput } from '../core/audit-entry';
import type { GraphState } from '../app/sites';
import { FieldMessage, errorOf } from './ErrorSummary';

interface Props {
  /** Field id prefix: "from" or "to". */
  prefix: string;
  legend: string;
  hint?: string;
  value: PointInput;
  onChange: (p: PointInput) => void;
  errors: readonly FieldError[];
  graph: GraphState;
  maxSnapM: number;
}

/** Latitude/longitude from the phone's location or typed in, with feedback on the nearest mapped path. */
export function LocationFields({ prefix, legend, hint, value, onChange, errors, graph, maxSnapM }: Props) {
  const [gps, setGps] = useState('');
  const set = (patch: Partial<PointInput>) => onChange({ ...value, ...patch });

  const useMyLocation = () => {
    if (!('geolocation' in navigator)) {
      setGps('This browser cannot read the location. Type the coordinates instead.');
      return;
    }
    setGps('Getting your location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const acc = Math.round(pos.coords.accuracy);
        onChange({ lat: pos.coords.latitude.toFixed(6), lon: pos.coords.longitude.toFixed(6), accuracyM: String(acc), method: 'gnss' });
        setGps(`Location added, accurate to about ${acc} m.`);
      },
      (err) =>
        setGps(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was refused. Allow it in the browser settings, or type the coordinates.'
            : 'Could not get a location. Try again in the open, or type the coordinates.',
        ),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };

  // Feedback: how far the point is from the nearest mapped path.
  let snapText = '';
  let snapWarn = false;
  const lat = parseNumber(value.lat);
  const lon = parseNumber(value.lon);
  if (typeof lat === 'number' && typeof lon === 'number') {
    if (graph.status === 'ready') {
      const s = graph.data.snap.nearest({ lat, lon }, 1000);
      if (!s || s.distanceM > maxSnapM) {
        snapText = `Check: more than ${maxSnapM} m from any mapped path. Check the coordinates, or describe the place in the location note.`;
        snapWarn = true;
      } else snapText = `Nearest mapped path: ${Math.round(s.distanceM)} m away.`;
    } else if (graph.status === 'loading') snapText = 'Loading path data to check the location…';
  }

  const id = (f: string) => `${prefix}-${f}`;
  const field = (f: 'lat' | 'lon' | 'acc', label: string, key: 'lat' | 'lon' | 'accuracyM', extra?: string) => {
    const err = errorOf(errors, id(f));
    return (
      <div className="field">
        <label htmlFor={id(f)}>
          {label}
          {extra && <span className="hint"> {extra}</span>}
        </label>
        <input
          id={id(f)}
          inputMode="decimal"
          autoComplete="off"
          value={value[key]}
          aria-invalid={err ? true : undefined}
          aria-describedby={err ? `${id(f)}-error` : undefined}
          onChange={(e) => set({ [key]: e.target.value, method: 'manual' })}
        />
        <FieldMessage id={`${id(f)}-error`} message={err} />
      </div>
    );
  };

  return (
    <fieldset>
      <legend>{legend}</legend>
      {hint && <p className="hint">{hint}</p>}
      <button type="button" onClick={useMyLocation}>
        Use my location
      </button>
      <p className="status" role="status">
        {gps}
      </p>
      <div className="row">
        {field('lat', 'Latitude', 'lat', 'e.g. 25.3112')}
        {field('lon', 'Longitude', 'lon', 'e.g. 55.4920')}
        {field('acc', 'GPS accuracy (m)', 'accuracyM', 'optional')}
      </div>
      <p className={snapWarn ? 'status warn' : 'status'} aria-live="polite">
        {snapText}
      </p>
    </fieldset>
  );
}
