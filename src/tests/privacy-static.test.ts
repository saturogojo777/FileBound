import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Static half of the Phase 4 privacy gate: the built output (dist/)
 * must contain no external endpoints/channels (see
 * scripts/privacy-check.mjs for the classified allowlist). The
 * runtime half is the Playwright suite in tests/e2e, which intercepts
 * every request while tools process real files.
 *
 * Skipped until a build exists — CI runs `npm run build` then
 * `npm run privacy:check` explicitly in the build job.
 */
describe.skipIf(!existsSync('dist'))('privacy: static gate over dist/', () => {
  it('built output has no external URLs or network channels', () => {
    const out = execFileSync('node', ['scripts/privacy-check.mjs'], {
      encoding: 'utf8',
      timeout: 120_000,
    });
    expect(out).toContain('PRIVACY CHECK PASSED');
  });
});
