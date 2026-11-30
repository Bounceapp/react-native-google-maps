import { expect, test } from '@playwright/test';

test('a container resize is not a user gesture, a drag after it is', async ({ page }) => {
  const status = page.getByTestId('status');
  await page.goto('/');
  await page.getByTestId('open-user-location-label').click();
  await expect(status).toContainText('status:ready markers:2 label:shown', { timeout: 30_000 });
  await expect(status).toContainText(/move:(api|none)/);
  const size = page.viewportSize()!;
  const height = async () => (await page.getByTestId('map').boundingBox())!.height;
  const before = await height();

  await page.setViewportSize({ width: size.width, height: size.height - 200 });
  await expect.poll(height).toBeLessThan(before);
  // A resize reports nothing to wait for: give the idle a moment, as the other specs do.
  await page.waitForTimeout(400);
  await expect(status).not.toContainText('move:gesture');
  await expect(status).toContainText('label:shown');

  const box = (await page.getByTestId('map').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 80, box.y + 100, { steps: 8 });
  await page.mouse.up();
  await expect(status).toContainText('move:gesture');
});
