import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Automated checks catch only part of WCAG; the manual screen reader checklist
// (docs/A11Y_CHECKLIST.md, M6) covers the rest.
for (const hash of ['', '#/owner', '#/nav', '#/audit', '#/nowhere']) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious or critical axe violations on "${hash || '/'}" (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`./${hash}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
    });
  }
}
