import { expect, test } from '@playwright/test';

const h1 = (page: import('@playwright/test').Page) => page.getByRole('heading', { level: 1 });

test('start page loads with landmarks, navigation and attribution', async ({ page }) => {
  await page.goto('./');
  await expect(h1(page)).toHaveText('ButterflyNAV');
  await expect(page).toHaveTitle('ButterflyNAV');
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
] as const) {
  test(`nav link "${label}" opens ${hash}, marks it current and focuses the heading`, async ({ page }) => {
    await page.goto('./');
    const link = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label });
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${hash}$`));
    await expect(h1(page)).toHaveText(heading);
    await expect(h1(page)).toBeFocused();
    await expect(page).toHaveTitle(`${heading} · ButterflyNAV`);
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
