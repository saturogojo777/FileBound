import { Capacitor, registerPlugin } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

/**
 * Native Android chrome that Capacitor's StatusBar plugin cannot reach:
 * the system navigation bar colour/icon tint, and keeping the screen on
 * during long processing. Implemented by the tiny NavBar plugin in
 * `android/app/src/main/java/com/filebound/app/NavBarPlugin.java`.
 * On the web both fall back gracefully (Wake Lock API where available).
 */
interface NavBarPlugin {
  setNavigationBar(opts: { color: string; dark: boolean }): Promise<void>;
  setKeepScreenOn(opts: { on: boolean }): Promise<void>;
}

const NavBar = registerPlugin<NavBarPlugin>('NavBar');

/** Status + navigation bars follow the app theme (call on theme change). */
export function applySystemBars(dark: boolean): void {
  if (!Capacitor.isNativePlatform()) return;
  // Style.Dark = light icons for dark backgrounds; Style.Light = dark
  // icons for light backgrounds (Capacitor status-bar semantics).
  void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => undefined);
  void StatusBar.setBackgroundColor({ color: dark ? '#14161A' : '#F3F1EC' }).catch(() => undefined);
  void NavBar.setNavigationBar({ color: dark ? '#1E2127' : '#FBFAF6', dark }).catch(
    () => undefined,
  );
}

type WakeLockSentinelLike = {
  release(): Promise<void>;
  addEventListener?(type: 'release', listener: () => void): void;
};
type WakeLockNavigator = Navigator & {
  wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
};

let wakeLockSentinel: WakeLockSentinelLike | null = null;
let wakeLockWanted = false;
let wakeLockListenerRegistered = false;

/**
 * Browsers release the Screen Wake Lock when the tab hides; re-acquire
 * it when the tab becomes visible again while a long task still wants
 * the screen kept on. Registered once, lazily.
 */
function ensureWakeLockListener(): void {
  if (wakeLockListenerRegistered || typeof document === 'undefined') return;
  wakeLockListenerRegistered = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wakeLockWanted && !wakeLockSentinel) {
      void setKeepScreenOn(true);
    }
  });
}

/**
 * Keep the display awake while a long task runs. Native: window flag via
 * the NavBar plugin. Web: Wake Lock API (best-effort — some WebViews do
 * not implement it, hence the native path matters in the APK).
 */
export async function setKeepScreenOn(on: boolean): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await NavBar.setKeepScreenOn({ on });
      return;
    } catch {
      /* fall through to the web API */
    }
  }
  try {
    const nav = navigator as WakeLockNavigator;
    wakeLockWanted = on;
    if (on) {
      ensureWakeLockListener();
      if (nav.wakeLock && !wakeLockSentinel) {
        wakeLockSentinel = await nav.wakeLock.request('screen');
        wakeLockSentinel.addEventListener?.('release', () => {
          wakeLockSentinel = null;
        });
      }
    } else if (wakeLockSentinel) {
      await wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
  } catch {
    /* locking is best-effort; processing continues either way */
  }
}
