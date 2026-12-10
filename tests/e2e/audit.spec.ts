import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// The field audit form: entering records by GPS or typing, errors, saving on the phone,
// export and import. Each test gets a fresh browser context, so IndexedDB starts empty.

const AUS = { latitude: 25.3112, longitude: 55.492 };

async function open(page: Page) {
  await page.goto('./#/audit');
  await expect(page.getByText(/Path data ready/)).toBeVisible();
  await page.getByLabel('Your initials').fill('ma');
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`);
}

test('records a barrier with typed coordinates; it survives a reload', async ({ page }) => {
  await open(page);
  await expect(page.getByLabel('Your initials')).toHaveValue('MA'); // upper-cased as typed
  await page.getByRole('button', { name: 'Record a barrier' }).click();
  await page.getByLabel('Barrier type').selectOption('kerb_not_dropped');
  await expect(page.getByText(/not lowered to road level/i)).toBeVisible(); // the definition
  await page.getByLabel('Latitude').fill('25.3112');
  await page.getByLabel('Longitude').fill('55.4920');
  await expect(page.getByText(/Nearest mapped path: \d+ m away|more than 25 m from any mapped path/)).toBeVisible();
  await page.getByLabel(/^Height \(cm\)/).fill('14');
  await page.getByLabel('I saw it on site today (verified)').check();
  await page.getByRole('button', { name: 'Save barrier' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Saved MA-001 on this phone.' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Records on this phone (1)' })).toBeVisible();
  await expect(page.getByText('MA-001 · Kerb not dropped')).toBeVisible();

  await page.reload();
  await expect(page.getByText('MA-001 · Kerb not dropped')).toBeVisible();
  await expect(page.getByLabel('Your initials')).toHaveValue('MA'); // remembered
});

test('uses the phone location', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ ...AUS, accuracy: 7 });
  await open(page);
  await page.getByRole('button', { name: 'Record a barrier' }).click();
  await page.getByLabel('Barrier type').selectOption('steps_no_ramp');
  await page.getByRole('button', { name: 'Use my location' }).click();
  await expect(page.getByText('Location added, accurate to about 7 m.')).toBeVisible();
  await expect(page.getByLabel('Latitude')).toHaveValue('25.311200');
  await page.getByLabel('I saw it on site today (verified)').check();
  await page.getByRole('button', { name: 'Save barrier' }).click();
  await expect(page.getByText('25.31120, 55.49200 (±7 m)')).toBeVisible();
});

test('shows every problem, focuses the summary, and each link focuses its field', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Record a barrier' }).click();
  await page.getByLabel('Barrier type').selectOption('other'); // can be a stretch: two location groups
  await page.getByRole('group', { name: 'Where does it start?' }).getByLabel('Latitude').fill('abc');
  await page.getByRole('button', { name: 'Save barrier' }).click();
  const summary = page.getByRole('alert');
  await expect(summary).toBeFocused();
  // bad latitude, missing longitude, no notes, and no verified/estimated choice (there is no default)
  await expect(summary).toContainText('Not saved: there are 4 problems');
  await summary.getByRole('link', { name: /needs notes/ }).click();
  await expect(page.getByLabel(/^Notes/)).toBeFocused();
  await expect(page.getByLabel(/^Notes/)).toHaveAttribute('aria-invalid', 'true');
  expect(page.url()).toContain('#/audit'); // the link did not change the route
  expect(await axe(page)).toEqual([]);
});

test('asks for initials before recording', async ({ page }) => {
  await page.goto('./#/audit');
  await page.getByRole('button', { name: 'Record a barrier' }).click();
  await expect(page.getByLabel('Your initials')).toBeFocused();
  await expect(page.getByText('Enter your initials first')).toBeVisible();
});

test('records a checked stretch, deletes with confirmation, and exports and re-imports CSV', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /Record a checked stretch/ }).click();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('group', { name: 'Start of the stretch' }).getByLabel('Latitude').fill('25.3112');
  await page.getByRole('group', { name: 'Start of the stretch' }).getByLabel('Longitude').fill('55.4920');
  await page.getByLabel('Head-height hazards').uncheck();
  // A desk audit: estimated, never verified.
  await page.getByLabel(/^Estimated, not checked on site today/).check();
  await page.getByLabel('Based on').selectOption('desk_audit');
  await page.getByRole('button', { name: 'Save checked stretch' }).click();
  await expect(page.getByText('MA-001 · Checked, no barrier')).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export CSV/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/^butterflynav-audit-aus-MA-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile((await download.path())!, 'utf8');
  expect(csv.split(/\r?\n/)[0]).toMatch(/^record_id,record_type,date,auditor,lat,lon/);
  expect(csv).toContain('MA-001,checked');
  expect(csv).toMatch(/MA-001,checked,.*,estimated,desk_audit,/);

  await page.getByRole('button', { name: 'Delete MA-001' }).click();
  await expect(page.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await page.getByRole('button', { name: 'Yes, delete MA-001' }).click();
  await expect(page.getByRole('heading', { name: 'Records on this phone (0)' })).toBeVisible();

  await page.getByLabel(/Import a teammate's file/).setInputFiles({ name: 'ma.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText('Imported ma.csv: 1 new record.')).toBeVisible();
  await expect(page.getByText('MA-001 · Checked, no barrier')).toBeVisible();
});

test('refuses an import with errors and keeps the phone records', async ({ page }) => {
  await open(page);
  const bad = 'record_id,record_type\nSK-001,barrier\n';
  await page.getByLabel(/Import a teammate's file/).setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from(bad) });
  await expect(page.getByText(/bad\.csv|Nothing imported/).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Records on this phone (0)' })).toBeVisible();
});
