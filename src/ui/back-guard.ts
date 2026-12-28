/**
 * Back-button guard: a full-screen processing view registers itself here
 * while visible. The App-level Android back handler (App.tsx) consults
 * the guard first, so Back asks "cancel?" instead of leaving the tool
 * mid-run and orphaning the work. Modules outside the App shell never
 * need to know about Capacitor's backButton event themselves.
 */
let guard: (() => void) | null = null;

export function setBackGuard(fn: (() => void) | null): void {
  guard = fn;
}

/** Returns true when a guard consumed the back press. */
export function runBackGuard(): boolean {
  if (!guard) return false;
  guard();
  return true;
}
