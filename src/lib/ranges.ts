import { FileBoundError } from './errors';

/**
 * Parse human page ranges like "1-3, 5, 8-10" into sorted unique 0-based
 * indices. Descending tokens ("5-3") expand in descending order.
 */
export function parsePageRanges(
  input: string,
  maxPages: number,
  options: { preserveOrder?: boolean } = {},
): number[] {
  const clean = input.trim();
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
    const start = parseInt(match[1], 10);
    const end = match[2] ? parseInt(match[2], 10) : start;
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
export function parseSplitGroups(input: string, maxPages: number): number[][] {
  const parts = input
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    throw new FileBoundError('INVALID_RANGE', 'Enter at least one range, e.g. 1-3, 4-6.');
  }
  return parts.map((part) => parsePageRanges(part, maxPages, { preserveOrder: true }));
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
