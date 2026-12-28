import type { CapacitorConfig } from '@capacitor/cli';

/**
 * FileBound Android shell (Capacitor).
 *
 * The WebView loads the fully bundled Astro build from `dist`, so the
 * APK is a complete offline app: same tools, same on-device privacy —
 * no server is contacted at runtime.
 */
const config: CapacitorConfig = {
  appId: 'com.filebound.app',
  appName: 'FileBound',
  webDir: 'dist',
  backgroundColor: '#F3F1EC',
  server: {
    // Load the app shell file directly. Extension-less paths (e.g. /app/)
    // fall back to the root index.html in the WebView server and loop.
    startPath: '/app/index.html',
  },
  android: {
    // Capacitor serves the bundle on the https scheme by default, which
    // keeps module workers / service-worker semantics closest to the web.
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      // Hold the native splash (dark/light lockup) until React's first
      // paint, then hide explicitly — no cream fallback flash (BUG-01).
      launchAutoHide: false,
    },
  },
};

export default config;
