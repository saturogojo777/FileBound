import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Device-viewport screenshots (390×844, light + dark) for visual
 * review of the shell and key tools. These are browser renders for
 * layout review — NOT device proof (real Oppo checks stay manual).
 * PNGs land in test-results/screenshots and are uploaded by CI as
 * the `e2e-screenshots` artifact.
 */
const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, '..', '..', 'test-results', 'screenshots');

const PAGES = [
  ['home', '/'],
  ['app', '/app/'],
  ['compress', '/compress/'],
  ['split', '/split/'],
] as const;

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`visual (${scheme})`, () => {
    test.use({ viewport: { width: 390, height: 844 }, colorScheme: scheme });

    for (const [name, path] of PAGES) {
      test(`screenshot ${name}`, async ({ page }) => {
        await page.goto(path);
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await expect(page.locator('body')).toBeVisible();
        mkdirSync(OUT, { recursive: true });
        await page.screenshot({ path: join(OUT, `${name}-${scheme}.png`) });
      });
    }
  });
}
