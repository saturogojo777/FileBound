import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/styles/global.css'), 'utf8');

function token(name: string): string {
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match) throw new Error(`Design token --${name} not found in global.css`);
  return match[1].toUpperCase();
}

function luminance(hex: string): number {
  const channel = (value: number) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(fg: string, bg: string): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

describe('design tokens (paper/desk theme)', () => {
  it('uses the exact paper, ink, and teal values from the approved design', () => {
    expect(token('color-paper')).toBe('#F3F1EC');
    // Owner artboard value — supersedes the PLAN.md draft #22302F.
    expect(token('color-ink')).toBe('#1B1E22');
    expect(token('color-accent')).toBe('#22505A');
  });

  it('pairs Fraunces for display and Inter for body', () => {
    expect(css).toContain('--font-display:');
    expect(css).toContain('Fraunces');
    expect(css).toContain('--font-sans:');
    expect(css).toContain('Inter');
  });

  it('meets WCAG contrast for body text (ink on paper, AAA >= 7)', () => {
    expect(contrast(token('color-ink'), token('color-paper'))).toBeGreaterThanOrEqual(7);
  });

  it('meets WCAG contrast for teal text/UI on paper (>= 4.5)', () => {
    expect(contrast(token('color-accent'), token('color-paper'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('color-accent'), token('color-card'))).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps muted secondary text at WCAG AA on paper and card light surfaces', () => {
    expect(contrast(token('color-muted'), token('color-paper'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('color-muted'), token('color-card'))).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps muted secondary text at WCAG AA on dark surfaces (BUG-11)', () => {
    const darkBlock = css.slice(css.indexOf('html.dark {'));
    const darkToken = (name: string): string => {
      const match = darkBlock.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
      if (!match) throw new Error(`Dark token --${name} not found`);
      return match[1].toUpperCase();
    };
    expect(contrast(darkToken('color-muted'), darkToken('color-paper'))).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrast(darkToken('color-muted'), darkToken('color-card'))).toBeGreaterThanOrEqual(4.5);
  });

  it('meets WCAG contrast for paper text on teal buttons (>= 4.5)', () => {
    expect(contrast(token('color-paper'), token('color-accent'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('color-paper'), token('color-accent-deep'))).toBeGreaterThanOrEqual(4.5);
  });
});
