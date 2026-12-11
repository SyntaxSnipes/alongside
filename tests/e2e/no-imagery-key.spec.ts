import { expect, test } from '@playwright/test';
import { choosePlace } from './places';

// Runs against a build with no VITE_ESRI_KEY (see playwright.config.ts): the satellite layer is
// not offered, nothing is requested from Esri, and the rest of the route page works as before.

test('without an imagery key there is no satellite checkbox and no tile request', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost')) external.push(r.url());
  });
  await page.addInitScript(() => localStorage.setItem('butterflynav:site', 'sample'));
  await page.goto('./#/nav');
  await choosePlace(page, 'Start', 'Dorm A (dorm)');
  await choosePlace(page, 'Destination', 'Library (library)');
  await page.getByRole('button', { name: 'Find route' }).click();

  await expect(page.getByRole('img', { name: 'Map of the route from Dorm A to Library' })).toBeVisible();
  await expect(page.getByLabel('Satellite imagery')).toHaveCount(0);
  await expect(page.getByText('Esri World Imagery')).toHaveCount(0);
  await expect(page.locator('.offline-line')).toContainText('Nothing about your trip is sent anywhere.');
  expect(external).toEqual([]);
});
