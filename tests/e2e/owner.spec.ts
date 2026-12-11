import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLAN_CSV_COLUMNS } from '../../src/core/dashboard';
import { useScheme } from './theme';

// The owner dashboard on the bundled simulated sample (its figures are pinned in
// tests/core/sample-site.test.ts and tests/core/dashboard.test.ts).

// AUS is the default site; these tests choose the sample, unless a test switches it.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('butterflynav:site')) localStorage.setItem('butterflynav:site', 'sample');
  });
});

async function open(page: Page) {
  await page.goto('./#/owner');
  await expect(page.getByRole('heading', { name: 'Headline figures' })).toBeVisible();
}
const status = (page: Page) => page.locator('p.status[role="status"]');

test('opens on the sample site with the SIMULATED banner and its headline figures', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('note', { name: 'Simulated data warning' })).toContainText('SIMULATED DATA');
  const figures = page.locator('.figures');
  await expect(figures.getByText('Trips blocked today: wheelchair users').locator('..')).toContainText('5 of 12');
  await expect(figures).toContainText('if unknown paths are blocked: 9');
  await expect(status(page)).toHaveText('Plan: 3 fixes, 14,000 AED, unlocking 6 trips across both groups.');
});

test('the budget and group weights re-rank the plan', async ({ page }) => {
  await open(page);
  await page.getByLabel('Budget in AED (type an exact amount)').fill('2000');
  await expect(status(page)).toHaveText('Plan: 1 fix, 2,000 AED, unlocking 2 trips across both groups.');
  await expect(page.getByRole('heading', { name: /^Step 1: barrier #7/ })).toContainText('Helps both groups');

  // The slider is keyboard operable in steps of 1,000 AED.
  await page.getByLabel('Budget in AED (type an exact amount)').fill('14000');
  await page.locator('#budget-range').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('label[for="budget-range"]')).toHaveText('Budget: 13,000 AED');

  await page.getByLabel('Budget in AED (type an exact amount)').fill('14000');
  await page.getByLabel('Weight for wheelchair users').fill('0');
  await expect(status(page)).toHaveText('Plan: 1 fix, 2,000 AED, unlocking 1 trip across both groups.');
});

test('a selected trip is described before and after the plan, in text', async ({ page }) => {
  await open(page);
  await page.getByLabel('Trip to show').selectOption({ label: 'Dorm A to Library' });
  const summary = page.locator('.trip-summary');
  await expect(summary).toContainText('Today: blocked: detour too long');
  await expect(summary).toContainText('With the plan: passable');
  await page.getByRole('radio', { name: 'Blind or low-vision people' }).check();
  await expect(summary).toContainText('blind or low-vision people');

  // "Show" in the trip table selects the trip on the map.
  await page.getByRole('button', { name: 'Show Dorm B to Clinic on the map' }).click();
  await expect(page.getByLabel('Trip to show')).toHaveValue('dorm-b-to-clinic');
});

test('exports the plan as CSV and every figure as JSON, both marked simulated', async ({ page }) => {
  await open(page);
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download the plan (CSV)' }).click()]);
  expect(csv.suggestedFilename()).toMatch(/^SIMULATED-alongside-sample-\d{4}-\d\d-\d\d-plan\.csv$/);
  const text = readFileSync((await csv.path())!, 'utf8');
  expect(text.split('\n')[0]).toBe(PLAN_CSV_COLUMNS.join(','));
  expect(text).toContain('audit:SIM-007');

  const [json] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download all figures (JSON)' }).click()]);
  const figures = JSON.parse(readFileSync((await json.path())!, 'utf8')) as { simulated: boolean; headline: { planCostAED: number } };
  expect(figures.simulated).toBe(true);
  expect(figures.headline.planCostAED).toBe(14000);
});

test('switching to the pilot removes the banner; a pack file can be opened and a bad one is refused', async ({ page }) => {
  await open(page);
  await page.getByLabel('Site pack', { exact: true }).selectOption('aus');
  await expect(page.getByRole('heading', { name: 'Places' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('note', { name: 'Simulated data warning' })).toHaveCount(0);
  await expect(page.getByText(/Path data © OpenStreetMap contributors/)).toBeVisible();

  await page.getByLabel('Or open a site pack file').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"kind":"nope"}') });
  await expect(page.getByText(/^Error: this is not a valid site pack/)).toBeVisible();

  const sample = readFileSync(join(import.meta.dirname, '../../data/sites/sample/pack.json'));
  await page.getByLabel('Or open a site pack file').setInputFiles({ name: 'my-pack.json', mimeType: 'application/json', buffer: sample });
  await expect(page.getByLabel('Site pack', { exact: true })).toHaveValue('__file');
  await expect(page.getByRole('note', { name: 'Simulated data warning' })).toBeVisible();
});

test('four stat cards, then a barrier table whose priority pills follow the budget', async ({ page }) => {
  await open(page);
  await expect(page.locator('.figures > .stat')).toHaveCount(4);
  const table = page.getByRole('region', { name: 'Barriers and their priority' }).getByRole('table');
  await expect(table.getByRole('columnheader')).toHaveText(['Barrier', 'Location', 'Fix cost', 'Priority', 'Status']);
  await expect(table.getByRole('row')).toHaveCount(13); // header and the sample's 12 barriers
  await expect(table.getByText('High', { exact: true })).toHaveCount(3); // the plan's 3 fixes at 14,000 AED
  await expect(table.getByRole('row').nth(1)).toContainText(/Near .+ \(\d+ m\)/);
  await page.getByLabel('Budget in AED (type an exact amount)').fill('2000');
  await expect(status(page)).toHaveText('Plan: 1 fix, 2,000 AED, unlocking 2 trips across both groups.');
  await expect(table.getByText('High', { exact: true })).toHaveCount(1);
  await expect(table.getByText('Medium', { exact: true })).toHaveCount(2);
  await expect(table.getByRole('row').nth(1).getByRole('rowheader')).toHaveText(/^#7 /);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`no serious or critical axe violations on the loaded dashboard (${scheme})`, async ({ page }) => {
    await useScheme(page, scheme);
    await open(page);
    await page.getByLabel('Trip to show').selectOption({ label: 'Dorm A to Library' });
    await page.getByText('Next if the budget grows').count();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
  });
}

test('says how reports reach the dashboard', async ({ page }) => {
  await page.goto('./#/owner');
  const note = page.getByRole('region', { name: 'How reports reach this dashboard' });
  await expect(note.locator('li strong')).toHaveText(['Export:', 'Import:', 'Review duplicates:', 'Rebuild:']);
  await expect(note).toContainText('npm run import-audit');
  await expect(note).toContainText('npm run build-pack');
});
