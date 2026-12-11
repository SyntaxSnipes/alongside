import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { choosePlace } from './places';
import { useScheme } from './theme';

// The big map layouts: on phones the map fills the top 60% of the screen with the steps in a sheet
// over it; on wide screens it fills the right side at full height; "Full screen map" and live
// navigation cover the whole screen. In every case the words come before the map in the page.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('butterflynav:site')) localStorage.setItem('butterflynav:site', 'sample');
  });
});

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1336, height: 900 };

async function route(page: Page) {
  await page.goto('./#/nav');
  await choosePlace(page, 'Start', 'Dorm A (dorm)');
  await choosePlace(page, 'Destination', 'Library (library)');
  await page.getByRole('radio', { name: 'Blind or low-vision people' }).check();
  await page.getByRole('button', { name: 'Find route' }).click();
  await expect(page.locator('.geo-map.route-map')).toHaveAttribute('data-ready', 'true');
}

const rect = (l: Locator) => l.evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);
/** True if a comes before b in the page (the order screen readers and Tab follow). */
const before = (page: Page, a: string, b: string) =>
  page.evaluate(([x, y]) => !!(document.querySelector(x!)!.compareDocumentPosition(document.querySelector(y!)!) & Node.DOCUMENT_POSITION_FOLLOWING), [a, b]);
const inert = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => e.closest('[inert]') !== null);

test.describe('phone', () => {
  test.use({ viewport: PHONE });

  test('the map fills the top 60% and the steps sit in a sheet that scrolls up over it', async ({ page }) => {
    await route(page);
    await expect(page.getByRole('heading', { name: /^Route from Dorm A to Library/ })).toBeFocused();
    const map = page.locator('.map-card');
    const m = await rect(map);
    expect(m.top).toBeLessThan(2);
    expect(m.height / PHONE.height).toBeGreaterThan(0.55);
    expect(m.height / PHONE.height).toBeLessThan(0.65);
    // The sheet starts at the map's lower edge (overlapping it slightly), heading first.
    const sheet = await rect(page.locator('.nav-main'));
    expect(sheet.top).toBeLessThan(m.bottom);
    expect(sheet.top).toBeGreaterThan(m.bottom - 40);
    // Words first: heading, summary and steps come before the map in the page.
    expect(await before(page, '#route-h', '.map-card')).toBe(true);
    expect(await before(page, '.step-list', '.geo-map canvas')).toBe(true);

    // Dragging the sheet up is scrolling: the map stays put and the sheet covers it.
    await page.evaluate(() => window.scrollBy(0, 300));
    await expect.poll(async () => (await rect(map)).top).toBeLessThan(2);
    const covered = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('.nav-main') !== null, [PHONE.width / 2, m.bottom - 60]);
    expect(covered).toBe(true);
  });

  test('live navigation covers the screen: banner on top, compact bar at the bottom, map behind', async ({ page }) => {
    await route(page);
    await page.getByRole('button', { name: 'Start navigation' }).click();
    await page.getByLabel('Simulate walk (SIMULATED)').check();
    await page.getByRole('button', { name: 'Begin simulated walk' }).click();
    const panel = page.getByRole('region', { name: 'Live navigation' });
    await expect(panel.locator('.live-distance')).toBeFocused();

    const p = await rect(panel);
    expect([p.top, p.left, p.width, p.height]).toEqual([0, 0, PHONE.width, PHONE.height]);
    expect((await rect(panel.locator('.live-banner'))).top).toBeLessThan(30);
    expect((await rect(panel.locator('.live-bottom'))).bottom).toBeCloseTo(PHONE.height, 0);
    const map = await rect(panel.locator('.geo-map'));
    expect([map.top, map.height]).toEqual([0, PHONE.height]);
    // The instruction and the buttons come before the map; the rest of the page is out of reach.
    expect(await before(page, '.live-distance', '.live-bottom')).toBe(true);
    expect(await before(page, '.live-bottom', '.live-map-card canvas')).toBe(true);
    expect(await inert(page, '.steps-card')).toBe(true);
    expect(await inert(page, '.tab-bar')).toBe(true);

    // "More" opens above the bar: status, the next steps and every step as text.
    await panel.locator('.live-more > summary').click();
    await expect(panel.locator('.live-steps li[aria-current="step"]')).toHaveText(/Head east/);
    expect((await rect(panel.locator('.live-more-body'))).bottom).toBeLessThanOrEqual((await rect(panel.locator('.live-bar-top'))).top + 12);

    await panel.getByRole('button', { name: 'End navigation' }).click();
    await expect(panel).toHaveCount(0);
    expect(await inert(page, '.steps-card')).toBe(false);
    await expect(page.getByRole('button', { name: 'Start navigation' })).toBeFocused();
  });
});

test.describe('desktop', () => {
  test.use({ viewport: DESKTOP });

  test('the steps are on the left and the map fills the right side at full height', async ({ page }) => {
    await route(page);
    const map = page.locator('.map-card');
    const m = await rect(map);
    const steps = await rect(page.locator('.nav-main'));
    expect(m.left).toBeGreaterThanOrEqual(steps.right);
    expect(m.right).toBeCloseTo(DESKTOP.width, 0);
    expect(m.height).toBeCloseTo(DESKTOP.height, 0);
    expect(m.width).toBeGreaterThan(steps.width);
    // It stays in view while the steps scroll.
    await page.evaluate(() => window.scrollBy(0, 500));
    await expect.poll(async () => Math.round((await rect(map)).top)).toBe(0);
    expect(await before(page, '.step-list', '.geo-map canvas')).toBe(true);
  });

  test('"Full screen map" covers the page, keeps the steps on it one at a time, and Esc leaves', async ({ page }) => {
    await route(page);
    const toggle = page.getByRole('button', { name: 'Full screen map' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(toggle).toBeFocused();
    const m = await rect(page.locator('.map-card'));
    expect([m.top, m.left, m.width, m.height]).toEqual([0, 0, DESKTOP.width, DESKTOP.height]);
    // Everything else is out of reach until it closes, as with a dialog.
    expect(await inert(page, '.steps-card')).toBe(true);
    expect(await inert(page, '.sidebar')).toBe(true);
    expect(await inert(page, '.map-card')).toBe(false);

    const strip = page.locator('.full-steps p');
    await expect(strip).toContainText('Whole route, 4 steps.');
    await page.locator('.full-steps').getByRole('button', { name: 'Next step' }).click();
    await expect(strip).toHaveText(/^Step 1 of 4: Start at Dorm A/);
    await page.locator('.full-steps').getByRole('button', { name: 'Next step' }).click();
    await expect(strip).toHaveText(/^Step 2 of 4/);
    // The map highlights the same step; markers keep MapLibre's own positioning class.
    await expect(page.locator('.gm-step.selected')).toHaveText('2');
    await expect(page.locator('.gm-step.selected')).toHaveClass(/maplibregl-marker/);

    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(await inert(page, '.steps-card')).toBe(false);
    expect((await rect(page.locator('.map-card'))).width).toBeLessThan(DESKTOP.width);
  });

  for (const scheme of ['light', 'dark'] as const)
    test(`no serious or critical axe violations with the map full screen (${scheme})`, async ({ page }) => {
      await useScheme(page, scheme);
      await route(page);
      await page.getByRole('button', { name: 'Full screen map' }).click();
      await page.locator('.map-key-panel > summary').click();
      const r = await new AxeBuilder({ page }).analyze();
      expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
    });
});

for (const [name, viewport] of [
  ['desktop', DESKTOP],
  ['phone', PHONE],
] as const)
  test(`the owner dashboard's map is at least 520 px tall (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('./#/owner');
    const map = page.locator('.geo-map.site-map-gl');
    await expect(map).toHaveAttribute('data-ready', 'true');
    expect((await rect(map)).height).toBeGreaterThanOrEqual(520);
  });
