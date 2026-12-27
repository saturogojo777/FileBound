import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * FileBound is English-only: no Urdu (or other Arabic-script) text, no
 * legacy Urdu tool-name table, and no persisted language key anywhere
 * under src/. A stale persisted language value in a user's browser
 * storage is simply never read. (The forbidden literals below are
 * assembled at runtime so this file does not trip its own scan.)
 */

// Arabic-script Unicode blocks: Arabic, Arabic Supplement, Arabic
// Extended-A, Arabic Presentation Forms-A/B.
const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const SOURCE_FILE = /\.(ts|tsx|js|jsx|css|astro)$/;
const FORBIDDEN = ['UR_TOOL' + '_NAMES', 'fb:' + 'lang'];

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (SOURCE_FILE.test(name)) out.push(path);
  }
  return out;
}

describe('english-only: no Urdu / language-switch remnants in src', () => {
  const files = sourceFiles(join(process.cwd(), 'src'));

  it('finds source files to scan', () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it('contains no Arabic-script characters anywhere in src', () => {
    const offenders = files.filter((f) => ARABIC_SCRIPT.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('contains no legacy Urdu table / persisted-language-key references', () => {
    const offenders = files.filter((f) => {
      const text = readFileSync(f, 'utf8');
      return FORBIDDEN.some((needle) => text.includes(needle));
    });
    expect(offenders).toEqual([]);
  });
});
