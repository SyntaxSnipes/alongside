import { expect, test } from '@playwright/test';
import { pixelsNear, routeColour } from './map-pixels';
import { choosePlace } from './places';

// The core offline promise: after one visit with a connection, the app loads, navigates
// and renders its font with the network switched off.
test('after the first load, the app reloads and navigates with no network', async ({ page, context }) => {
  await page.goto('./');

  // Wait until the service worker is installed and active, and the app has said so.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect(page.getByText('Alongside is ready to work offline.')).toBeVisible();

  await context.setOffline(true);
  await page.reload();

  // The page must now come from the service worker cache, not the network.
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alongside');

  // Every icon the page and the install manifest point at is there, with no network.
  const broken = await page.evaluate(async () => {
    const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')];
    const manifest = links.find((l) => l.rel === 'manifest')!.href;
    const { icons } = (await (await fetch(manifest)).json()) as { icons: { src: string }[] };
    const urls = [...links.map((l) => l.href), ...icons.map((i) => new URL(i.src, manifest).href)];
    const results = await Promise.all(urls.map(async (u) => ((await fetch(u)).ok ? null : u)));
    return { count: urls.length, missing: results.filter(Boolean) };
  });
  expect(broken).toEqual({ count: 8, missing: [] });

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Field audit' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Field audit');
  // The campus path data (a separate 1 MB file) also comes from the cache.
  await expect(page.getByText(/Path data ready/)).toBeVisible();

  // The dashboard computes everything on the device from its cached site pack.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Owner dashboard' }).click();
  await expect(page.getByRole('heading', { name: 'Headline figures' })).toBeVisible();

  // The route page routes on the device too.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Find a route' }).click();
  // On the AUS pilot, the default site.
  await choosePlace(page, 'Start', 'Bus stop: Library / back of Main Building (bus stop)');
  await choosePlace(page, 'Destination', 'Library (library)');
  await page.getByRole('button', { name: 'Find route' }).click();
  await expect(page.locator('.step-list > li').first()).toContainText('Start at Bus stop: Library / back of Main Building.');
  // The interactive map (MapLibre and its web worker) also comes from the cache, and draws the route.
  await expect(page.locator('.geo-map.route-map')).toHaveAttribute('data-ready', 'true');
  const colour = await routeColour(page);
  await expect.poll(() => pixelsNear(page, colour)).toBeGreaterThan(100);

  // The Offline page reads this device's own cache: both site packs and the app are saved.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Offline use' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'You are offline now' })).toBeVisible();
  const saved = page.getByRole('region', { name: 'Saved on this device' });
  for (const name of ['American University of Sharjah (pilot)', 'Sample campus (SIMULATED)', 'The app itself']) {
    await expect(saved.getByRole('listitem').filter({ hasText: name })).toContainText('Saved');
  }
  await expect(saved.getByRole('listitem').filter({ hasText: 'American University of Sharjah' })).toContainText(/\d\.\d MB · saved on this device/);

  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('16px "Atkinson Hyperlegible"'))).toBe(true);
});
