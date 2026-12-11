import { useEffect, useRef, useState } from 'react';
import { AUDIT_DEFAULTS } from '../core/audit-config';
import { addCheck, addObservation, nextRecordId, removeRecord } from '../core/audit-entry';
import type { AuditFile } from '../core/schema';
import { Alert, Check, Pin, Shield } from '../app/icons';
import { SITES, localToday, usePack, type SiteInfo } from '../app/sites';
import { BarrierEntry } from './BarrierEntry';
import { CheckEntry } from './CheckEntry';
import { ImportExport } from './ImportExport';
import { RecordList } from './RecordList';
import { deletePhoto, getSetting, loadAudit, saveAudit, savePhoto, setSetting } from './store';

const INITIALS = /^[A-Z]{2,4}$/;

export function AuditPage() {
  const site = SITES.find((s) => s.audit)! as SiteInfo & { audit: NonNullable<SiteInfo['audit']> };
  const graph = usePack(site);
  const [file, setFile] = useState<AuditFile | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [initials, setInitials] = useState('');
  const [initialsError, setInitialsError] = useState(false);
  const [mode, setMode] = useState<'none' | 'barrier' | 'check'>('none');
  const [status, setStatus] = useState('');
  const statusRef = useRef<HTMLDivElement>(null);
  const date = localToday();

  useEffect(() => {
    void loadAudit(site.id).then((r) => {
      setFile(r.file);
      setProblem(r.problem);
    });
    void getSetting('auditor').then((v) => v && setInitials(v));
  }, [site.id]);

  const persist = async (next: AuditFile, message: string) => {
    setFile(next);
    try {
      await saveAudit(next);
      setStatus(message);
    } catch {
      setStatus('Could not save on this phone. Export your records now so they are not lost.');
    }
    statusRef.current?.focus();
  };

  const start = (m: 'barrier' | 'check') => {
    if (!INITIALS.test(initials)) {
      setInitialsError(true);
      document.getElementById('initials')?.focus();
      return;
    }
    setInitialsError(false);
    void setSetting('auditor', initials);
    setStatus('');
    setMode(m);
  };

  if (!file) return <p role="status">Loading the records saved on this phone…</p>;
  const ctx = { date, auditor: initials, bbox: site.audit.bbox, provenance: site.simulated ? ('simulated' as const) : ('audit' as const) };
  const id = nextRecordId(file, initials);
  const saved = (rid: string, warnings: string[]) => `Saved ${rid} on this phone.${warnings.length ? ` Check: ${warnings.join(' ')}` : ''}`;

  return (
    <>
      <div className="loc-card">
        <span className="icon-tile">
          <Pin size={20} />
        </span>
        <div>
          <p className="loc-label">Site being audited</p>
          <p className="loc-name">{site.name}</p>
          <p className="loc-status">
            {graph.status === 'ready' && `Path data ready (${graph.data.pack.edges.length.toLocaleString('en')} paths).`}
            {graph.status === 'loading' && 'Loading path data…'}
            {graph.status === 'error' && `Path data could not be loaded: ${graph.message}. You can still record; locations are checked later.`}
          </p>
        </div>
      </div>
      {problem && (
        <div className="notice problem" role="alert">
          {problem}
        </div>
      )}

      <section aria-labelledby="setup-title" className="card">
        <h2 id="setup-title">Before you start</h2>
        <div className="row">
          <div className="field">
            <label htmlFor="initials">
              Your initials <span className="hint">2 to 4 capital letters; they start each record id</span>
            </label>
            <input
              id="initials"
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={4}
              value={initials}
              aria-invalid={initialsError ? true : undefined}
              aria-describedby={initialsError ? 'initials-error' : undefined}
              onChange={(e) => setInitials(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
            />
            {initialsError && (
              <p id="initials-error" className="field-error">
                <strong>Error:</strong> Enter your initials first: 2 to 4 capital letters.
              </p>
            )}
          </div>
          <div className="field">
            <p className="label-like">Date</p>
            <p>{date} (this phone's date)</p>
          </div>
        </div>
      </section>

      <div className="status-box" role="status" tabIndex={-1} ref={statusRef}>
        {status}
      </div>

      {mode === 'none' && (
        <>
          <section aria-labelledby="find-title" className="find-section">
            <h2 id="find-title">What did you find?</h2>
            <div className="choice-tiles">
              <button type="button" className="choice-tile clear" onClick={() => start('check')}>
                <span className="icon-tile success">
                  <Check size={22} />
                </span>
                <span className="tile-title">Record a checked stretch</span>
                <span className="tile-desc">Checked and found clear: no barrier.</span>
              </button>
              <button type="button" className="choice-tile barrier" onClick={() => start('barrier')}>
                <span className="icon-tile danger">
                  <Alert size={22} />
                </span>
                <span className="tile-title">Record a barrier</span>
                <span className="tile-desc">A kerb, steps, a steep slope, a narrow gap.</span>
              </button>
            </div>
          </section>
          <p className="info-note privacy-note">
            <Shield size={18} />
            <span>
              Records and photos stay on this phone until you export them, and photos are never included in exports. Do not write
              people's names in notes.
            </span>
          </p>
          <p className="export-title">What an export contains</p>
          <p className="export-desc">
            Your initials, the date, each record's location and location note, what you recorded and measured, the photo's file
            name (not the photo) and your notes.
          </p>
        </>
      )}
      {mode === 'barrier' && (
        <BarrierEntry
          ctx={ctx}
          id={id}
          siteId={site.id}
          graph={graph}
          maxSnapM={AUDIT_DEFAULTS.maxSnapM.value}
          onCancel={() => setMode('none')}
          onSave={(o, warnings, photo) => {
            setMode('none');
            void (async () => {
              if (photo && o.photoRef) await savePhoto(o.photoRef, photo);
              await persist(addObservation(file, o), saved(o.id, warnings));
            })();
          }}
        />
      )}
      {mode === 'check' && (
        <CheckEntry
          ctx={ctx}
          id={id}
          graph={graph}
          maxSnapM={AUDIT_DEFAULTS.maxSnapM.value}
          onCancel={() => setMode('none')}
          onSave={(c, warnings) => {
            setMode('none');
            void persist(addCheck(file, c), saved(c.id, warnings));
          }}
        />
      )}

      <section aria-labelledby="records-title" className="card">
        <h2 id="records-title">Records on this phone ({file.observations.length + file.checks.length})</h2>
        <RecordList
          file={file}
          onDelete={(rid) => {
            const photoRef = file.observations.find((o) => o.id === rid)?.photoRef;
            if (photoRef) void deletePhoto(photoRef);
            void persist(removeRecord(file, rid), `Deleted ${rid}.`);
          }}
        />
      </section>

      <ImportExport file={file} bbox={site.audit.bbox} initials={initials} onMerged={(merged) => void persist(merged, 'Import saved on this phone.')} />
    </>
  );
}
