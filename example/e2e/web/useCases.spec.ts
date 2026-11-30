import { expect, test, type Page } from '@playwright/test';

const status = (page: Page) => page.getByTestId('status');
const title = (page: Page) => page.getByTestId('card-title');
const marker = (page: Page, name: string) => page.locator(`gmp-advanced-marker[title="${name}"]`);

async function open(page: Page, button: string, ready: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await page.getByTestId(button).click();
  await expect(status(page)).toContainText(ready, { timeout: 30_000 });
  return errors;
}

/** A drag to the left, from the top third of the map, where no screen puts a marker. */
async function drag(page: Page) {
  const box = (await page.getByTestId('map').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 80, box.y + 140, { steps: 8 });
  await page.mouse.up();
}

test('store locator: a pin is selected, its card opens the store, a map click clears it', async ({
  page,
}) => {
  const errors = await open(page, 'open-store-locator', 'status:ready markers:300 selected:-');
  await expect(page.locator('gmp-advanced-marker')).toHaveCount(300);
  await expect(title(page)).toHaveText('300 stores nearby');

  // Pins overlap; a click at the pin's position selects whichever is on top, like a user's would.
  await marker(page, 'Store 7').click({ force: true });
  await expect(status(page)).toContainText(/selected:s\d+/);
  const selected = (await status(page).textContent())!.match(/selected:s(\d+)/)![1];
  await expect(title(page)).toHaveText(`Store ${selected}`);
  // The selected pin is drawn over its neighbours.
  await expect
    .poll(() =>
      marker(page, `Store ${selected}`).evaluate(
        (m) => (m as HTMLElement & { zIndex?: number }).zIndex
      )
    )
    .toBe(200);

  await page.getByTestId('store-card').click();
  await expect(page.getByTestId('store-title')).toHaveText(`Store s${selected}`);
  await page.getByTestId('back').click();
  await expect(status(page)).toContainText(`markers:300 selected:s${selected}`);

  // The stores are all around the middle of the map: its top edge is empty.
  const box = (await page.getByTestId('map').boundingBox())!;
  // Past the JS API's double-click window, which started with the pin's click: the card and back
  // button aren't on the map, so the round trip to the store can be quicker than it.
  await page.waitForTimeout(400);
  await page.mouse.click(box.x + box.width / 2, box.y + 40);
  await expect(status(page)).toContainText('selected:-');
  await expect(page.locator('gmp-advanced-marker')).toHaveCount(300);
  expect(errors).toEqual([]);
});

test('pickup points: the selected point gets a distance label, which follows the selection', async ({
  page,
}) => {
  const errors = await open(page, 'open-pickup-points', 'status:ready markers:11 selected:-');
  await marker(page, 'Hotel Central').click({ force: true });
  await expect(status(page)).toContainText('markers:12 selected:p4');
  await expect(title(page)).toHaveText('Hotel Central');
  await expect(marker(page, 'Hotel Central, 5 min walk')).toContainText('5 min walk');

  // Past the JS API's double-click window, in which a second click isn't reported as a click.
  await page.waitForTimeout(400);
  await marker(page, 'Bakery').click({ force: true });
  await expect(status(page)).toContainText('markers:12 selected:p7');
  await expect(marker(page, 'Bakery, 11 min walk')).toContainText('11 min walk');
  // The first label fades out, then it is gone.
  await expect(marker(page, 'Hotel Central, 5 min walk')).toHaveCount(0, { timeout: 5000 });

  // The search location's pin isn't tappable: a click on it is a click on the map.
  await page.waitForTimeout(400);
  await marker(page, 'Search location').click({ force: true });
  await expect(status(page)).toContainText('markers:11 selected:-');
  await expect(marker(page, 'Bakery, 11 min walk')).toHaveCount(0, { timeout: 5000 });
  expect(errors).toEqual([]);
});

test('address picker: a drag lifts the pin and sets the centre, a spot moves the camera onto it', async ({
  page,
}) => {
  const errors = await open(
    page,
    'open-address-picker',
    'status:ready pin:down center:38.7223,-9.1393 spot:- lifts:0'
  );
  await drag(page);
  await expect(status(page)).toContainText(/pin:down center:\S+ spot:- lifts:1/);
  await expect(status(page)).not.toContainText('center:38.7223,-9.1393');
  await expect(title(page)).toHaveText(/^38\.\d{4},-9\.\d{4}$/);

  await marker(page, 'Main entrance').click({ force: true });
  // A move made by the app: the pin stays down, on the spot.
  await expect(status(page)).toContainText('pin:down center:38.7235,-9.1382 spot:entrance lifts:1');
  await expect(title(page)).toHaveText('Main entrance');

  // Dragging away from the spot deselects it.
  await drag(page);
  await expect(status(page)).toContainText(/pin:down center:\S+ spot:- lifts:2/);
  expect(errors).toEqual([]);
});

test('user location label: it goes on the first drag, not on a move the app makes', async ({
  page,
}) => {
  const errors = await open(page, 'open-user-location-label', 'status:ready markers:2 label:shown');
  await expect(marker(page, 'You are here')).toContainText('You are here');
  await expect(marker(page, 'Your location')).toBeAttached();

  await drag(page);
  await expect(status(page)).toContainText('markers:1 label:hidden move:gesture');
  // It fades out, then it is gone; the dot stays.
  await expect(marker(page, 'You are here')).toHaveCount(0, { timeout: 5000 });
  await expect(marker(page, 'Your location')).toBeAttached();

  await page.getByTestId('show-label').click();
  await expect(status(page)).toContainText('markers:2 label:shown');
  await expect(marker(page, 'You are here')).toBeAttached();

  await page.getByTestId('recenter').click();
  await expect(status(page)).toContainText('markers:2 label:shown move:api');
  await expect(marker(page, 'You are here')).toBeAttached();
  expect(errors).toEqual([]);
});
