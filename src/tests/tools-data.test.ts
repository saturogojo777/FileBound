import { describe, expect, it } from 'vitest';
import { tools } from '../data/tools';

describe('tool index data', () => {
  it('lists exactly the eight approved v1 tools, numbered 01–08', () => {
    expect(tools.map((t) => t.slug)).toEqual([
      'compress',
      'merge',
      'split',
      'images-to-pdf',
      'watermark',
      'protect',
      'rotate-reorder',
      'ocr',
    ]);
    expect(tools.map((t) => t.numeral)).toEqual(['01', '02', '03', '04', '05', '06', '07', '08']);
  });

  it('gives every tool a unique route and SEO description', () => {
    expect(new Set(tools.map((t) => t.href)).size).toBe(tools.length);
    for (const tool of tools) {
      expect(tool.href).toBe(`/${tool.slug}/`);
      expect(tool.name.length).toBeGreaterThan(0);
      expect(tool.metaDescription.length).toBeGreaterThan(50);
    }
  });
});
