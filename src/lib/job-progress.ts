/**
 * Pure helpers for the shared processing-progress page: honest ETA
 * projection and duration formatting. No fake numbers — an ETA is only
 * produced after at least two real steps of work have completed, so
 * the estimate is based on observed throughput, not hope.
 */

/**
 * Projected seconds remaining, or null when a projection would be a
 * guess: unknown fraction, no measurable progress yet, fewer than two
 * completed steps, or already finished.
 */
export function estimateEtaSeconds(
  elapsedSeconds: number,
  fraction: number | null,
  stepsDone: number,
): number | null {
  if (fraction === null || fraction <= 0 || fraction >= 1) return null;
  if (stepsDone < 2) return null;
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return null;
  return Math.round((elapsedSeconds * (1 - fraction)) / fraction);
}

/** 45s → "45s", 80 → "1m 20s", 3600 → "1h 0m". */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return r > 0 ? `${m}m ${r}s` : `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** "about 1m 20s left" / "a few seconds left" for the progress page. */
export function formatEta(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 10) return 'a few seconds left';
  return `about ${formatDuration(s)} left`;
}
