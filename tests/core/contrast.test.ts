import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkContrast, ratio } from '../../scripts/contrast';

const css = readFileSync(join(import.meta.dirname, '../../src/styles/tokens.css'), 'utf8');

describe('colour contrast of the design tokens', () => {
  it('computes WCAG ratios: black on white is 21:1, and #767676 on white just passes 4.5:1', () => {
    expect(ratio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(ratio('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('#777777', '#ffffff')).toBeLessThan(4.5);
  });

  it('every pair the pages use passes in light and dark', () => {
    const failed = checkContrast(css).filter((r) => !r.pass);
    expect(failed.map((r) => `${r.theme}: ${r.fg} on ${r.bg} ${r.ratio.toFixed(2)}`)).toEqual([]);
  });

  it('light is the default: dark applies only with data-theme="dark", never from the device setting alone', () => {
    expect(css).not.toContain('prefers-color-scheme');
    expect(css).toContain(":root[data-theme='dark'] {");
  });
});
