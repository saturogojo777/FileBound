import { expect, test } from '@playwright/test';
import type { Request } from '@playwright/test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Phase 4 privacy gate (runtime half). Intercepts EVERY network request
 * while each tool intakes and processes a real file, and asserts:
 *   - zero requests to any origin other than the site itself,
 *   - zero non-GET requests (no POST/PUT/…, i.e. nowhere to upload to),
 *   - zero request bodies at all (no file bytes ever serialised),
 *   - heavy engines stay lazy: no Ghostscript .wasm / Tesseract data
 *     is fetched merely by opening Compress/OCR or intaking a file.
 *
 * The static half (scripts/privacy-check.mjs) scans the built assets;
 * this suite proves behaviour. Runs in CI on the production build.
 */
const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', 'fixtures');
const SAMPLE = join(fixtures, 'sample.pdf');
const SCANNED = join(fixtures, 'scanned.pdf');
const LOCKED = join(fixtures, 'locked.pdf');
const PNG = join(fixtures, 'sample.png');

interface SeenRequest {
  url: string;
  method: string;
  body: string | null;
}

function track(page: import('@playwright/test').Page): SeenRequest[] {
  const seen: SeenRequest[] = [];
  page.on('request', (req: Request) => {
    seen.push({ url: req.url(), method: req.method(), body: req.postData() });
  });
  return seen;
}

function assertPrivate(seen: SeenRequest[], baseURL: string, label: string) {
  // data:/blob: URLs are created locally by definition — they cannot
  // leave the device, so only http(s) to a foreign origin counts.
  const external = seen.filter((r) => /^https?:\/\//.test(r.url) && !r.url.startsWith(baseURL));
  const nonGet = seen.filter((r) => r.method !== 'GET');
  const withBody = seen.filter((r) => r.body !== null && r.body.length > 0);
  expect(external, `${label}: requests to foreign origins`).toEqual([]);
  expect(nonGet, `${label}: non-GET requests`).toEqual([]);
  expect(withBody, `${label}: requests carrying a body`).toEqual([]);
}

test.describe('privacy gate: nothing leaves the device', () => {
  test('landing page loads zero JavaScript tooling and makes no foreign requests', async ({
    page,
  }, testInfo) => {
    const base = testInfo.project.use.baseURL ?? 'http://localhost:4321';
    const seen = track(page);
    await page.goto('/');
    await page.waitForLoadState('networkidle').catch(() => undefined);
    assertPrivate(seen, base, 'landing');
    // Landing ships no island JS at all (performance budget).
    const toolJs = seen.filter((r) => /Tool\.js$/.test(r.url));
    expect(toolJs, 'landing must not load tool code').toEqual([]);
  });

  for (const route of [
    '/merge/',
    '/split/',
    '/images-to-pdf/',
    '/watermark/',
    '/protect/',
    '/rotate-reorder/',
    '/compress/',
    '/ocr/',
  ]) {
    test(`${route} intakes a file without any foreign/body-carrying request`, async ({
      page,
    }, testInfo) => {
      const base = testInfo.project.use.baseURL ?? 'http://localhost:4321';
      const seen = track(page);
      await page.goto(route);
      const files =
        route === '/merge/'
          ? [SAMPLE, SCANNED]
          : route === '/images-to-pdf/'
            ? [PNG]
            : route === '/ocr/'
              ? [SCANNED]
              : [SAMPLE];
      await page.locator('input[type="file"]').first().setInputFiles(files);
      // Intake completes when the file row renders its name.
      await expect(page.getByText(/sample\.(pdf|png)|scanned\.pdf/).first()).toBeVisible({
        timeout: 20_000,
      });
      await page.waitForLoadState('networkidle').catch(() => undefined);
      assertPrivate(seen, base, route);
    });
  }

  test('locked PDF intake + password unlock stays local', async ({ page }, testInfo) => {
    const base = testInfo.project.use.baseURL ?? 'http://localhost:4321';
    const seen = track(page);
    await page.goto('/merge/');
    await page.locator('input[type="file"]').first().setInputFiles(LOCKED);
    await expect(page.getByText('Password to open')).toBeVisible({ timeout: 20_000 });
    await page.locator('input[type="password"]').fill('test1234');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.waitForTimeout(1500);
    assertPrivate(seen, base, 'locked-merge');
  });

  test('compress page does not fetch the Ghostscript engine on load/intake', async ({
    page,
  }, testInfo) => {
    const base = testInfo.project.use.baseURL ?? 'http://localhost:4321';
    const seen = track(page);
    await page.goto('/compress/');
    await page.locator('input[type="file"]').first().setInputFiles(SAMPLE);
    await expect(page.getByText('sample.pdf').first()).toBeVisible({ timeout: 20_000 });
    await page.waitForLoadState('networkidle').catch(() => undefined);
    const heavy = seen.filter((r) => r.url.includes('.wasm') || r.url.includes('compress.worker'));
    expect(heavy, 'Ghostscript engine must be lazy').toEqual([]);
    assertPrivate(seen, base, 'compress-lazy');
  });

  test('OCR page does not fetch Tesseract assets on load/intake', async ({ page }, testInfo) => {
    const base = testInfo.project.use.baseURL ?? 'http://localhost:4321';
    const seen = track(page);
    await page.goto('/ocr/');
    await page.locator('input[type="file"]').first().setInputFiles(SCANNED);
    await expect(page.getByText('scanned.pdf').first()).toBeVisible({ timeout: 20_000 });
    await page.waitForLoadState('networkidle').catch(() => undefined);
    const heavy = seen.filter(
      (r) => r.url.includes('/tesseract/') || r.url.includes('traineddata'),
    );
    expect(heavy, 'Tesseract assets must be lazy').toEqual([]);
    assertPrivate(seen, base, 'ocr-lazy');
  });
});
