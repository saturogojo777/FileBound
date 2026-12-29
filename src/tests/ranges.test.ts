import { describe, expect, it } from 'vitest';
import {
  parsePageRanges,
  parseSplitGroups,
  describeRanges,
  groupsFromAfter,
  groupsFromEveryN,
  groupsFromCuts,
  coverageWarning,
} from '../lib/ranges';
import { formatFileSize, slugifyBaseName, outputPdfName, uniqueName } from '../lib/download';
import { assessTotalSize, FILE_SIZE_WARN_BYTES, FILE_SIZE_BLOCK_BYTES } from '../lib/limits';

describe('parsePageRanges', () => {
  it('parses single pages and ranges', () => {
    expect(parsePageRanges('1-3, 5, 8-10', 12)).toEqual([0, 1, 2, 4, 7, 8, 9]);
  });

  it('sorts and de-duplicates by default', () => {
    expect(parsePageRanges('5, 1-2, 2, 5', 9)).toEqual([0, 1, 4]);
  });

  it('preserves user order when asked (incl. descending ranges)', () => {
    expect(parsePageRanges('3-1, 8', 9, { preserveOrder: true })).toEqual([2, 1, 0, 7]);
  });

  it('tolerates whitespace and semicolons', () => {
    expect(parsePageRanges('  2 ; 4 - 6 ', 9)).toEqual([1, 3, 4, 5]);
  });

  it('returns [] for empty input', () => {
    expect(parsePageRanges('', 9)).toEqual([]);
    expect(parsePageRanges('   ', 9)).toEqual([]);
  });

  it('rejects garbage tokens and out-of-bounds pages', () => {
    expect(() => parsePageRanges('1, x', 9)).toThrow(/Invalid page token/);
    expect(() => parsePageRanges('0', 9)).toThrow(/between 1 and 9/);
    expect(() => parsePageRanges('10', 9)).toThrow(/between 1 and 9/);
    expect(() => parsePageRanges('3-99', 9)).toThrow(/between 1 and 9/);
  });
});

describe('parseSplitGroups / describeRanges', () => {
  it('splits into groups preserving order within each group', () => {
    expect(parseSplitGroups('1-3, 4-5, 6', 9)).toEqual([[0, 1, 2], [3, 4], [5]]);
  });

  it('requires at least one group', () => {
    expect(() => parseSplitGroups(' ', 9)).toThrow(/at least one range/);
  });

  it('summarises indices back to range text', () => {
    expect(describeRanges([0, 1, 2, 4, 7, 8, 9])).toBe('1-3, 5, 8-10');
    expect(describeRanges([])).toBeNull();
  });
});

describe('parsePageRanges clamp + dash tolerance', () => {
  it('clamps ends past the last page instead of throwing', () => {
    expect(parsePageRanges('1-99', 9, { clamp: true })).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(parsePageRanges('10', 9, { clamp: true })).toEqual([8]);
    expect(parsePageRanges('99-7', 9, { clamp: true, preserveOrder: true })).toEqual([8, 7, 6]);
  });

  it('still rejects page 0 and garbage when clamping', () => {
    expect(() => parsePageRanges('0-3', 9, { clamp: true })).toThrow(/between 1 and 9/);
    expect(() => parsePageRanges('1, x', 9, { clamp: true })).toThrow(/Invalid page token/);
  });

  it('passes clamp through parseSplitGroups', () => {
    expect(parseSplitGroups('1-3, 4-99', 6, { clamp: true })).toEqual([
      [0, 1, 2],
      [3, 4, 5],
    ]);
  });

  it('accepts en/em dashes as range separators', () => {
    expect(parsePageRanges('1\u20133, 5', 9)).toEqual([0, 1, 2, 4]);
    expect(parsePageRanges('2\u20144', 9)).toEqual([1, 2, 3]);
  });
});

describe('split group builders', () => {
  it('groupsFromAfter cuts the document in two', () => {
    expect(groupsFromAfter(10, 3)).toEqual([
      [0, 1, 2],
      [3, 4, 5, 6, 7, 8, 9],
    ]);
    expect(groupsFromAfter(2, 1)).toEqual([[0], [1]]);
  });

  it('groupsFromAfter rejects impossible cut points', () => {
    expect(() => groupsFromAfter(10, 0)).toThrow(/between 1 and 9/);
    expect(() => groupsFromAfter(10, 10)).toThrow(/between 1 and 9/);
    expect(() => groupsFromAfter(1, 1)).toThrow(/only one page/);
  });

  it('groupsFromEveryN chunks evenly with a shorter tail', () => {
    expect(groupsFromEveryN(10, 3).map((g) => g.length)).toEqual([3, 3, 3, 1]);
    expect(groupsFromEveryN(4, 1)).toEqual([[0], [1], [2], [3]]);
    expect(groupsFromEveryN(4, 99)).toEqual([[0, 1, 2, 3]]);
    expect(() => groupsFromEveryN(4, 0)).toThrow(/at least 1/);
  });

  it('groupsFromCuts ends a file after each tapped page', () => {
    expect(groupsFromCuts(6, new Set([1, 3]))).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
    expect(groupsFromCuts(6, new Set())).toEqual([[0, 1, 2, 3, 4, 5]]);
    // Cut after the last page is meaningless and ignored.
    expect(groupsFromCuts(6, new Set([5]))).toEqual([[0, 1, 2, 3, 4, 5]]);
    expect(groupsFromCuts(6, new Set([0]))).toEqual([[0], [1, 2, 3, 4, 5]]);
  });
});

describe('coverageWarning', () => {
  it('is null for a clean partition', () => {
    expect(
      coverageWarning(
        [
          [0, 1],
          [2, 3],
        ],
        4,
      ),
    ).toBeNull();
    expect(coverageWarning([[3, 2, 1, 0]], 4)).toBeNull();
  });

  it('names missing pages', () => {
    expect(coverageWarning([[0, 1]], 4)).toBe("Pages 3-4 aren't in any file");
    expect(coverageWarning([[0, 2, 3]], 4)).toBe("Page 2 isn't in any file");
  });

  it('names duplicated pages', () => {
    expect(
      coverageWarning(
        [
          [0, 1],
          [1, 2, 3],
        ],
        4,
      ),
    ).toBe('Page 2 appears in more than one file');
    expect(
      coverageWarning(
        [
          [0, 1],
          [0, 1],
        ],
        2,
      ),
    ).toBe('Pages 1-2 appear in more than one file');
  });

  it('can report missing and duplicated together', () => {
    expect(coverageWarning([[0, 0, 1]], 3)).toBe(
      "Page 3 isn't in any file · Page 1 appears in more than one file",
    );
  });
});

describe('download helpers', () => {
  it('formats sizes', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.0 MB');
  });

  it('slugifies file names safely', () => {
    expect(slugifyBaseName('My Report (final).PDF')).toBe('my-report-final');
    expect(slugifyBaseName('')).toBe('document');
    expect(outputPdfName('My Report.pdf', 'merged')).toBe('my-report-merged.pdf');
    expect(outputPdfName('a.pdf', '_rotated')).toBe('a_rotated.pdf');
  });

  it('makes names unique', () => {
    const used = new Set<string>();
    expect(uniqueName('a.pdf', used)).toBe('a.pdf');
    expect(uniqueName('a.pdf', used)).toBe('a-2.pdf');
    expect(uniqueName('a.pdf', used)).toBe('a-3.pdf');
  });
});

describe('assessTotalSize guardrails', () => {
  it('ok below warn, warn in the middle, block at the ceiling', () => {
    expect(assessTotalSize(FILE_SIZE_WARN_BYTES - 1).level).toBe('ok');
    expect(assessTotalSize(FILE_SIZE_WARN_BYTES).level).toBe('warn');
    expect(assessTotalSize(FILE_SIZE_BLOCK_BYTES).level).toBe('block');
    expect(assessTotalSize(FILE_SIZE_BLOCK_BYTES).message).toContain('too large');
  });
});
