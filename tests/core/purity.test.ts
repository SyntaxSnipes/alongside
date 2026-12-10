import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// src/core must run unchanged in the browser, in a Web Worker and in the Node CLI scripts.
// tsconfig.core.json already rejects DOM globals; this test rejects imports of anything
// outside core except an explicit allow-list of pure libraries.
const CORE_DIR = join(import.meta.dirname, '../../src/core');
const ALLOWED_PACKAGES = new Set(['zod']);

function listTsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return listTsFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

function importSpecifiers(source: string): string[] {
  const re = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;
  return [...source.matchAll(re)].map((m) => m[1] ?? m[2] ?? m[3] ?? '');
}

describe('src/core purity', () => {
  const files = listTsFiles(CORE_DIR);

  it('has source files to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('contains no .tsx (no React components)', () => {
    expect(files.filter((f) => f.endsWith('.tsx')).map((f) => relative(CORE_DIR, f))).toEqual([]);
  });

  it('imports only relative paths and allow-listed pure packages', () => {
    const bad = files.flatMap((file) =>
      importSpecifiers(readFileSync(file, 'utf8'))
        .filter((spec) => !spec.startsWith('./') && !spec.startsWith('../') && !ALLOWED_PACKAGES.has(spec))
        .map((spec) => `${relative(CORE_DIR, file)} imports "${spec}"`),
    );
    expect(bad).toEqual([]);
  });

  it('never imports from outside src/core via ../', () => {
    const escaping = files.flatMap((file) =>
      importSpecifiers(readFileSync(file, 'utf8'))
        .filter((spec) => spec.startsWith('../'))
        .filter((spec) => relative(CORE_DIR, join(file, '..', spec)).startsWith('..'))
        .map((spec) => `${relative(CORE_DIR, file)} imports "${spec}"`),
    );
    expect(escaping).toEqual([]);
  });
});
