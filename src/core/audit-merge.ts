import { haversineM } from './geo';
import { PACK_SCHEMA_VERSION } from './version';
import type { AuditFile, BarrierObservation, BarrierType, CheckObservation } from './schema';

// Combines several teammates' audit files for one site. Possible duplicates are listed for
// a person to decide; nothing is deleted automatically.

export interface MergeIssue {
  severity: 'error' | 'warning';
  recordId?: string;
  message: string;
}

export interface DuplicateCandidate {
  a: string;
  b: string;
  type: BarrierType;
  distanceM: number;
}

export interface MergeResult {
  /** Undefined if the files cannot be merged at all (different sites, or simulated mixed with real). */
  merged?: AuditFile;
  issues: MergeIssue[];
  duplicates: DuplicateCandidate[];
  /** Records present, identical, in more than one file (kept once). */
  reimported: string[];
}

/** JSON with object keys sorted, so two records with the same content compare equal. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * A record without how its coordinates were captured: an app record exported to CSV comes back
 * with method "csv" but is the same record, so re-importing it must not count as a conflict.
 */
function comparable(rec: BarrierObservation | CheckObservation): unknown {
  if (!('location' in rec)) return rec;
  const { method: _method, ...location } = rec.location;
  return { ...rec, location };
}

export function mergeAudits(files: readonly AuditFile[], duplicateRadiusM: number): MergeResult {
  const issues: MergeIssue[] = [];
  const result: MergeResult = { issues, duplicates: [], reimported: [] };
  if (files.length === 0) {
    issues.push({ severity: 'error', message: 'no audit files to merge' });
    return result;
  }

  const sites = [...new Set(files.map((f) => f.siteId))];
  if (sites.length > 1) {
    issues.push({ severity: 'error', message: `files belong to different sites (${sites.join(', ')}); merge each site separately` });
    return result;
  }
  const provenances = new Set(files.flatMap((f) => [...f.observations, ...f.checks].map((r) => r.provenance)));
  if (provenances.size > 1) {
    issues.push({ severity: 'error', message: 'simulated records cannot be merged with real audit records' });
    return result;
  }

  type Entry = { kind: 'obs'; rec: BarrierObservation; file: string } | { kind: 'check'; rec: CheckObservation; file: string };
  const byId = new Map<string, Entry>();
  const conflicts = new Map<string, Set<string>>();
  const reimported = new Set<string>();
  const nameOf = (f: AuditFile) => f.sources.map((s) => s.file).join(' + ') || '(unnamed)';

  for (const f of files) {
    const entries: Entry[] = [
      ...f.observations.map((rec) => ({ kind: 'obs' as const, rec, file: nameOf(f) })),
      ...f.checks.map((rec) => ({ kind: 'check' as const, rec, file: nameOf(f) })),
    ];
    for (const e of entries) {
      const prev = byId.get(e.rec.id);
      if (!prev) {
        byId.set(e.rec.id, e);
      } else if (prev.kind === e.kind && stable(comparable(prev.rec)) === stable(comparable(e.rec))) {
        reimported.add(e.rec.id);
      } else {
        const names = conflicts.get(e.rec.id) ?? new Set([prev.file]);
        names.add(e.file);
        conflicts.set(e.rec.id, names);
      }
    }
  }
  for (const [id, names] of conflicts) {
    byId.delete(id);
    issues.push({
      severity: 'error',
      recordId: id,
      message: `record_id "${id}" has different content in ${[...names].join(' and ')}; left out until fixed`,
    });
  }

  const kept = [...byId.values()];
  const observations = kept.filter((e) => e.kind === 'obs').map((e) => e.rec as BarrierObservation);
  const checks = kept.filter((e) => e.kind === 'check').map((e) => e.rec as CheckObservation);

  // Possible duplicates: same barrier type, recorded within the radius, different ids.
  const placed = observations.filter((o) => o.location.from !== undefined);
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i]!;
      const b = placed[j]!;
      if (a.type !== b.type) continue;
      const d = haversineM(a.location.from!, b.location.from!);
      if (d <= duplicateRadiusM) result.duplicates.push({ a: a.id, b: b.id, type: a.type, distanceM: Math.round(d * 10) / 10 });
    }
  }
  result.duplicates.sort((p, q) => p.distanceM - q.distanceM);
  result.reimported = [...reimported].sort();

  result.merged = {
    kind: 'butterflynav-audit',
    schemaVersion: PACK_SCHEMA_VERSION,
    siteId: sites[0]!,
    sources: files.flatMap((f) => f.sources),
    observations,
    checks,
  };
  return result;
}
