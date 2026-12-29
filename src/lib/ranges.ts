import { FileBoundError } from './errors';

/** Options for {@link parsePageRanges}. */
export interface PageRangeOptions {
  /** Keep the order the user typed (descending ranges allowed). */
  preserveOrder?: boolean;
  /**
   * Trim page numbers past the end of the document down to the last page
   * instead of failing. Pages below 1 are still rejected.
   */
  clamp?: boolean;
}

/**
 * Parse human page ranges like "1-3, 5, 8-10" into 0-based indices.
 * Descending tokens ("5-3") expand in descending order. Spaces,
 * semicolons and en/em dashes ("1–3") are all tolerated. With `clamp`,
 * an end past the last page is trimmed to the last page instead of
 * throwing, so "1-999" works on a 12-page document.
 */
export function parsePageRanges(
  input: string,
  maxPages: number,
  options: PageRangeOptions = {},
): number[] {
  const clean = input.replace(/[\u2010-\u2015]/g, '-').trim();
  if (!clean) return [];
  if (maxPages < 1) {
    throw new FileBoundError('INVALID_RANGE', 'That document has no pages to select.');
  }

  const out: number[] = [];
  for (const part of clean
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean)) {
    const match = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) {
      throw new FileBoundError(
        'INVALID_RANGE',
        `Invalid page token: “${part}”. Use formats like 1-3, 5, 8-10.`,
      );
    }
    let start = parseInt(match[1], 10);
    let end = match[2] ? parseInt(match[2], 10) : start;
    if (options.clamp) {
      start = Math.min(start, maxPages);
      end = Math.min(end, maxPages);
    }
    if (start < 1 || end < 1 || start > maxPages || end > maxPages) {
      throw new FileBoundError('INVALID_RANGE', `Page numbers must be between 1 and ${maxPages}.`);
    }
    const step = start <= end ? 1 : -1;
    for (let p = start; step > 0 ? p <= end : p >= end; p += step) {
      out.push(p - 1);
    }
  }

  if (options.preserveOrder) return [...new Set(out)];
  return [...new Set(out)].sort((a, b) => a - b);
}

/**
 * Parse comma-separated groups like "1-3, 4-5, 6" into an array of index
 * arrays (one group per output file when splitting).
 */
export function parseSplitGroups(
  input: string,
  maxPages: number,
  options: PageRangeOptions = {},
): number[][] {
  const parts = input
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    throw new FileBoundError('INVALID_RANGE', 'Enter at least one range, e.g. 1-3, 4-6.');
  }
  return parts.map((part) => parsePageRanges(part, maxPages, { ...options, preserveOrder: true }));
}

/** "1-3, 5" summariser for UI hints; returns null for an empty selection. */
export function describeRanges(indices: number[]): string | null {
  if (indices.length === 0) return null;
  const sorted = [...indices].sort((a, b) => a - b);
  const groups: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (const n of sorted.slice(1)) {
    if (n === prev + 1) {
      prev = n;
      continue;
    }
    groups.push(start === prev ? `${start + 1}` : `${start + 1}-${prev + 1}`);
    start = n;
    prev = n;
  }
  groups.push(start === prev ? `${start + 1}` : `${start + 1}-${prev + 1}`);
  return groups.join(', ');
}

/** Two groups: pages 1..afterPage, then everything after ("split after page N"). */
export function groupsFromAfter(pageCount: number, afterPage: number): number[][] {
  if (!Number.isInteger(afterPage) || afterPage < 1 || afterPage >= pageCount) {
    throw new FileBoundError(
      'INVALID_RANGE',
      pageCount < 2
        ? 'This document has only one page — there is nothing to split after.'
        : `Choose a page between 1 and ${pageCount - 1} to split after.`,
    );
  }
  const all = Array.from({ length: pageCount }, (_, i) => i);
  return [all.slice(0, afterPage), all.slice(afterPage)];
}

/** Consecutive chunks of at most n pages ("every N pages"). */
export function groupsFromEveryN(pageCount: number, n: number): number[][] {
  if (!Number.isInteger(n) || n < 1) {
    throw new FileBoundError('INVALID_RANGE', 'Pages per file must be at least 1.');
  }
  const groups: number[][] = [];
  for (let start = 0; start < pageCount; start += n) {
    groups.push(Array.from({ length: Math.min(n, pageCount - start) }, (_, i) => start + i));
  }
  return groups;
}

/**
 * Groups cut after each 0-based page index in `cuts` ("tap pages to
 * split"): a page marked in `cuts` ends its file and the next page
 * starts a new one. Cuts after the last page (or out of range) are
 * ignored — the last page never needs a mark.
 */
export function groupsFromCuts(pageCount: number, cuts: ReadonlySet<number>): number[][] {
  const sorted = [...cuts].filter((c) => c >= 0 && c < pageCount - 1).sort((a, b) => a - b);
  const groups: number[][] = [];
  let start = 0;
  for (const cut of sorted) {
    groups.push(Array.from({ length: cut - start + 1 }, (_, i) => start + i));
    start = cut + 1;
  }
  groups.push(Array.from({ length: pageCount - start }, (_, i) => start + i));
  return groups.filter((g) => g.length > 0);
}

/**
 * Human warning when split groups don't cleanly cover the document:
 * pages missing from every file, or pages placed in more than one
 * file. Returns null for a clean partition.
 */
export function coverageWarning(groups: number[][], pageCount: number): string | null {
  if (pageCount < 1) return null;
  const seen = new Map<number, number>();
  for (const group of groups) {
    for (const idx of group) {
      if (idx >= 0 && idx < pageCount) seen.set(idx, (seen.get(idx) ?? 0) + 1);
    }
  }
  const missing: number[] = [];
  const duplicated: number[] = [];
  for (let p = 0; p < pageCount; p++) {
    const count = seen.get(p) ?? 0;
    if (count === 0) missing.push(p);
    else if (count > 1) duplicated.push(p);
  }
  const parts: string[] = [];
  if (missing.length === 1) {
    parts.push(`Page ${missing[0] + 1} isn't in any file`);
  } else if (missing.length > 1) {
    parts.push(`Pages ${describeRanges(missing)} aren't in any file`);
  }
  if (duplicated.length === 1) {
    parts.push(`Page ${duplicated[0] + 1} appears in more than one file`);
  } else if (duplicated.length > 1) {
    parts.push(`Pages ${describeRanges(duplicated)} appear in more than one file`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}
