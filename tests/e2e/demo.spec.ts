import { expect, test, type Page } from '@playwright/test';
import { choosePlace } from './places';

const banner = (page: Page) => page.getByRole('note', { name: 'Demo data warning' });

async function route(page: Page) {
  await choosePlace(page, 'Start', 'Arts Building (teaching)');
  await choosePlace(page, 'Destination', 'Engineering Sciences Building (teaching)');
  await page.getByRole('button', { name: 'Find route' }).click();
}

test('the demo pack is labelled on every page and map, and never says "on foot"', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/nav');
  await page.getByText('Change site').click();
  await page.getByLabel('Site pack', { exact: true }).selectOption({ label: 'AUS (demo data)' });
  await expect(banner(page)).toContainText('Demo data, not surveyed');
  await route(page);

  await expect(page.getByText(/How well this route is known: [1-9]\d*% verified \(demo data\), [1-9]\d*% estimated, [1-9]\d*% unknown/)).toBeVisible();
  const steps = page.locator('.step-list');
  await expect(steps).toContainText('Verified: illustrative demo data, not surveyed.');
  await expect(steps).toContainText('Estimated: illustrative demo data, not surveyed.');
  await expect(steps).toContainText('Unknown: nobody has checked this part.');
  await expect(page.locator('main')).not.toContainText('on foot');
  // The banner stays in view after the page has scrolled to the route; the map carries its own tag.
  await expect(banner(page)).toBeInViewport();
  await expect(page.locator('.map-card .demo-tag')).toBeVisible();
  // The banner does not sit on top of the map's own controls (a trial click fails if covered).
  await page.getByRole('button', { name: 'Full screen map' }).click({ trial: true });

  await page.getByRole('button', { name: 'Full screen map' }).click();
  await expect(page.locator('.map-card.full .demo-tag')).toBeInViewport();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: /^(Start navigation|Start)$/ }).click();
  await page.getByLabel('Simulate walk (SIMULATED)').check();
  await page.getByRole('button', { name: 'Begin simulated walk' }).click();
  // In live navigation the tag is on top, with nothing over it.
  await page.locator('.live-top .demo-tag').click({ trial: true });
  await page.getByRole('button', { name: /End/ }).first().click();

  for (const hash of ['#/', '#/owner', '#/audit', '#/offline', '#/nowhere']) {
    await page.goto(`./${hash}`);
    await expect(banner(page)).toBeVisible();
  }
  await page.goto('./#/audit');
  await expect(banner(page)).toContainText('still go to the real AUS pilot');
  await page.goto('./#/owner');
  await expect(page.getByText('Key trip routes marked verified (demo data)')).toBeVisible();
  await expect(page.getByText(/its "verified" and "estimated" path labels are invented/)).toBeVisible();

  // Back to the real pack: the label goes, and the route is as unknown as before.
  await page.getByLabel('Site pack', { exact: true }).selectOption({ label: 'American University of Sharjah (pilot)' });
  await expect(banner(page)).toHaveCount(0);
  await page.goto('./#/nav');
  await route(page);
  await expect(page.getByText(/0% verified on foot, 0% estimated, 100% unknown/)).toBeVisible();
});
