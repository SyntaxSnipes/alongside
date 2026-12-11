import { expect, test } from '@playwright/test';

const h1 = (page: import('@playwright/test').Page) => page.getByRole('heading', { level: 1 });

test('start page loads with landmarks, navigation and attribution', async ({ page }) => {
  await page.goto('./');
  await expect(h1(page)).toHaveText('Alongside');
  await expect(page).toHaveTitle('Alongside');
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toContainText('© OpenStreetMap contributors');
  await expect(page.getByRole('contentinfo')).toContainText('Prototype decision aid');
});

for (const [label, heading, hash] of [
  ['Owner dashboard', 'Owner dashboard', '#/owner'],
  ['Find a route', 'Find a route', '#/nav'],
  ['Field audit', 'Field audit', '#/audit'],
  ['Offline use', 'Offline use', '#/offline'],
] as const) {
  test(`nav link "${label}" opens ${hash}, marks it current and focuses the heading`, async ({ page }) => {
    await page.goto('./');
    const link = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label });
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${hash}$`));
    await expect(h1(page)).toHaveText(heading);
    await expect(h1(page)).toBeFocused();
    await expect(page).toHaveTitle(`${heading} · Alongside`);
    await expect(link).toHaveAttribute('aria-current', 'page');
  });
}

test('deep link and back button work', async ({ page }) => {
  await page.goto('./#/audit');
  await expect(h1(page)).toHaveText('Field audit');
  await page.getByRole('link', { name: 'Owner dashboard' }).first().click();
  await expect(h1(page)).toHaveText('Owner dashboard');
  await page.goBack();
  await expect(h1(page)).toHaveText('Field audit');
});

test('unknown address shows a not-found page', async ({ page }) => {
  await page.goto('./#/nowhere');
  await expect(h1(page)).toHaveText('Page not found');
});

test('skip link is first in tab order and moves focus to main without changing the route', async ({ page }) => {
  await page.goto('./#/nav');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page).toHaveURL(/#\/nav$/);
  await expect(h1(page)).toHaveText('Find a route');
});

test('font is self-hosted and no request leaves localhost', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol.startsWith('http') && url.hostname !== 'localhost') external.push(req.url());
  });
  await page.goto('./');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('16px "Atkinson Hyperlegible"'))).toBe(true);
  expect(external).toEqual([]);
});

test.describe('colour theme', () => {
  const theme = (page: import('@playwright/test').Page) => page.locator('html');
  test('light is the default even when the device asks for dark; dark is a choice that is remembered', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('./#/nav');
    await expect(theme(page)).toHaveAttribute('data-theme', 'light');
    const picker = page.getByLabel('Colour theme');
    await expect(picker).toHaveValue('light');
    await picker.selectOption({ label: 'Dark' });
    await expect(theme(page)).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(theme(page)).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByLabel('Colour theme')).toHaveValue('dark');
  });
  test('"Match this device" follows the device setting as it changes', async ({ page }) => {
    await page.goto('./');
    await page.getByLabel('Colour theme').selectOption({ label: 'Match this device' });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(theme(page)).toHaveAttribute('data-theme', 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(theme(page)).toHaveAttribute('data-theme', 'light');
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('a bottom tab bar has Route, Offline and Report, and marks the current one', async ({ page }) => {
    await page.goto('./#/nav');
    const tabs = page.getByRole('navigation', { name: 'Tab bar' });
    await expect(tabs.getByRole('link')).toHaveText(['Route', 'Offline', 'Report']);
    await expect(tabs.getByRole('link', { name: 'Route' })).toHaveAttribute('aria-current', 'page');
    await tabs.getByRole('link', { name: 'Report' }).click();
    await expect(h1(page)).toHaveText('Field audit');
    await expect(tabs.getByRole('link', { name: 'Report' })).toHaveAttribute('aria-current', 'page');
    await tabs.getByRole('link', { name: 'Offline' }).click();
    await expect(h1(page)).toHaveText('Offline use');
  });
  test('the other pages and the theme are behind the Menu button', async ({ page }) => {
    await page.goto('./#/nav');
    const menu = page.getByRole('button', { name: 'Menu' });
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Owner dashboard' }).click();
    await expect(h1(page)).toHaveText('Owner dashboard');
    await expect(menu).toHaveAttribute('aria-expanded', 'false'); // a new page closes it
  });
});

test('on a wide screen there is no tab bar and no Menu button', async ({ page }) => {
  await page.goto('./#/nav');
  await expect(page.getByRole('navigation', { name: 'Tab bar' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Menu' })).toBeHidden();
});
