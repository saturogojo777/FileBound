import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Compress processing-screen flow at a device-sized viewport (360px).
 * Exercises the real Ghostscript worker end-to-end in Chromium:
 * processing dialog with a visible step -> success screen with
 * before/after sizes; target mode lists every rung actually tried.
 * The 1MB noise fixture makes the eBook rung ~1.8MB, so a 100KB target
 * jumps the ladder straight to the strongest rung (attempts: eBook,
 * then 24dpi) — the jump is deterministic for this fixture.
 */
const here = dirname(fileURLToPath(import.meta.url));
const NOISE = join(here, '..', 'fixtures', 'noise-1mb.pdf');

async function upload(page: Page): Promise<void> {
  const input = page.locator('input[type="file"]').first();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await input.setInputFiles(NOISE);
  const row = page.getByText('noise-1mb.pdf').first();
  try {
    await expect(row).toBeVisible({ timeout: 5_000 });
  } catch {
    await input.setInputFiles(NOISE);
    await expect(row).toBeVisible({ timeout: 20_000 });
  }
}

test.describe('compress processing screen (device-sized)', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('preset: processing screen shows a step, then success with sizes', async ({ page }) => {
    await page.goto('/compress/');
    await upload(page);
    await page.getByRole('button', { name: 'Compress', exact: true }).click();
    const working = page.getByRole('dialog', { name: 'Working…' });
    await expect(working).toBeVisible({ timeout: 15_000 });
    await expect(working.getByText('noise-1mb.pdf').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Compression complete')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByRole('button', { name: 'Open' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Share' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
  });

  test('target: rung attempts are listed on the success screen', async ({ page }) => {
    await page.goto('/compress/');
    await upload(page);
    await page.getByRole('radio', { name: 'Target size' }).click();
    await page.locator('#cmp-target').fill('100');
    await page.getByRole('button', { name: 'Compress', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Working…' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText('Compression complete')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByText(/24 dpi · JPEG 12:/)).toBeVisible();
    await expect(page.getByText(/eBook · 150 dpi:/)).toBeVisible();
    await expect(page.getByText(/not enough/).first()).toBeVisible();
  });

  test('target input row fits a 360px viewport without overlap', async ({ page }) => {
    await page.goto('/compress/');
    await upload(page);
    await page.getByRole('radio', { name: 'Target size' }).click();
    const inputBox = await page.locator('#cmp-target').boundingBox();
    const selectBox = await page.locator('select[aria-label="Target unit"]').boundingBox();
    expect(inputBox).not.toBeNull();
    expect(selectBox).not.toBeNull();
    expect(selectBox!.x + selectBox!.width).toBeLessThanOrEqual(360);
    expect(inputBox!.x + inputBox!.width).toBeLessThanOrEqual(selectBox!.x + 2);
  });
});
