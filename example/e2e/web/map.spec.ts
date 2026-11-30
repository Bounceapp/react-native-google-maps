import { expect, test, type Page } from '@playwright/test';

const status = (page: Page) => page.getByTestId('status');
const marker = (page: Page, name: string) => page.locator(`gmp-advanced-marker[title="${name}"]`);

async function openMap(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await page.getByTestId('open-map').click();
  await expect(status(page)).toContainText('status:ready markers:300', { timeout: 30_000 });
  return errors;
}

test('renders the map with 300 markers and no errors', async ({ page }) => {
  const errors = await openMap(page);
  await expect(page.locator('gmp-advanced-marker')).toHaveCount(300);
  await expect(marker(page, 'Store 0')).toBeAttached();
  await expect(status(page)).toContainText('event:idle:12.0:api');
  expect(errors).toEqual([]);
});

test('marker press focuses, second press opens the store, back keeps the map', async ({ page }) => {
  await openMap(page);
  // Markers overlap; clicking at the marker's position hits whichever is on top, like a user would.
  await marker(page, 'Store 7').click({ force: true });
  await expect(status(page)).toContainText(/focused:s\d+ event:marker:s\d+/);
  const focused = (await status(page).textContent())!.match(/focused:(s\d+)/)![1];

  // Wait for the focused icon (40px), and past the JS API's double-click window: a second click
  // within it is swallowed as a double-click (zoom), not reported as a marker click.
  await expect(marker(page, `Store ${focused.slice(1)}`).locator('img')).toHaveAttribute(
    'width',
    '40'
  );
  await page.waitForTimeout(400);
  await marker(page, `Store ${focused.slice(1)}`).click({ force: true });
  await expect(page.getByTestId('store-title')).toHaveText(`Store ${focused}`);

  await page.getByTestId('back').click();
  await expect(status(page)).toContainText('status:ready markers:300');
  await expect(page.locator('gmp-advanced-marker')).toHaveCount(300);
});

test('camera commands move the map and report idle', async ({ page }) => {
  await openMap(page);
  await page.getByTestId('zoom-in').click();
  await expect(status(page)).toContainText('event:idle:13.0:api');
  await page.getByTestId('fit').click();
  await expect(status(page)).toContainText(/event:idle:1[0-2]\.\d:api/);
  // An awaited animation resolves once the camera is where it went.
  await page.getByTestId('settle').click();
  await expect(status(page)).toContainText('settled:ok');
});

test('user gestures are reported as gestures', async ({ page }) => {
  await openMap(page);
  const map = page.getByTestId('map');
  const box = (await map.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 80, box.y + 140, { steps: 8 });
  await page.mouse.up();
  await expect(status(page)).toContainText(/event:idle:12\.0:gesture/);
});

test('hovering a marker reports it, and leaving it reports null', async ({ page }) => {
  await openMap(page);
  // The click that opened the map left the mouse where a marker may now be.
  await status(page).hover();
  await expect(status(page)).toContainText('hover:-');
  // Markers overlap, so the one reported is whichever is on top under the mouse.
  await marker(page, 'Store 7').hover({ force: true });
  await expect(status(page)).toContainText(/hover:s\d+/);

  await status(page).hover();
  await expect(status(page)).toContainText('hover:-');
});

test('marker and polyline updates apply without losing markers', async ({ page }) => {
  await openMap(page);
  for (let i = 0; i < 5; i++) await page.getByTestId('shuffle').click();
  await page.getByTestId('route').click();
  await expect(page.getByText('Hide route')).toBeVisible();
  await page.getByTestId('route').click();
  await expect(status(page)).toContainText('markers:300');
  await expect(page.locator('gmp-advanced-marker')).toHaveCount(300);
});

test('store open/back loop keeps exactly one set of markers', async ({ page }) => {
  await openMap(page);
  for (let i = 0; i < 15; i++) {
    await page.getByTestId('open-focused').click();
    await expect(page.getByTestId('store-title')).toBeVisible();
    await page.getByTestId('back').click();
    await expect(status(page)).toContainText('status:ready markers:300');
  }
  // The map screen stays mounted under the store screen, so nothing may be duplicated.
  await expect(page.locator('gmp-advanced-marker')).toHaveCount(300);
});

test('polygons and circles render and let taps through to the map', async ({ page }) => {
  const errors = await openMap(page);
  await page.getByTestId('areas').click();
  await expect(status(page)).toContainText('shapes:2');

  await marker(page, 'Store 7').click({ force: true });
  await expect(status(page)).toContainText(/focused:s\d+/);
  // Shapes aren't clickable, so a click on the polygon is a map press, which clears the focus.
  const { x, y } = await pixelOf(page, AREA_POINT);
  await page.waitForTimeout(400);
  await page.mouse.click(x, y);
  await expect(status(page)).toContainText('focused:- event:press');

  await page.getByTestId('areas').click();
  await expect(status(page)).toContainText('shapes:0');
  expect(errors).toEqual([]);
});

test('map type switches without errors', async ({ page }) => {
  const errors = await openMap(page);
  for (const type of ['satellite', 'hybrid', 'terrain', 'normal']) {
    await page.getByTestId('map-type').click();
    await expect(status(page)).toContainText(`type:${type}`);
  }
  await expect(page.locator('gmp-advanced-marker')).toHaveCount(300);
  expect(errors).toEqual([]);
});

// Maps JS has no compass and no 3D-building toggle: the props are accepted and change nothing.
test('buildingsEnabled and compassEnabled are accepted without errors', async ({ page }) => {
  const errors = await openMap(page);
  await page.getByTestId('rotate').click();
  await page.getByTestId('map-ui').click();
  await expect(status(page)).toContainText('ui:lean');
  await page.getByTestId('map-ui').click();
  await expect(status(page)).toContainText('ui:full');
  await expect(page.locator('gmp-advanced-marker')).toHaveCount(300);
  expect(errors).toEqual([]);
});

// Inside the example's service area (AREA in src/helpers/stores.ts), not in its hole.
const AREA_POINT = { latitude: 38.79, longitude: -9.18 };
const CENTER = { latitude: 38.7223, longitude: -9.1393 };
/** The bottom of the map's `padding` prop in MapScreen; the other sides are 0. */
const PADDING_BOTTOM = 240;

/**
 * Page pixel of a coordinate at the example's initial camera: zoom 12, CENTER in the middle of
 * the map minus its `padding`.
 */
async function pixelOf(page: Page, c: { latitude: number; longitude: number }) {
  const box = (await page.getByTestId('map').boundingBox())!;
  const world = 256 * 2 ** 12;
  const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  return {
    x: box.x + box.width / 2 + ((c.longitude - CENTER.longitude) / 360) * world,
    y:
      box.y +
      (box.height - PADDING_BOTTOM) / 2 -
      ((mercatorY(c.latitude) - mercatorY(CENTER.latitude)) / (2 * Math.PI)) * world,
  };
}

test('zoom controls sit top right', async ({ page }) => {
  await openMap(page);
  const map = (await page.getByTestId('map').boundingBox())!;
  const zoomIn = (await page.locator('button[aria-label="Zoom in"]').boundingBox())!;
  expect(zoomIn.x).toBeGreaterThan(map.x + map.width / 2);
  expect(zoomIn.y).toBeLessThan(map.y + map.height / 2);
});

test('the focused marker hides what it overlaps', async ({ page }) => {
  await openMap(page);
  const collision = (name: string) =>
    marker(page, name).evaluate(
      (m) => (m as HTMLElement & { collisionBehavior?: string }).collisionBehavior
    );
  expect(await collision('Store 7')).toBe('REQUIRED');

  await marker(page, 'Store 7').click({ force: true });
  await expect(status(page)).toContainText(/focused:s\d+/);
  const focused = (await status(page).textContent())!.match(/focused:s(\d+)/)![1];
  await expect.poll(() => collision(`Store ${focused}`)).toBe('REQUIRED_AND_HIDES_OPTIONAL');
});

test('iconView markers render as DOM, take clicks and redraw when their tree changes', async ({
  page,
}) => {
  const errors = await openMap(page);
  await page.getByTestId('labels').click();
  const label = marker(page, 'Label 5 min walk');
  await expect(label).toContainText('5 min walk');
  // The drawn view sizes the marker: the label is wider than it is tall.
  const box = (await label.locator('div').first().boundingBox())!;
  expect(box.width).toBeGreaterThan(box.height);

  await marker(page, 'Ring').click({ force: true });
  await expect(status(page)).toContainText('event:marker:ring');

  await page.getByTestId('labels').click();
  await expect(marker(page, 'Label 12 min drive')).toContainText('12 min drive');
  await expect(marker(page, 'Label 5 min walk')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('fading markers stay until the fade ends, let clicks through, and come back when re-added', async ({
  page,
}) => {
  const errors = await openMap(page);
  await page.getByTestId('fade').click();
  await page.getByTestId('labels').click();
  await expect(marker(page, 'Ring')).toBeAttached();
  // Slow every animation down 10x (the 150 ms fade takes 1.5 s), so the steps below land inside it.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.1 });

  // walk → drive redraws the label; drive → none removes both markers, which fade out.
  await page.getByTestId('labels').click();
  await page.getByTestId('labels').click();
  await expect(status(page)).toContainText('markers:300');
  await expect(marker(page, 'Ring')).toBeAttached();
  await marker(page, 'Ring').click({ force: true });
  await expect(status(page)).toContainText('event:press');

  // none → walk adds both ids back mid-fade: they stay, well past the fade's end.
  await page.getByTestId('labels').click();
  await expect(status(page)).toContainText('markers:302');
  await page.waitForTimeout(2000);
  await expect(marker(page, 'Ring')).toBeAttached();
  await marker(page, 'Ring').click({ force: true });
  await expect(status(page)).toContainText('event:marker:ring');

  // Removed and left alone, they go once the fade ends.
  await page.getByTestId('labels').click();
  await page.getByTestId('labels').click();
  await expect(marker(page, 'Ring')).toHaveCount(0, { timeout: 5000 });
  await expect(marker(page, 'Label 12 min drive')).toHaveCount(0);
  expect(errors).toEqual([]);
});
