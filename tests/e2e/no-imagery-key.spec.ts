import { expect, test } from '@playwright/test';
import { choosePlace } from './places';

// Runs against a build with no VITE_ESRI_KEY (see playwright.config.ts): the satellite layer is
// not offered, nothing is requested from Esri, and the rest of the route page works as before.

test('without an imagery key there is no satellite checkbox and no tile request', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    // blob: is the map's own web worker, made on this page.
    if (!/^(http:\/\/localhost|blob:|data:)/.test(r.url())) external.push(r.url());
  });
  await page.addInitScript(() => localStorage.setItem('butterflynav:site', 'sample'));
  await page.goto('./#/nav');
  await choosePlace(page, 'Start', 'Dorm A (dorm)');
  await choosePlace(page, 'Destination', 'Library (library)');
  await page.getByRole('button', { name: 'Find route' }).click();

  await expect(page.getByRole('region', { name: /^Map of the route from Dorm A to Library/ })).toBeVisible();
  await expect(page.locator('.geo-map')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.geo-map')).not.toHaveAttribute('data-layers', /imagery/);
  await expect(page.getByLabel('Satellite imagery')).toHaveCount(0);
  await expect(page.getByText('Esri World Imagery')).toHaveCount(0);
  await expect(page.locator('.offline-line')).toContainText('Nothing about your trip is sent anywhere.');
  expect(external).toEqual([]);
});
