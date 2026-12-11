import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { mapModel } from '../../src/core/dashboard';
import { navigate } from '../../src/core/directions';
import { mapProjection, project, routeLine } from '../../src/core/live-nav';
import { buildMetricsContext } from '../../src/core/metrics';
import type { SitePack } from '../../src/core/schema';
import { choosePlace } from './places';
import { useScheme } from './theme';

// Live navigation on the bundled simulated sample. Step advance and off-route detection
// themselves are pinned in tests/core/live-nav.test.ts; these tests check the page around them:
// the simulated walk, GPS fixes, the automatic reroute and the optional satellite imagery.

const TILE = /^https:\/\/ibasemaps-api\.arcgis\.com\/arcgis\/rest\/services\/World_Imagery\/MapServer\/tile\/\d+\/\d+\/\d+\?token=/;
// A 1 × 1 grey PNG standing in for a satellite tile, so no test depends on Esri's server.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==', 'base64');

test.beforeEach(async ({ page }) => {
  // Reduced motion: the dot jumps once a tick, so the fake clock's long walks do not draw every
  // frame. The smooth drawing has its own tests below.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    if (!localStorage.getItem('butterflynav:site')) localStorage.setItem('butterflynav:site', 'sample');
  });
});

async function route(page: Page, who: 'Wheelchair users' | 'Blind or low-vision people' = 'Blind or low-vision people') {
  await page.goto('./#/nav');
  await choosePlace(page, 'Start', 'Dorm A (dorm)');
  await choosePlace(page, 'Destination', 'Library (library)');
  await page.getByRole('radio', { name: who }).check();
  await page.getByRole('button', { name: 'Find route' }).click();
}

const banner = (page: Page) => page.getByRole('region', { name: 'Live navigation' });
/** The simulation's speed and "wrong turn" sit in the bottom bar's "More" panel. */
const openMore = (page: Page) => banner(page).locator('.live-more > summary').click();

test('a simulated walk moves the steps on by itself, labelled SIMULATED, and arrives', async ({ page }) => {
  test.slow(); // the fake clock runs about 12,000 animation frames; the full suite loads the machine
  await page.clock.install();
  await route(page);
  await page.getByRole('button', { name: 'Start navigation' }).click();
  await expect(page.getByRole('heading', { name: 'Live navigation' })).toBeFocused();
  await expect(page.getByText('It is a decision aid, not a guide for travelling alone')).toBeVisible();
  await page.getByLabel('Simulate walk (SIMULATED)').check();
  await page.getByRole('button', { name: 'Begin simulated walk' }).click();

  const b = banner(page);
  await expect(b).toContainText('SIMULATED walk: the position is not a real GPS fix');
  await expect(b.locator('.turn-eyebrow')).toHaveText('Step 1 of 4 · 400 m to go');
  // The first step runs 200 m east; the next turn is announced with its distance.
  await expect(b.locator('.live-distance')).toHaveText('In 200 m');
  await expect(page.getByRole('region', { name: /^Live map of the route to Library, following the simulated position/ })).toBeVisible();
  await expect(page.locator('.live-map .gm-me')).toHaveCount(1);

  // 1 m/s: after 100 s it is halfway along step 1; after 195 s it is within 8 m of step 2.
  await page.clock.runFor(100_000);
  await expect(b.locator('.live-distance')).toHaveText('In 100 m');
  await expect(b.locator('.turn-eyebrow')).toContainText('Step 1 of 4');
  await page.clock.runFor(95_000);
  await expect(b.locator('.turn-eyebrow')).toContainText('Step 2 of 4');
  await expect(page.getByRole('button', { name: 'Highlight step 2 on the map' })).toHaveAttribute('aria-pressed', 'true');
  await expect(b.locator('[aria-live]')).toContainText('Step 2 of 4.');

  await openMore(page);
  await b.getByLabel('Speed').selectOption({ label: '20× walking speed' });
  await page.clock.runFor(15_000);
  // Arrival, as in the design's B6: focus moves to "You've arrived", with the entrance and what to do next.
  await expect(b.getByRole('heading', { name: 'You’ve arrived' })).toBeFocused();
  await expect(b).toContainText('You have arrived at Library.');
  await expect(b.getByRole('heading', { name: 'Was the entrance accessible?' })).toBeVisible();
  await expect(b.getByRole('link', { name: 'Report an issue' })).toHaveAttribute('href', '#/audit');

  await b.getByRole('button', { name: 'Done' }).click();
  await expect(banner(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start navigation' })).toBeFocused();
  await expect(page.getByRole('region', { name: /^Map of the route from Dorm A to Library/ })).toBeVisible();
});

test('"Simulate a wrong turn" leaves the route and a new route is found from there', async ({ page }) => {
  await page.clock.install();
  await route(page);
  await page.getByRole('button', { name: 'Start navigation' }).click();
  await page.getByLabel('Simulate walk (SIMULATED)').check();
  await page.getByRole('button', { name: 'Begin simulated walk' }).click();
  await page.clock.runFor(60_000);
  await openMore(page);
  await banner(page).getByRole('button', { name: 'Simulate a wrong turn' }).click();
  await page.clock.runFor(3_000);
  await expect(banner(page)).toContainText('New route from your position (once)');
  await expect(page.locator('.step-list > li').first()).toContainText('your position');
});

// GPS: a stand-in for navigator.geolocation that the test feeds fixes to.
test.describe('with GPS', () => {
  const pack = JSON.parse(readFileSync('data/sites/sample/pack.json', 'utf8')) as SitePack;
  const ctx = buildMetricsContext({ ...pack, config: pack.profiles, bbox: pack.meta.bbox });
  const nav = navigate(ctx, { kind: 'place', placeId: 'dorm-a' }, { kind: 'place', placeId: 'library' }, {
    profile: 'blv',
    unknownMode: 'penalty',
    detourRatio: pack.profiles.thresholds.detourRatio.value,
  });
  const model = mapModel(pack);
  const line = routeLine(nav, model);
  const proj = mapProjection(pack.meta.projection);
  const nodeById = new Map(pack.nodes.map((n) => [n.id, n]));
  const start = nodeById.get(nav.route!.nodeIds[0]!)!;
  // A junction on another path, clearly off the route (35 to 200 m from it), nearest the start.
  const off = pack.nodes
    .map((n) => ({ n, xy: proj.toXY(n.lat, n.lon) }))
    .map((c) => ({ ...c, offset: project(line, c.xy).offsetM }))
    .filter((c) => c.offset > 35 && c.offset < 200)
    .sort((a, b) => Math.hypot(...a.xy) - Math.hypot(...b.xy))[0]!.n;

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      let cb: PositionCallback | null = null;
      const geo = {
        watchPosition: (s: PositionCallback) => ((cb = s), 1),
        clearWatch: () => (cb = null),
        getCurrentPosition: () => {},
      };
      Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true });
      (window as unknown as { fix: (lat: number, lon: number, acc: number) => void }).fix = (lat, lon, acc) =>
        cb?.({
          coords: { latitude: lat, longitude: lon, accuracy: acc, heading: null, speed: null, altitude: null, altitudeAccuracy: null },
          timestamp: Date.now(),
        } as unknown as GeolocationPosition);
    });
  });
  const fix = (page: Page, lat: number, lon: number, acc = 5) =>
    page.evaluate(([a, b, c]) => (window as unknown as { fix: (lat: number, lon: number, acc: number) => void }).fix(a!, b!, c!), [lat, lon, acc]);

  test('follows GPS fixes, ignores weak ones, and reroutes after two fixes more than 20 m off', async ({ page }) => {
    await route(page);
    await page.getByRole('button', { name: 'Start navigation' }).click();
    await page.getByRole('button', { name: 'Begin', exact: true }).click();
    await expect(banner(page).locator('.turn-eyebrow')).toContainText('waiting for GPS');
    await expect(banner(page)).not.toContainText('SIMULATED');

    await fix(page, start.lat, start.lon);
    await expect(banner(page).locator('.turn-eyebrow')).toHaveText('Step 1 of 4 · 400 m to go');
    await expect(page.getByRole('region', { name: /following your position/ })).toBeVisible();

    // Two weak fixes (60 m accuracy) far off the route: shown as weak, no reroute.
    await fix(page, off.lat, off.lon, 60);
    await fix(page, off.lat, off.lon, 60);
    await expect(banner(page)).toContainText('The GPS signal is weak (accurate to about 60 m)');
    await expect(banner(page)).not.toContainText('New route');

    // One good fix off the route is not enough; the second one in a row reroutes.
    await fix(page, off.lat, off.lon);
    await expect(banner(page)).not.toContainText('New route');
    await fix(page, off.lat, off.lon);
    await expect(banner(page)).toContainText('New route from your position (once)');
    await expect(banner(page).locator('[aria-live]')).toContainText('New route from your position.');
    await expect(page.locator('.step-list > li').first()).toContainText('your position');
    await expect(banner(page).locator('.turn-eyebrow')).toContainText('Step 1 of');
  });

  test('a real GPS reroute is kept when navigation ends, and the Start field says "My location"', async ({ page }) => {
    await route(page);
    await page.getByRole('button', { name: 'Start navigation' }).click();
    await page.getByRole('button', { name: 'Begin', exact: true }).click();
    await fix(page, start.lat, start.lon);
    await expect(banner(page).locator('.turn-eyebrow')).toContainText('Step 1 of');
    await fix(page, off.lat, off.lon);
    await fix(page, off.lat, off.lon);
    await expect(banner(page)).toContainText('New route from your position (once)');
    await banner(page).getByRole('button', { name: 'End navigation' }).click();

    // The route on show started at the person's real position, so the form now says so.
    await expect(page.getByRole('combobox', { name: 'Start', exact: true })).toHaveValue(/^My location \(about \d+ m from the nearest junction\)/);
    await expect(page.getByRole('heading', { name: /^Route from your position to Library/ })).toBeVisible();
    await expect(page.locator('.step-list > li').first()).toContainText('Start at your position');
    await expect(page.getByText('The choices changed since this route was found')).toHaveCount(0);
  });
});

test.describe('follow mode on the live map', () => {
  test.use({ geolocation: { latitude: 0.00001, longitude: 0.00001 }, permissions: ['geolocation'] });
  test('dragging the map stops following; "Recenter and follow" starts again', async ({ page }) => {
    await page.clock.install();
    await route(page);
    await page.getByRole('button', { name: 'Start navigation' }).click();
    await page.getByLabel('Simulate walk (SIMULATED)').check();
    await page.getByRole('button', { name: 'Begin simulated walk' }).click();
    const recenter = page.getByRole('button', { name: 'Recenter and follow' });
    await expect(recenter).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.follow-state')).toHaveText('Following the simulated position. Drag the map to look around.');
    await expect(page.locator('.live-map')).toHaveAttribute('data-ready', 'true');

    await page.locator('.live-map canvas').scrollIntoViewIfNeeded();
  const box = (await page.locator('.live-map canvas').boundingBox())!;
    await page.mouse.move(box.x + box.width / 3, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(box.x + box.width / 3 - i * 15, box.y + box.height / 2 + i * 10);
      await page.clock.runFor(20);
    }
    await page.mouse.up();
    await expect(page.locator('.follow-state')).toHaveText('Moved by hand. Recenter to follow again.');
    await expect(recenter).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('region', { name: /^Live map of the route to Library, moved by hand/ })).toBeVisible();

    // The walk goes on; the map stays where it was put until Recenter.
    await page.clock.runFor(10_000);
    await expect(page.locator('.follow-state')).toHaveText('Moved by hand. Recenter to follow again.');
    await recenter.click();
    await expect(recenter).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('region', { name: /^Live map of the route to Library, following the simulated position/ })).toBeVisible();

    await page.getByRole('button', { name: 'Show whole route' }).click();
    await expect(page.locator('.follow-state')).toHaveText('Showing the whole route. Recenter to follow again.');
  });
});

test.describe('satellite imagery', () => {
  test('is off by default; when on, tiles load behind the route with the Esri credit', async ({ page }) => {
    const tiles: string[] = [];
    await page.route(TILE, (r) => {
      tiles.push(r.request().url());
      return r.fulfill({ contentType: 'image/png', body: PNG });
    });
    await route(page);
    const geo = page.locator('.geo-map.route-map');
    await expect(geo).toHaveAttribute('data-ready', 'true');
    await expect(geo).not.toHaveAttribute('data-layers', /imagery/);
    expect(tiles).toEqual([]);

    await page.getByLabel('Satellite imagery').check();
    await expect(geo).toHaveClass(/on-imagery/);
    // Imagery at the bottom; the dark halo, light casing and the three route patterns on top.
    await expect(geo).toHaveAttribute('data-layers', 'imagery net step-selected route-halo route-casing route-verified route-estimated route-unknown');
    await expect(page.locator('.imagery-credit')).toHaveText('Imagery: Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community');
    await expect(page.locator('.offline-line')).toContainText('map tiles for the area shown are downloaded from Esri');
    await expect.poll(() => tiles.length).toBeGreaterThan(0);
    // The build's key (a stand-in set in playwright.config.ts) goes with every tile request.
    expect(tiles.every((u) => u.endsWith('?token=e2e-test-key'))).toBe(true);
  });

  test('offline: falls back to the plain map and says why, with no errors', async ({ page, context }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const tiles: string[] = [];
    await page.route(TILE, (r) => (tiles.push(r.request().url()), r.abort()));
    await route(page);
    await context.setOffline(true);
    await page.getByLabel('Satellite imagery').check();
    await expect(page.getByText('Satellite imagery needs an internet connection. Showing the map without it.')).toBeVisible();
    await expect(page.locator('.geo-map')).not.toHaveAttribute('data-layers', /imagery/);
    await expect(page.locator('.imagery-credit')).toHaveCount(0);
    await expect(page.locator('.geo-map')).toHaveAttribute('data-sources', 'net route');
    expect(tiles).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('a tile that fails to load hides the layer and says so', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(TILE, (r) => r.fulfill({ status: 503, body: '' }));
    await route(page);
    await page.getByLabel('Satellite imagery').check();
    await expect(page.getByText('Satellite imagery could not be loaded. Showing the map without it.')).toBeVisible();
    await expect(page.locator('.geo-map')).not.toHaveAttribute('data-layers', /imagery/);
    expect(errors).toEqual([]);
  });
});

// The Screen Wake Lock API, replaced by a stand-in that records requests and releases.
async function fakeWakeLock(page: Page, supported = true) {
  await page.addInitScript((ok) => {
    const log: string[] = [];
    (window as unknown as { wakeLog: string[] }).wakeLog = log;
    const wakeLock = ok
      ? {
          request: async (type: string) => {
            log.push(`request ${type}`);
            const s = new EventTarget() as EventTarget & { released: boolean; type: string; release: () => Promise<void> };
            s.released = false;
            s.type = type;
            s.release = async () => {
              s.released = true;
              log.push('release');
              s.dispatchEvent(new Event('release'));
            };
            return s;
          },
        }
      : undefined;
    Object.defineProperty(navigator, 'wakeLock', { value: wakeLock, configurable: true });
  }, supported);
}
const wakeLog = (page: Page) => page.evaluate(() => (window as unknown as { wakeLog: string[] }).wakeLog);

test('keeps the screen on while navigating, and lets it sleep after "End navigation"', async ({ page }) => {
  await fakeWakeLock(page);
  await page.clock.install();
  await route(page);
  await page.getByRole('button', { name: 'Start navigation' }).click();
  await page.getByLabel('Simulate walk (SIMULATED)').check();
  await page.getByRole('button', { name: 'Begin simulated walk' }).click();
  await expect(banner(page)).toContainText('The screen stays on while navigating.');
  expect(await wakeLog(page)).toEqual(['request screen']);
  await banner(page).getByRole('button', { name: 'End navigation' }).click();
  await expect.poll(() => wakeLog(page)).toEqual(['request screen', 'release']);
});

test('releases the screen on arrival', async ({ page }) => {
  await fakeWakeLock(page);
  await page.clock.install();
  await route(page);
  await page.getByRole('button', { name: 'Start navigation' }).click();
  await page.getByLabel('Simulate walk (SIMULATED)').check();
  await page.getByRole('button', { name: 'Begin simulated walk' }).click();
  await openMore(page);
  await banner(page).getByLabel('Speed').selectOption({ label: '20× walking speed' });
  await page.clock.runFor(25_000);
  await expect(banner(page).getByRole('heading', { name: 'You’ve arrived' })).toBeVisible();
  await expect.poll(() => wakeLog(page)).toEqual(['request screen', 'release']);
});

test('says so when the browser cannot keep the screen on', async ({ page }) => {
  await fakeWakeLock(page, false);
  await page.clock.install();
  await route(page);
  await page.getByRole('button', { name: 'Start navigation' }).click();
  await page.getByLabel('Simulate walk (SIMULATED)').check();
  await page.getByRole('button', { name: 'Begin simulated walk' }).click();
  await expect(banner(page)).toContainText('This browser cannot keep the screen on, so it may lock while you walk.');
});

for (const scheme of ['light', 'dark'] as const) {
  test(`no serious or critical axe violations during live navigation over imagery (${scheme})`, async ({ page }) => {
    await page.route(TILE, (r) => r.fulfill({ contentType: 'image/png', body: PNG }));
    await page.clock.install();
    await useScheme(page, scheme);
    await route(page);
    await page.getByRole('button', { name: 'Start navigation' }).click();
    let results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    let serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);

    await page.getByLabel('Simulate walk (SIMULATED)').check();
    await page.getByRole('button', { name: 'Begin simulated walk' }).click();
    await page.getByLabel('Satellite imagery').check();
    await page.clock.runFor(30_000);
    await expect(page.locator('.live-map')).toHaveAttribute('data-layers', /^imagery /);
    results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
  });
}

test.describe('smooth drawing of the simulated walk', () => {
  /** The distinct places the dot was drawn in over 700 ms of real time (less than one tick). */
  const places = (page: Page) =>
    page.evaluate(
      () =>
        new Promise<number>((done) => {
          const seen = new Set<string>();
          const end = performance.now() + 700;
          const look = () => {
            seen.add(document.querySelector<HTMLElement>('.live-map .gm-me')?.dataset['at'] ?? '');
            if (performance.now() < end) requestAnimationFrame(look);
            else done(seen.size);
          };
          look();
        }),
    );
  async function walk(page: Page) {
    await route(page);
    await page.getByRole('button', { name: 'Start navigation' }).click();
    await page.getByLabel('Simulate walk (SIMULATED)').check();
    await page.getByRole('button', { name: 'Begin simulated walk' }).click();
    await expect(page.locator('.live-map .gm-me')).toHaveAttribute('data-at', /,/);
    await openMore(page);
    await banner(page).getByLabel('Speed').selectOption({ label: '5× walking speed' });
  }

  test('the dot moves between ticks', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await walk(page);
    expect(await places(page)).toBeGreaterThan(4);
  });

  test('the camera following every frame does not swallow a zoom or a drag', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await walk(page);
    await banner(page).locator('.live-more > summary').click(); // close "More"
    const zoom = page.getByRole('slider', { name: 'Zoom level' });
    const before = Number(await zoom.inputValue());
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await expect(zoom).toHaveValue(String(before - 1));
    await expect(page.locator('.follow-state')).toContainText('Following');

    const box = (await page.locator('.live-map canvas').boundingBox())!;
    const [x, y] = [box.x + box.width * 0.5, box.y + box.height * 0.5];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(200); // frames pass between the press and the first movement
    await page.mouse.move(x + 90, y + 50, { steps: 8 });
    await page.mouse.up();
    await expect(page.locator('.follow-state')).toHaveText('Moved by hand. Recenter to follow again.');
  });

  test('with reduced motion it only jumps once a tick', async ({ page }) => {
    await walk(page);
    expect(await places(page)).toBeLessThanOrEqual(2);
  });
});

test('ending a simulated walk with wrong turns restores the planned route and fits the map to it', async ({ page }) => {
  await page.clock.install();
  await route(page);
  const planned = (await page.locator('.step-list > li').first().textContent())!;
  const plannedSteps = await page.locator('.step-list > li').count();
  await page.getByRole('button', { name: 'Start navigation' }).click();
  await page.getByLabel('Simulate walk (SIMULATED)').check();
  await page.getByRole('button', { name: 'Begin simulated walk' }).click();
  await page.clock.runFor(60_000);
  await openMore(page);
  await banner(page).getByRole('button', { name: 'Simulate a wrong turn' }).click();
  await page.clock.runFor(3_000);
  await expect(banner(page)).toContainText('New route from your position (once)');
  // Inside the session the route on show is the reroute.
  await expect(page.locator('.step-list > li').first()).toContainText('your position');

  await banner(page).getByRole('button', { name: 'End navigation' }).click();
  await expect(banner(page)).toHaveCount(0);
  // The form and the route match again: the original plan, with nothing from the simulation.
  await expect(page.getByRole('combobox', { name: 'Start', exact: true })).toHaveValue('Dorm A');
  await expect(page.getByRole('heading', { name: 'Route from Dorm A to Library, for blind or low-vision people' })).toBeVisible();
  expect(await page.locator('.step-list > li').first().textContent()).toBe(planned);
  await expect(page.locator('.step-list > li')).toHaveCount(plannedSteps);
  await expect(page.locator('.nav-result')).not.toContainText('your position');
  await expect(page.getByText('The choices changed since this route was found')).toHaveCount(0);

  // The map is fitted to the whole planned route: both ends are on it, inside the canvas.
  const map = page.locator('.geo-map.route-map');
  await expect(map).toHaveAttribute('data-ready', 'true');
  await expect(map.locator('.gm-end-pill')).toHaveText(['Start: Dorm A', 'End: Library']);
  const canvas = (await map.locator('canvas').boundingBox())!;
  for (const dot of await map.locator('.gm-end-dot').all()) {
    const b = (await dot.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(canvas.x);
    expect(b.y).toBeGreaterThanOrEqual(canvas.y);
    expect(b.x + b.width).toBeLessThanOrEqual(canvas.x + canvas.width);
    expect(b.y + b.height).toBeLessThanOrEqual(canvas.y + canvas.height);
  }
  // A second walk from the restored plan starts from Dorm A, not from the old reroute.
  await page.getByRole('button', { name: 'Start navigation' }).click();
  await page.getByLabel('Simulate walk (SIMULATED)').check();
  await page.getByRole('button', { name: 'Begin simulated walk' }).click();
  await expect(banner(page).locator('.turn-eyebrow')).toHaveText('Step 1 of 4 · 400 m to go');
});
