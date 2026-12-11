import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// ButterflyNAV on the bundled simulated sample. The directions themselves are pinned in
// tests/core/directions.test.ts; these tests check the page around them.

// AUS is the default site; these tests choose the sample, unless a test switches it.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('butterflynav:site')) localStorage.setItem('butterflynav:site', 'sample');
  });
});

async function open(page: Page) {
  await page.goto('./#/nav');
  await expect(page.getByRole('heading', { name: 'Plan a route' })).toBeVisible();
}
async function find(page: Page, from: string, to: string, who: 'Wheelchair users' | 'Blind or low-vision people') {
  await page.getByLabel('Start', { exact: true }).selectOption({ label: from });
  await page.getByLabel('Destination', { exact: true }).selectOption({ label: to });
  await page.getByRole('radio', { name: who }).check();
  await page.getByRole('button', { name: 'Find route' }).click();
}

test('finds a route and gives it as text steps, a summary and a map', async ({ page }) => {
  await open(page);
  await expect(page.getByText('A decision aid, not a guide for travelling alone.')).toBeVisible();
  await expect(page.getByRole('note', { name: 'Simulated data warning' })).toContainText('SIMULATED DATA');
  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Blind or low-vision people');

  const heading = page.getByRole('heading', { name: 'Route from Dorm A to Library, for blind or low-vision people' });
  await expect(heading).toBeFocused();
  const summary = page.locator('.route-summary');
  await expect(summary).toContainText('400 m, about 7 min');
  await expect(summary).toContainText('50% verified on foot, 25% estimated, 25% unknown');

  const steps = page.locator('.step-list > li');
  await expect(steps).toHaveCount(4);
  await expect(steps.nth(0)).toContainText('Start at Dorm A. Head east along the footpath for 200 m.');
  await expect(steps.nth(0)).toContainText('Verified on foot 11 Dec 2026.');
  await expect(steps.nth(1)).toContainText('Unknown: nobody has checked this part.');
  await expect(steps.nth(2)).toContainText('Caution: steps with no ramp (barrier #2');

  await expect(page.getByRole('img', { name: 'Map of the route from Dorm A to Library' })).toBeVisible();
  await expect(page.locator('.route-map .nav-route-verified')).toHaveCount(1);
  await expect(page.locator('.route-map .nav-route-unknown')).toHaveCount(1);
  await expect(page.locator('.route-map .step-dot')).toHaveCount(3);

  const highlight = page.getByRole('button', { name: 'Highlight step 2 on the map' });
  await highlight.click();
  await expect(highlight).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.route-map .nav-route-selected')).toHaveCount(1);
});

test('"Start step by step" shows one step at a time in the turn banner, moved on by hand', async ({ page }) => {
  await open(page);
  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Blind or low-vision people');
  await page.getByRole('button', { name: 'Start step by step' }).click();

  const banner = page.getByRole('region', { name: 'Current step' });
  await expect(banner).toContainText('Step 1 of 4 · 200 m');
  await expect(banner.locator('.turn-text')).toHaveText('Start at Dorm A. Head east along the footpath for 200 m.');
  await expect(banner.locator('.turn-text')).toBeFocused();
  await expect(banner).toContainText('it does not track where you are');
  // The step shown is the one highlighted on the map and in the list.
  await expect(page.locator('.route-map .nav-route-selected')).toHaveCount(1);
  await expect(page.locator('.step-list > li').first()).toHaveClass(/selected/);

  await banner.getByRole('button', { name: 'Next step' }).click();
  await expect(banner).toContainText('Step 2 of 4');
  await expect(banner.getByRole('button', { name: 'Next step' })).toBeFocused();
  await banner.getByRole('button', { name: 'Previous step' }).click();
  await expect(banner).toContainText('Step 1 of 4');
  // On the first step "Previous" is marked disabled but keeps focus (a disabled button would drop it).
  const prev = banner.getByRole('button', { name: 'Previous step' });
  await expect(prev).toHaveAttribute('aria-disabled', 'true');
  await expect(prev).toBeFocused();
  await prev.press('Enter');
  await expect(banner).toContainText('Step 1 of 4');

  for (let i = 0; i < 3; i++) await banner.getByRole('button', { name: 'Next step' }).click();
  await expect(banner).toContainText('Step 4 of 4');
  await banner.getByRole('button', { name: 'Finish' }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start step by step' })).toBeFocused();
});

test('a blocked route says why and links to the fix on the owner dashboard', async ({ page }) => {
  await open(page);
  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Wheelchair users');
  const notice = page.locator('.nav-result .notice.problem');
  await expect(notice).toContainText('The only routes are much longer than the direct path (more than 1.5 times, counting barriers), because of steep slope (barrier #3).');
  await expect(notice).toContainText('shown so you can judge it, not as a recommendation');

  await notice.getByRole('link', { name: 'See the fix for barrier #3, steep slope on the owner dashboard' }).click();
  await expect(page).toHaveURL(/#\/owner\?barrier=audit%3ASIM-003$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Owner dashboard');
  // In the sample, cheaper fixes already open every trip the slope blocks, so it is not ranked:
  // the page says so and focuses the ranked list.
  await expect(page.getByRole('status').filter({ hasText: 'Barrier #3 is not in the ranked list' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ranked fixes' })).toBeFocused();

  // A ranked barrier's link lands on its fix: the kerb (#1) is step 3 of the plan.
  await page.goto('./#/owner?barrier=audit%3ASIM-001');
  await expect(page.locator('[data-barrier-ids~="audit:SIM-001"]')).toBeFocused();
});

test('asks for missing choices, filters places and marks a route out of date', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Find route' }).click();
  await expect(page.getByRole('alert')).toHaveText('Choose where you start.');
  await expect(page.getByRole('alert')).toBeFocused();

  await page.getByLabel('Search: start').fill('dorm');
  await expect(page.getByText('2 of 7 places match.')).toBeVisible();
  await expect(page.getByLabel('Start', { exact: true }).locator('option')).toHaveCount(3);

  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Wheelchair users');
  await expect(page.getByText('The choices changed since this route was found')).toHaveCount(0);
  await page.getByRole('radio', { name: 'Blind or low-vision people' }).check();
  await expect(page.getByText('The choices changed since this route was found')).toBeVisible();
});

test('route options change the route: "checked paths only" can find no usable route', async ({ page }) => {
  await open(page);
  await page.getByText('Route options').click();
  await page.getByRole('radio', { name: 'Checked paths only' }).check();
  await find(page, 'Bus stop (bus stop)', 'Classroom block (teaching)', 'Wheelchair users');
  await expect(page.locator('.nav-result .notice.problem')).toContainText('No usable route. The best partial route is 500 m: it uses 1 path segment nobody has checked.');
});

test.describe('with a location', () => {
  // Near junction B0 of the sample grid (0° N 0° E, 100 m north of Dorm A).
  test.use({ geolocation: { latitude: 0.000905, longitude: 0.00001 }, permissions: ['geolocation'] });
  test('"use my location" starts the route at the nearest junction', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Use my location as the start' }).click();
    await expect(page.getByText('Location found: "Your location" is now the start.')).toBeVisible();
    await page.getByLabel('Destination', { exact: true }).selectOption({ label: 'Dorm A (dorm)' });
    await page.getByRole('button', { name: 'Find route' }).click();
    await expect(page.locator('.step-list > li').first()).toContainText('Start at your location. Head south along the footpath for 100 m.');
  });
});

test('"Blocked here" avoids the step for this person, re-routes and can save a user report', async ({ page }) => {
  await open(page);
  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Blind or low-vision people');
  await expect(page.locator('.step-list > li').nth(1)).toContainText('Turn left along the footpath for 100 m.');
  await page.getByRole('button', { name: 'Blocked here: step 2' }).click();

  // A new route from where step 2 began, announced and focused.
  await expect(page.getByRole('heading', { name: 'Route from the junction before the blockage to Library, for blind or low-vision people' })).toBeFocused();
  await expect(page.getByText('Step 2 ("Turn left along the footpath for 100 m.") is now marked blocked for you on this device.')).toBeVisible();
  await expect(page.locator('.step-list > li').first()).toContainText('Start at the junction before the blockage.');
  await expect(page.locator('.route-summary')).toContainText('Avoids 1 path you marked blocked');

  // The report is optional and checked like an audit record.
  const form = page.getByRole('form', { name: 'Tell the audit team about it?' });
  await form.getByRole('button', { name: 'Save report' }).click();
  await expect(form.getByText('Error: Choose what kind of obstacle it is.')).toBeVisible();
  await expect(form.getByLabel('What is in the way?')).toBeFocused();
  await form.getByLabel('What is in the way?').selectOption({ label: 'Narrow path or obstruction' });
  await form.getByLabel(/Anything else/).fill('parked van across the path');
  await form.getByRole('button', { name: 'Save report' }).click();
  await expect(page.getByText('Saved as report USR-001 on this device.')).toBeVisible();
  await expect(form).toHaveCount(0);

  const mine = page.getByRole('region', { name: 'Paths you marked blocked' });
  await expect(mine).toContainText('Step 2: Turn left along the footpath for 100 m.');
  await expect(mine).toContainText('reported as USR-001');
  const [dl] = await Promise.all([page.waitForEvent('download'), mine.getByRole('button', { name: 'Download my reports (CSV)' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^SIMULATED-butterflynav-user-reports-sample-\d{4}-\d\d-\d\d\.csv$/);
  expect(readFileSync((await dl.path())!, 'utf8')).toMatch(/\nUSR-001,barrier,\d{4}-\d\d-\d\d,USR,.*,narrow_or_obstruction,.*,estimated,user_report,.*parked van across the path/);

  // The block is kept on this device and used for later routes until removed.
  await page.reload();
  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Blind or low-vision people');
  await expect(page.locator('.route-summary')).toContainText('Avoids 1 path you marked blocked');
  // Without the block it heads east along the A row (first test); now it goes north instead.
  await expect(page.locator('.step-list > li').first()).toContainText('Start at Dorm A. Head north');
  await page.getByRole('button', { name: 'Remove: Step 2: Turn left along the footpath for 100 m.' }).click();
  await expect(page.getByRole('region', { name: 'Paths you marked blocked' })).toHaveCount(0);
  await expect(page.getByText('The choices changed since this route was found')).toBeVisible();
});

test('"Not now" closes the report offer but keeps the block', async ({ page }) => {
  await open(page);
  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Blind or low-vision people');
  await page.getByRole('button', { name: 'Blocked here: step 1' }).click();
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('form', { name: 'Tell the audit team about it?' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Paths you marked blocked' })).toContainText('not reported');
});

for (const scheme of ['light', 'dark'] as const) {
  test(`no serious or critical axe violations with a route shown (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    await page.getByText('Route options').click();
    await find(page, 'Dorm A (dorm)', 'Library (library)', 'Wheelchair users');
    await page.getByRole('button', { name: 'Highlight step 1 on the map' }).click();
    // With a re-routed trip, the report form and the list of blocked paths on screen.
    await page.getByRole('radio', { name: 'Blind or low-vision people' }).check();
    await page.getByRole('button', { name: 'Find route' }).click();
    await page.getByRole('button', { name: 'Blocked here: step 2' }).click();
    await page.getByRole('button', { name: 'Save report' }).click();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
  });
}
