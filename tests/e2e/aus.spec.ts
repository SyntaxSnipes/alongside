import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// The AUS pilot is the default site. Its places come from docs/aus-places-trips.json (halls matched from a screenshot's labels); the
// figures below are those printed by `npm run metrics -- --site aus` (OSM tags only, no audit yet).

// The eight named halls replaced three placeholder entries on 2026-12-11. Four have no door
// mapped in OSM ("osm_building_no_door"); none is a guess any more.
// Official building names from the AUS campus map, and five more buildings, were added on 2026-12-11 (33 places, 42 trips).

test('the dashboard opens on AUS: real data, no SIMULATED banner, 10 of 42 trips with no step-free route', async ({ page }) => {
  await page.goto('./#/owner');
  await expect(page.getByRole('heading', { name: 'Headline figures' })).toBeVisible();
  await expect(page.getByLabel('Site pack', { exact: true })).toHaveValue('aus');
  await expect(page.getByRole('note', { name: 'Simulated data warning' })).toHaveCount(0);
  await expect(page.locator('.figures').getByText('Trips blocked today: wheelchair users').locator('..')).toContainText('10 of 42');

  const trips = page.locator('table.trips');
  await expect(trips.getByText('No step-free route found.')).toHaveCount(10);
  await expect(trips.getByRole('rowheader', { name: /^Bus stop: Main Gate drop-off to Main Building/ }).locator('..')).toContainText('No step-free route found.');
  // The men's halls sit across an uncontrolled crossing from the main campus.
  await expect(trips.getByRole('rowheader', { name: /^Dorm MN to Business Administration Building/ }).locator('..')).toContainText('No step-free route found.');
  await expect(trips.getByText(/^Location is a guess/)).toHaveCount(0);
  await expect(trips.getByText('Location to confirm: Dorm MN')).toHaveCount(4);
});

test('places list the unconfirmed locations and every hall separately, with step-free status not known', async ({ page }) => {
  await page.goto('./#/owner');
  const places = page.getByRole('region', { name: 'Each place, where its entrance is, and whether that entrance is step-free' });
  await expect(places).toBeVisible();
  await expect(places.getByText('Guess: check on campus')).toHaveCount(0);
  await expect(places.getByText('Location to confirm', { exact: true })).toHaveCount(25);
  await expect(page.getByText('25 of 33 place locations were assigned or estimated at a desk')).toBeVisible();

  for (const hall of ['GH Men Dorm', "KL Men's Dorms", 'Dorms PQ', 'Dorm MN', 'AB Women', 'CD Women', 'GH Women', 'IJ Women']) {
    const row = places.getByRole('row').filter({ has: page.getByRole('rowheader', { name: new RegExp(`^${hall}`) }) });
    await expect(row).toContainText('step-free entrance not known');
  }
  const mn = places.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /^Dorm MN/ }) });
  await expect(mn).toContainText('its door is not mapped');
  const ab = places.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /^AB Women/ }) });
  await expect(ab).toContainText('OpenStreetMap entrance point');
  const esb = places.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /^Engineering Sciences Building/ }) });
  for (const door of ['Entrance Lobby 02', 'Entrance Lobby 01', 'EXIT-02']) await expect(esb).toContainText(door);
});

test('a route from a hall whose door is not mapped says the location needs confirming', async ({ page }) => {
  await page.goto('./#/nav');
  await page.getByLabel('Start', { exact: true }).selectOption({ label: 'Dorm MN (dorm)' });
  await page.getByLabel('Destination', { exact: true }).selectOption({ label: 'Engineering Sciences Building (teaching)' });
  await page.getByRole('button', { name: 'Find route' }).click();
  await expect(page.getByText('The entrance location of Dorm MN has not yet been confirmed on campus')).toBeVisible();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`no serious or critical axe violations on the AUS dashboard (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('./#/owner');
    await expect(page.getByRole('heading', { name: 'Places' })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
}
