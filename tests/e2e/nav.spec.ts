import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pixelsNear } from './map-pixels';
import { choosePlace } from './places';
import { useScheme } from './theme';

// The route page on the bundled simulated sample. The directions themselves are pinned in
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
  await choosePlace(page, 'Start', from);
  await choosePlace(page, 'Destination', to);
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

  // The interactive map (MapLibre): a focusable, named map area described by the route's text.
  const map = page.getByRole('region', { name: /^Map of the route from Dorm A to Library\. Arrow keys move the map/ });
  await expect(map).toBeVisible();
  await expect(map).toHaveAccessibleDescription(/50% verified \(solid line\), 25% estimated \(dashed\) and 25% unknown \(dotted\)/);
  const geo = page.locator('.geo-map.route-map');
  await expect(geo).toHaveAttribute('data-ready', 'true');
  await expect(geo).toHaveAttribute('data-sources', 'net route');
  await expect(geo).toHaveAttribute('data-layers', 'net step-selected route-casing route-verified route-estimated route-unknown');
  await expect(geo.locator('.gm-step')).toHaveCount(3);
  await expect(geo.locator('.gm-barrier')).toHaveCount(1);
  await expect(geo.locator('.gm-end-pill')).toHaveText(['Start: Dorm A', 'End: Library']);

  const highlight = page.getByRole('button', { name: 'Highlight step 2 on the map' });
  await highlight.click();
  await expect(highlight).toHaveAttribute('aria-pressed', 'true');
  await expect(geo).toHaveAttribute('data-sources', 'net route sel');
  await expect(geo.locator('.gm-step.selected')).toHaveText('2');
});

test('the map really draws the route (WebGL), with controls a keyboard can use', async ({ page }) => {
  await open(page);
  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Blind or low-vision people');
  const geo = page.locator('.geo-map.route-map');
  await expect(geo).toHaveAttribute('data-ready', 'true');
  const route = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary-route').trim());
  await expect.poll(() => pixelsNear(page, route)).toBeGreaterThan(300);

  const controls = page.getByRole('group', { name: 'Map controls' });
  const slider = controls.getByRole('slider', { name: 'Zoom level' });
  const before = Number(await slider.inputValue());
  await controls.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(before);
  await controls.getByRole('button', { name: 'Zoom out' }).click();
  await expect.poll(async () => Number(await slider.inputValue())).toBeLessThanOrEqual(before + 0.5);

  // Keyboard on the map itself: + zooms, Shift + Right turns it; the compass turns north back up.
  const map = page.getByRole('region', { name: /^Map of the route/ });
  await map.focus();
  const z0 = Number(await slider.inputValue());
  await page.keyboard.press('Equal');
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(z0);
  await page.keyboard.press('Shift+ArrowRight');
  await expect(controls.getByRole('button', { name: /^Turn north back up \(the map is turned \d+°\)$/ })).toBeVisible();
  await controls.getByRole('button', { name: 'Turn the map left 15°' }).click();
  await controls.getByRole('button', { name: /^Turn north back up/ }).click();
  await expect(controls.getByRole('button', { name: 'North is up' })).toBeVisible();
  await controls.getByRole('button', { name: 'Turn the map right 15°' }).click();
  await expect(controls.getByRole('button', { name: 'Turn north back up (the map is turned 15°)' })).toBeVisible();
});

test('without WebGL the route page falls back to the simpler map and says so', async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith('webgl') ? null : (get as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof get;
  });
  await open(page);
  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Blind or low-vision people');
  await expect(page.getByText('This browser cannot draw the interactive map (no WebGL), so a simpler map is shown.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Map of the route from Dorm A to Library' })).toBeVisible();
  await expect(page.locator('svg.route-map .nav-route-verified')).toHaveCount(1);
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
  await expect(page.locator('.geo-map.route-map')).toHaveAttribute('data-sources', 'net route sel');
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

test('asks for missing choices and marks a route out of date', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Find route' }).click();
  await expect(page.getByRole('alert')).toHaveText('Choose where you start.');
  await expect(page.getByRole('alert')).toBeFocused();


  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Wheelchair users');
  await expect(page.getByText('The choices changed since this route was found')).toHaveCount(0);
  await page.getByRole('radio', { name: 'Blind or low-vision people' }).check();
  await expect(page.getByText('The choices changed since this route was found')).toBeVisible();
});

test.describe('place comboboxes', () => {
  const box = (page: Page, name: 'Start' | 'Destination') => page.getByRole('combobox', { name, exact: true });
  const list = (page: Page, name: 'Start' | 'Destination') => page.getByRole('listbox', { name, exact: true });
  const activeName = (page: Page, name: 'Start' | 'Destination') =>
    // The highlighted option's text as a screen reader names it: aria-hidden parts (icon, sub-line) left out.
    box(page, name).evaluate((el) => {
      const opt = document.getElementById(el.getAttribute('aria-activedescendant') ?? '')?.cloneNode(true) as HTMLElement | undefined;
      opt?.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
      return opt?.textContent?.trim() ?? '';
    });

  test('follows the combobox pattern: typing filters, arrows move, Enter picks, Escape closes then clears', async ({ page }) => {
    await open(page);
    const start = box(page, 'Start');
    await expect(start).toHaveAttribute('aria-autocomplete', 'list');
    await expect(start).toHaveAttribute('aria-expanded', 'false');
    await expect(list(page, 'Start')).toBeHidden();

    await start.focus();
    await page.keyboard.type('dorm');
    await expect(start).toHaveAttribute('aria-expanded', 'true');
    await expect(list(page, 'Start').getByRole('option')).toHaveText([/^Use my location/, /^Dorm A \(dorm\)/, /^Dorm B \(dorm\)/]);
    // The sub-line under each result (design B2) is its description, not part of its name.
    await expect(list(page, 'Start').getByRole('option', { name: 'Dorm A (dorm)', exact: true })).toHaveAccessibleDescription(/^Dorm · Step-free entrance/);
    await expect(list(page, 'Start').getByRole('option', { name: 'Use my location', exact: true })).toHaveAccessibleDescription("Start from where this phone's GPS puts you");
    await expect(list(page, 'Start').getByRole('group', { name: 'Dorms' })).toBeVisible();
    // The count is announced politely once typing pauses.
    await expect(page.getByRole('status').filter({ hasText: 'places match' })).toHaveText('2 places match.');

    await page.keyboard.press('ArrowDown');
    expect(await activeName(page, 'Start')).toBe('Use my location');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    expect(await activeName(page, 'Start')).toBe('Dorm B (dorm)');
    await expect(list(page, 'Start').getByRole('option', { name: 'Dorm B (dorm)' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown'); // wraps to the top
    expect(await activeName(page, 'Start')).toBe('Use my location');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(start).toHaveValue('Dorm B');
    await expect(start).toHaveAttribute('aria-expanded', 'false');
    await expect(start).toBeFocused();

    // Escape closes an open list and keeps the choice; a second Escape clears it.
    await page.keyboard.press('ArrowDown');
    await expect(start).toHaveAttribute('aria-expanded', 'true');
    await expect(list(page, 'Start').getByRole('option')).toHaveCount(8); // all 7 places and "Use my location"
    await page.keyboard.press('Escape');
    await expect(start).toHaveAttribute('aria-expanded', 'false');
    await expect(start).toHaveValue('Dorm B');
    await page.keyboard.press('Escape');
    await expect(start).toHaveValue('');
    await page.getByRole('button', { name: 'Find route' }).click();
    await expect(page.getByRole('alert')).toHaveText('Choose where you start.');
  });

  test('the clear button (design B2) empties the box, keeps focus there and reopens the list', async ({ page }) => {
    await open(page);
    await choosePlace(page, 'Destination', 'Library (library)');
    const clear = page.getByRole('button', { name: 'Clear destination' });
    await expect(clear).toBeVisible();
    await expect(clear).toHaveAttribute('tabindex', '-1'); // keyboard users clear with Escape, as the hint says
    await clear.click();
    const to = box(page, 'Destination');
    await expect(to).toHaveValue('');
    await expect(to).toBeFocused();
    await expect(to).toHaveAttribute('aria-expanded', 'true');
    await expect(clear).toBeHidden();
  });

  test('Tab leaves without picking; an exact name typed in full is taken', async ({ page }) => {
    await open(page);
    const to = box(page, 'Destination');
    await to.fill('Lib');
    await page.keyboard.press('Tab');
    await expect(to).toHaveAttribute('aria-expanded', 'false');
    await expect(to).toHaveValue('Lib');
    await to.fill('library');
    await page.keyboard.press('Tab');
    await expect(to).toHaveValue('Library');
    await choosePlace(page, 'Start', 'Dorm A (dorm)');
    await page.getByRole('button', { name: 'Find route' }).click();
    await expect(page.getByRole('heading', { name: /^Route from Dorm A to Library/ })).toBeVisible();
  });

  test('says when nothing matches, and the swap button swaps the text', async ({ page }) => {
    await open(page);
    const to = box(page, 'Destination');
    await to.fill('zzz');
    await expect(page.getByText('No places match “zzz”.')).toBeVisible();
    await expect(to).toHaveAttribute('aria-expanded', 'false'); // the destination list has no options to show
    await expect(page.getByRole('status').filter({ hasText: 'No places match.' })).toHaveCount(1);
    await choosePlace(page, 'Start', 'Dorm A (dorm)');
    await choosePlace(page, 'Destination', 'Library (library)');
    await page.getByRole('button', { name: 'Swap start and destination' }).click();
    await expect(box(page, 'Start')).toHaveValue('Library');
    await expect(to).toHaveValue('Dorm A');
  });

  test('on AUS, matches other names and kinds of place, grouped by category', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('butterflynav:site', 'aus'));
    await open(page);
    const to = box(page, 'Destination');
    await to.fill('esb');
    await expect(list(page, 'Destination').getByRole('option')).toHaveCount(1);
    await expect(list(page, 'Destination').getByRole('option')).toHaveAccessibleName('Engineering Sciences Building (teaching) Also called ESB');
    await expect(list(page, 'Destination').getByRole('option')).toHaveAccessibleDescription('Teaching · Step-free entrance not known');
    await to.fill('bus');
    // "bus" also begins "Business Administration Building": every word typed must begin a word.
    await expect(list(page, 'Destination').getByRole('group')).toHaveText([/^Teaching buildings/, /^Bus stops/]);
    await expect(list(page, 'Destination').getByRole('group', { name: 'Bus stops' }).getByRole('option')).toHaveCount(4);
    await to.fill('gate');
    await expect(list(page, 'Destination').getByRole('group')).toHaveText([/^Gates/, /^Bus stops/]);
    await to.fill('men dorm');
    await expect(list(page, 'Destination').getByRole('option')).toHaveText([/^GH Men Dorm \(dorm\)/, /^KL Men's Dorms \(dorm\)/, /^Dorm MN \(dorm\)/, /^Dorms PQ \(dorm\)/]); // whole-name matches first; MN and PQ match on their other names
    await to.fill('auditorium');
    await list(page, 'Destination').getByRole('option', { name: /^Main Building \(teaching\)/ }).click();
    await expect(to).toHaveValue('Main Building');
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious or critical axe violations with the list open (${scheme})`, async ({ page }) => {
      await useScheme(page, scheme);
      await open(page);
      await box(page, 'Start').fill('d');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await expect(box(page, 'Start')).toHaveAttribute('aria-activedescendant', /.+/);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
    });
  }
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
    const start = page.getByRole('combobox', { name: 'Start', exact: true });
    await start.click();
    // "Use my location" is the first option of the start list.
    await expect(page.getByRole('listbox', { name: 'Start' }).getByRole('option').first()).toHaveAccessibleName('Use my location');
    await page.getByRole('option', { name: 'Use my location' }).click();
    await expect(page.getByText('Location found: "Your location" is now the start.')).toBeVisible();
    await expect(start).toHaveValue(/^Your location \(about \d+ m from the nearest junction\)$/);
    await choosePlace(page, 'Destination', 'Dorm A (dorm)');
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
  await expect(page.locator('.route-card')).toContainText('Avoids 1 path you marked blocked');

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
  expect(dl.suggestedFilename()).toMatch(/^SIMULATED-alongside-user-reports-sample-\d{4}-\d\d-\d\d\.csv$/);
  expect(readFileSync((await dl.path())!, 'utf8')).toMatch(/\nUSR-001,barrier,\d{4}-\d\d-\d\d,USR,.*,narrow_or_obstruction,.*,estimated,user_report,.*parked van across the path/);

  // The block is kept on this device and used for later routes until removed.
  await page.reload();
  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Blind or low-vision people');
  await expect(page.locator('.route-card')).toContainText('Avoids 1 path you marked blocked');
  // Without the block it heads east along the A row (first test); now it goes north instead.
  await expect(page.locator('.step-list > li').first()).toContainText('Start at Dorm A. Head north');
  await page.getByRole('button', { name: 'Remove: Step 2: Turn left along the footpath for 100 m.' }).click();
  await expect(page.getByRole('region', { name: 'Paths you marked blocked' })).toHaveCount(0);
  await expect(page.getByText('The choices changed since this route was found')).toBeVisible();
});

test('a saved report shows on the map as "Your report (unverified)" and changes no route or owner figure', async ({ page }) => {
  const figures = async () => {
    await page.goto('./#/owner');
    await expect(page.locator('.stat').first()).toBeVisible();
    return page.locator('.stat').allInnerTexts();
  };
  const ownerBefore = await figures();
  await open(page);
  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Blind or low-vision people');
  const firstStep = (await page.locator('.step-list > li').first().textContent())!;
  await expect(page.locator('.gm-report')).toHaveCount(0);

  await page.getByRole('button', { name: 'Blocked here: step 2' }).click();
  const form = page.getByRole('form', { name: 'Tell the audit team about it?' });
  await form.getByLabel('What is in the way?').selectOption({ label: 'Narrow path or obstruction' });
  await form.getByRole('button', { name: 'Save report' }).click();
  await expect(page.getByText('Saved as report USR-001 on this device.')).toBeVisible();

  // On the map: a marker with its own shape, named in words, and the same words in a list.
  const marker = page.getByRole('img', { name: /^Your report \(unverified\): narrow path or obstruction, record USR-001\./ });
  await expect(marker).toHaveCount(1);
  await expect(marker.locator('path')).toHaveAttribute('d', /^M(?:[-\d.]+ [-\d.]+L){5}[-\d.]+ [-\d.]+Z$/); // six corners: no barrier shape has six
  await expect(page.getByRole('region', { name: 'Your saved reports (1)' })).toContainText('USR-001: Narrow path or obstruction');
  await page.locator('.map-key-panel > summary').click();
  await expect(page.locator('.map-key-panel')).toContainText('Your report (unverified): saved on this device only');

  // Remove the block: the route is the original one, with the report still drawn; the owner figures are unchanged.
  await page.getByRole('button', { name: /^Remove: Step 2/ }).click();
  await page.getByRole('button', { name: 'Find route' }).click();
  expect(await page.locator('.step-list > li').first().textContent()).toBe(firstStep);
  await expect(marker).toHaveCount(1);
  expect(await figures()).toEqual(ownerBefore);
  await page.goBack();
  await open(page);
  await find(page, 'Dorm A (dorm)', 'Library (library)', 'Blind or low-vision people');
  await expect(marker).toHaveCount(1); // kept on this device across a reload of the page
});

for (const scheme of ['light', 'dark'] as const)
  test(`no serious or critical axe violations with a saved report on the map (${scheme})`, async ({ page }) => {
    await useScheme(page, scheme);
    await open(page);
    await find(page, 'Dorm A (dorm)', 'Library (library)', 'Blind or low-vision people');
    await page.getByRole('button', { name: 'Blocked here: step 2' }).click();
    await page.getByLabel('What is in the way?').selectOption({ label: 'Narrow path or obstruction' });
    await page.getByRole('button', { name: 'Save report' }).click();
    await expect(page.locator('.gm-report')).toHaveCount(1);
    await page.locator('.map-key-panel > summary').click();
    const r = await new AxeBuilder({ page }).analyze();
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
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
    await useScheme(page, scheme);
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
