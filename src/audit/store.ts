import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { emptyAuditFile } from '../core/audit-entry';
import { AuditFile } from '../core/schema';

// Everything recorded on this phone, kept in IndexedDB so it survives reloads and works offline.
// One audit file per site, so simulated and real sites never mix (docs/DECISIONS.md, M0).

interface Schema extends DBSchema {
  audits: { key: string; value: AuditFile };
  photos: { key: string; value: Blob };
  settings: { key: string; value: string };
}

let db: Promise<IDBPDatabase<Schema>> | undefined;
function open(): Promise<IDBPDatabase<Schema>> {
  db ??= openDB<Schema>('butterflynav', 1, {
    upgrade(d) {
      d.createObjectStore('audits');
      d.createObjectStore('photos');
      d.createObjectStore('settings');
    },
  });
  return db;
}

/**
 * The site's audit, or an empty one. A stored file that no longer validates (e.g. after a schema
 * change) is copied to a backup first, so saving a new record never overwrites it silently.
 */
export async function loadAudit(siteId: string): Promise<{ file: AuditFile; problem?: string }> {
  const d = await open();
  const stored = await d.get('audits', siteId);
  if (stored === undefined) return { file: emptyAuditFile(siteId) };
  const parsed = AuditFile.safeParse(stored);
  if (parsed.success) return { file: parsed.data };
  const backupKey = `unreadable-audit:${siteId}:${new Date().toISOString()}`;
  await d.put('settings', JSON.stringify(stored), backupKey);
  await d.delete('audits', siteId);
  return {
    file: emptyAuditFile(siteId),
    problem: `The records saved on this phone could not be read, so a new list was started. The old records were kept in a backup on this phone ("${backupKey}"); ask the team to recover them.`,
  };
}

export async function saveAudit(file: AuditFile): Promise<void> {
  await (await open()).put('audits', file, file.siteId);
}

export async function savePhoto(key: string, blob: Blob): Promise<void> {
  await (await open()).put('photos', blob, key);
}

export async function deletePhoto(key: string): Promise<void> {
  await (await open()).delete('photos', key);
}

export async function getSetting(key: string): Promise<string | undefined> {
  return (await open()).get('settings', key);
}

export async function setSetting(key: string, value: string): Promise<void> {
  await (await open()).put('settings', value, key);
}
