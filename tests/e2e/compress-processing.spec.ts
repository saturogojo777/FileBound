import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Compress processing-screen flow at a device-sized viewport (360px).
 * Exercises the real Ghostscript worker end-to-end in Chromium:
 * processing dialog with a visible step -> success screen with
 * before/after sizes; target mode lists every rung actually tried.
 *
 * Fixtures (both 2 pages, so target mode walks the ladder sequentially
 * — sample estimation only kicks in above 8 pages):
 *  - photo-sample.pdf shrinks reliably at the Screen preset.
 *  - noise-1mb.pdf *grows* at the eBook preset (~1.8 MB out), so the
 *    result is the unchanged original: per BUG-05 the success screen
 *    must offer no Open/Share (they would save a duplicate copy).
 *    At a 100 KB target the scanned fast path (image-only fixture)
 *    reaches the target before the last rung, Ghostscript does not;
 *    a 5 KB target is unreachable under either engine and lists the
 *    full ladder with the not-enough message.
 */
const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => join(here, '..', 'fixtures', name);

async function upload(page: Page, name: string): Promise<void> {
  const input = page.locator('input[type="file"]').first();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await input.setInputFiles(fixture(name));
  const row = page.getByText(name).first();
  try {
    await expect(row).toBeVisible({ timeout: 5_000 });
  } catch {
    await input.setInputFiles(fixture(name));
    await expect(row).toBeVisible({ timeout: 20_000 });
  }
}

test.describe('compress processing screen (device-sized)', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('preset shrink: processing screen shows a step, then success with sizes', async ({
    page,
  }) => {
    await page.goto('/compress/');
    await upload(page, 'photo-sample.pdf');
    await page.getByRole('radio', { name: /^Screen/ }).click();
    await page.getByRole('button', { name: 'Compress', exact: true }).click();
    const working = page.getByRole('dialog', { name: 'Working…' });
    await expect(working).toBeVisible({ timeout: 15_000 });
    await expect(working.getByText('photo-sample.pdf').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Compression complete')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByRole('button', { name: 'Open' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Share' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
  });

  test('preset unchanged: no save buttons for a file that cannot shrink', async ({ page }) => {
    await page.goto('/compress/');
    await upload(page, 'noise-1mb.pdf');
    await page.getByRole('button', { name: 'Compress', exact: true }).click();
    await expect(page.getByText('Compression complete')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByText(/Couldn't make this file any smaller/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Share' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
  });

  test('target: rung attempts are listed on the success screen', async ({ page }) => {
    await page.goto('/compress/');
    await upload(page, 'noise-1mb.pdf');
    await page.getByRole('radio', { name: 'Target size' }).click();
    await page.locator('select[aria-label="Target unit"]').selectOption('KB');
    await page.locator('#cmp-target').fill('100');
    await page.getByRole('button', { name: 'Compress', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Working…' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText('Compression complete')).toBeVisible({ timeout: 90_000 });
    // Both engines attempt the first rungs in order; the scanned fast
    // path reaches 100 KB before the last rung while Ghostscript walks
    // them all — assert only what is true either way (the full-ladder
    // listing is covered by the unreachable-target test below).
    await expect(page.getByText(/200 dpi · JPEG 70:/)).toBeVisible();
    await expect(page.getByText(/eBook · 150 dpi:/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open' })).toBeVisible();
  });

  test('target unreachable: full ladder listed with not-enough message', async ({ page }) => {
    await page.goto('/compress/');
    await upload(page, 'noise-1mb.pdf');
    await page.getByRole('radio', { name: 'Target size' }).click();
    await page.locator('select[aria-label="Target unit"]').selectOption('KB');
    await page.locator('#cmp-target').fill('5');
    await page.getByRole('button', { name: 'Compress', exact: true }).click();
    await expect(page.getByText('Compression complete')).toBeVisible({ timeout: 90_000 });
    // 5 KB is unreachable for this fixture under EITHER engine (the
    // fast path's smallest rung and Ghostscript both land far above
    // it), so every rung is attempted and listed.
    await expect(page.getByText(/200 dpi · JPEG 70:/)).toBeVisible();
    await expect(page.getByText(/24 dpi · JPEG 12:/)).toBeVisible();
    await expect(page.getByText(/not enough/).first()).toBeVisible();
  });

  test('target input row fits a 360px viewport without overlap', async ({ page }) => {
    await page.goto('/compress/');
    await upload(page, 'noise-1mb.pdf');
    await page.getByRole('radio', { name: 'Target size' }).click();
    const inputBox = await page.locator('#cmp-target').boundingBox();
    const selectBox = await page.locator('select[aria-label="Target unit"]').boundingBox();
    expect(inputBox).not.toBeNull();
    expect(selectBox).not.toBeNull();
    expect(selectBox!.x + selectBox!.width).toBeLessThanOrEqual(360);
    expect(inputBox!.x + inputBox!.width).toBeLessThanOrEqual(selectBox!.x + 2);
  });
});
