import { useRef, useState } from 'react';
import { useSite } from './site-context';
import { SITES } from './sites';

/** Choose a bundled site pack or open one from a file. Shared by the owner and route pages. */
export function SitePicker() {
  const { choice, chooseBundled, openFile } = useSite();
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <section aria-labelledby="site-h" className="card site-picker no-print">
      <h2 id="site-h">Site</h2>
      <div className="row">
        <div className="field">
          <label htmlFor="site-select">Site pack</label>
          <select id="site-select" value={choice.kind === 'bundled' ? choice.site.id : '__file'} onChange={(e) => e.target.value !== '__file' && chooseBundled(e.target.value)}>
            {SITES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            {choice.kind === 'file' && <option value="__file">File: {choice.fileName}</option>}
          </select>
        </div>
        <div className="field">
          <label htmlFor="site-file">Or open a site pack file</label>
          <input
            id="site-file"
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            aria-describedby={error ? 'site-file-error' : 'site-file-hint'}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void openFile(f).then(setError);
            }}
          />
          <p className="hint" id="site-file-hint">
            A pack.json made with npm run build-pack. It stays on this device.
          </p>
          {error && (
            <p className="field-error" id="site-file-error">
              Error: {error}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
