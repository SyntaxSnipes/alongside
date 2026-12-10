import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUDIT_CSV_COLUMNS } from '../../src/core/audit-csv';
import { BARRIER_TYPES, barrierTypeInfo } from '../../src/core/barrier-types';
import { Aspect, BarrierType } from '../../src/core/schema';

// Keeps the CSV template, the field guide and the barrier type list from drifting apart.
const root = join(import.meta.dirname, '../..');
const template = readFileSync(join(root, 'templates/audit.csv'), 'utf8');
const guide = readFileSync(join(root, 'docs/AUDIT_GUIDE.md'), 'utf8');

describe('barrier type list', () => {
  it('has exactly one entry per BarrierType, in schema order', () => {
    expect(BARRIER_TYPES.map((t) => t.id)).toEqual(BarrierType.options);
  });

  it('only records measurements that exist as CSV columns', () => {
    const cols = new Set<string>(AUDIT_CSV_COLUMNS);
    for (const t of BARRIER_TYPES) for (const f of t.record) expect(cols.has(f), `${t.id}: ${f}`).toBe(true);
  });

  it('uses valid aspects, and every type except "other" has at least one', () => {
    for (const t of BARRIER_TYPES) {
      for (const a of t.aspects) expect(Aspect.options).toContain(a);
      if (t.id !== 'other') expect(t.aspects.length, t.id).toBeGreaterThan(0);
    }
  });

  it('requires notes for "other" (matching the Barrier schema rule)', () => {
    expect(barrierTypeInfo('other').notesRequired).toBe(true);
    expect(BARRIER_TYPES.filter((t) => t.notesRequired).map((t) => t.id)).toEqual(['other']);
  });
});

describe('templates/audit.csv', () => {
  it('is the header row only, matching AUDIT_CSV_COLUMNS', () => {
    expect(template).toBe(`${AUDIT_CSV_COLUMNS.join(',')}\n`);
  });
});

describe('docs/AUDIT_GUIDE.md', () => {
  it('describes every barrier type and every aspect', () => {
    for (const id of BarrierType.options) expect(guide, id).toContain(`\`${id}\``);
    for (const a of Aspect.options) expect(guide, a).toContain(`\`${a}\``);
  });

  it('has example rows whose values sit in the right columns', () => {
    const block = guide.split('```')[1]!.trim().split('\n');
    expect(block[0]).toBe(AUDIT_CSV_COLUMNS.join(','));
    // Minimal CSV split that honours double-quoted fields (enough for these examples).
    const split = (line: string) => {
      const out: string[] = [];
      let cur = '';
      let quoted = false;
      for (const ch of line) {
        if (ch === '"') quoted = !quoted;
        else if (ch === ',' && !quoted) {
          out.push(cur);
          cur = '';
        } else cur += ch;
      }
      out.push(cur);
      return out;
    };
    for (const line of block.slice(1)) {
      const cells = split(line);
      expect(cells, line).toHaveLength(AUDIT_CSV_COLUMNS.length);
      const row = Object.fromEntries(AUDIT_CSV_COLUMNS.map((c, i) => [c, cells[i]!]));
      expect(row['record_id']).toMatch(/^EX-\d{3}$/);
      expect(['barrier', 'checked']).toContain(row['record_type']);
      expect(row['date']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(['verified', 'estimated']).toContain(row['verification']);
      for (const c of ['lat', 'lon', 'to_lat', 'to_lon', 'gps_accuracy_m', 'gradient_pct', 'clear_width_cm', 'height_cm', 'step_count', 'length_m'] as const) {
        if (row[c] !== '') expect(Number.isFinite(Number(row[c])), `${row['record_id']} ${c}=${row[c]}`).toBe(true);
      }
      if (row['record_type'] === 'barrier') expect(BarrierType.options).toContain(row['barrier_type']);
      else expect(row['barrier_type']).toBe('');
      if (row['record_type'] === 'checked') expect(row['aspects']).not.toBe('');
      expect(row['edge_id']).toBe('');
    }
  });
});
