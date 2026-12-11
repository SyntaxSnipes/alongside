import { useState } from 'react';
import { AUDIT_DEFAULTS } from '../core/audit-config';
import { auditToCsv, parseAuditCsv, readAuditJson } from '../core/audit-csv';
import { mergeAudits } from '../core/audit-merge';
import type { AuditFile, BBox } from '../core/schema';
import { localToday } from '../app/sites';

function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Props {
  file: AuditFile;
  bbox: BBox;
  initials: string;
  /** Saves the merged file; only called when the import has no errors. */
  onMerged: (merged: AuditFile) => void;
}

/** Export this phone's records (CSV for spreadsheets, JSON lossless) and import a teammate's file. */
export function ImportExport({ file, bbox, initials, onMerged }: Props) {
  const [report, setReport] = useState<{ ok: boolean; lines: string[] } | undefined>();
  const count = file.observations.length + file.checks.length;
  const base = `butterflynav-audit-${file.siteId}-${initials || 'team'}-${localToday()}`;

  const importFile = async (f: File) => {
    const text = await f.text();
    let incoming: AuditFile | undefined;
    const lines: string[] = [];
    if (f.name.toLowerCase().endsWith('.json')) {
      const r = readAuditJson(text);
      if (r.error) lines.push(`Error: ${r.error}`);
      incoming = r.file;
    } else {
      const r = parseAuditCsv(text, { siteId: file.siteId, source: f.name, bbox, today: localToday(), importedAt: new Date().toISOString() });
      for (const i of r.issues) {
        lines.push(`${i.severity === 'error' ? 'Error' : 'Warning'}${i.row ? ` (row ${i.row}${i.recordId ? `, ${i.recordId}` : ''})` : ''}: ${i.message}`);
      }
      incoming = r.file;
    }
    if (!incoming) {
      setReport({ ok: false, lines: [`Nothing imported from ${f.name}.`, ...lines] });
      return;
    }
    const m = mergeAudits([file, incoming], AUDIT_DEFAULTS.duplicateRadiusM.value);
    for (const i of m.issues) lines.push(`${i.severity === 'error' ? 'Error' : 'Warning'}: ${i.message}`);
    for (const d of m.duplicates) lines.push(`Possible duplicate: ${d.a} and ${d.b} (same type, ${d.distanceM} m apart). Delete one if they are the same barrier.`);
    // Never save a merge that left records out: the phone's own records must not disappear.
    if (!m.merged || m.issues.some((i) => i.severity === 'error')) {
      setReport({ ok: false, lines: [`${f.name} was not imported. Fix the problems below and try again.`, ...lines] });
      return;
    }
    const added = m.merged.observations.length + m.merged.checks.length - count;
    onMerged(m.merged);
    setReport({
      ok: true,
      lines: [`Imported ${f.name}: ${added} new record${added === 1 ? '' : 's'}${m.reimported.length ? `, ${m.reimported.length} already here` : ''}.`, ...lines],
    });
  };

  return (
    <section aria-labelledby="share-title" className="card">
      <h2 id="share-title">Share and combine records</h2>
      <p>Send your file to whoever is building the site pack. Photos stay on this phone; their file names are exported.</p>
      <div className="actions">
        <button type="button" disabled={count === 0} onClick={() => download(`${base}.csv`, 'text/csv', auditToCsv(file))}>
          Export CSV (spreadsheet)
        </button>
        <button
          type="button"
          disabled={count === 0}
          onClick={() => download(`${base}.json`, 'application/json', `${JSON.stringify(file, null, 2)}\n`)}
        >
          Export JSON (complete)
        </button>
      </div>
      <div className="field">
        <label htmlFor="import-file">
          Import a teammate's file <span className="hint">CSV from the template or this app, or JSON from this app</span>
        </label>
        <input
          id="import-file"
          type="file"
          accept=".csv,.json,text/csv,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importFile(f);
            e.target.value = '';
          }}
        />
      </div>
      <div role="status" aria-live="polite">
        {report && (
          <div className={report.ok ? 'notice' : 'notice problem'}>
            <ul>
              {report.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
