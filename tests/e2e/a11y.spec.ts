import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { useScheme } from './theme';

// Automated checks catch only part of WCAG; the manual screen reader checklist
// (docs/A11Y_CHECKLIST.md, M6) covers the rest.
for (const hash of ['', '#/owner', '#/nav', '#/audit', '#/offline', '#/nowhere']) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious or critical axe violations on "${hash || '/'}" (${scheme})`, async ({ page }) => {
      await useScheme(page, scheme);
      await page.goto(`./${hash}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
    });
  }
}

// Phones: the bottom tab bar and the opened menu, in both themes.
for (const scheme of ['light', 'dark'] as const) {
  test(`no serious or critical axe violations at phone width with the menu open (${scheme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await useScheme(page, scheme);
    await page.goto('./#/offline');
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Tab bar' })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
  });
}
