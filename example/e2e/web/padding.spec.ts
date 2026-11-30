import { expect, test, type Page } from '@playwright/test';

const status = (page: Page) => page.getByTestId('status');

/** How far the blue centre dot sits below the middle of the map view, in CSS px. */
async function centreOffset(page: Page) {
  const map = (await page.getByTestId('map').boundingBox())!;
  const dot = (await page.locator('gmp-advanced-marker[title="Centre"] > *').first().boundingBox())!;
  return dot.y + dot.height / 2 - (map.y + map.height / 2);
}

async function press(page: Page, testID: string, moves: number) {
  await page.getByTestId(testID).click();
  await expect(status(page)).toContainText(`moves:${moves} `);
}

// 16 dp top and 200 dp bottom: the middle of the view minus the padding is 92 px above the
// view's middle, so the dot must land there.
for (const via of ['options', 'prop'] as const) {
  test(`a padded move puts its centre in the middle of the padded view (via ${via})`, async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByTestId('open-padding').click();
    await expect(status(page)).toContainText('status:ready', { timeout: 30_000 });
    await expect(status(page)).toContainText('moves:1 ');

    await press(page, 'padding-sheet', 2);
    if (via === 'prop') await press(page, 'via', 3);
    await expect(status(page)).toContainText(`via:${via}`);
    expect(await centreOffset(page)).toBeCloseTo(-92, -1);

    await press(page, 'zoom-in', via === 'prop' ? 4 : 3);
    expect(await centreOffset(page)).toBeCloseTo(-92, -1);
  });
}
