import { describe, expect, it } from 'vitest';
import { estimateEtaSeconds, formatDuration, formatEta } from '../lib/job-progress';

describe('estimateEtaSeconds', () => {
  it('refuses to guess before two steps are done', () => {
    expect(estimateEtaSeconds(10, 0.5, 0)).toBeNull();
    expect(estimateEtaSeconds(10, 0.5, 1)).toBeNull();
  });

  it('refuses unknown or finished fractions', () => {
    expect(estimateEtaSeconds(10, null, 5)).toBeNull();
    expect(estimateEtaSeconds(10, 0, 5)).toBeNull();
    expect(estimateEtaSeconds(10, 1, 5)).toBeNull();
  });

  it('projects from observed throughput', () => {
    // Halfway at 60s with 5 steps done → about 60s remaining.
    expect(estimateEtaSeconds(60, 0.5, 5)).toBe(60);
    // Quarter at 30s → 90s remaining.
    expect(estimateEtaSeconds(30, 0.25, 3)).toBe(90);
  });
});

describe('formatDuration / formatEta', () => {
  it('formats seconds, minutes and hours', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(60)).toBe('1m');
    expect(formatDuration(80)).toBe('1m 20s');
    expect(formatDuration(3661)).toBe('1h 1m');
  });

  it('humanises ETAs without false precision', () => {
    expect(formatEta(3)).toBe('a few seconds left');
    expect(formatEta(80)).toBe('about 1m 20s left');
  });
});
