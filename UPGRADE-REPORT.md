# FileBound Upgrade Report — v1.1.0 (26 Dec 2026)

Complete-app upgrade across the website, the installable PWA app shell
(`/app`), and the Android APK (Capacitor). Verified with the full gate
suite locally and in GitHub Actions.

## New features

- **Dark mode everywhere** — website header toggle (moon/sun) plus an
  app Settings → Theme switch. Implemented as design-token overrides
  (`html.dark` in `global.css`), so every screen re-themes instantly
  with zero component changes. Preference persists (`fb:theme`) and
  defaults to the OS `prefers-color-scheme`. The native status bar
  follows the theme in the APK (`@capacitor/status-bar`).
- **اردو (Urdu) app language** — Settings → App language now works
  (EN | اردو segmented control, persisted in `fb:lang`). All app chrome
  is translated: tabs, greetings (صبح بخیر / سہ پہر بخیر / شام بخیر),
  search, recent files, Files tab, every Settings row, splash tagline,
  and tool names/taglines (e.g. کمپریس PDF, تصاویر سے PDF). Search matches
  English and Urdu names. The tools' internal working controls remain
  English (they are the shared web engines); About/Privacy pages remain
  English.
- **Homepage app CTA** — "Open the installable app" link under the hero
  buttons, deep-linking to `/app/` on web and PWA alike.
- **Splash tap-to-skip** — tapping the logo intro dismisses it instantly.

## Bug fixes found during the upgrade audit

- APK start loop (fixed in v1.0.2, re-verified): extension-less `/app/`
  fell back to root `index.html` → redirect loop. APK now loads
  `/app/index.html` via `server.startPath` + explicit-file redirect.
- Settings About/Privacy links use explicit `index.html` paths so they
  resolve inside the APK (directory URLs loop the same way).
- Native file downloads: blob-anchor downloads are unreliable inside
  Android WebViews — Files-tab downloads now save via Filesystem to
  Documents and open the Share sheet.
- Stale-cache guard: on native, any service worker/caches are dropped
  at startup so the bundled APK copy always wins over web caches.
- Install prompts hidden inside the APK (already installed — no bogus
  "browser menu" advice); status bar themed to paper.

## Design comparison vs the selected mockups

Home (greeting, privacy pill, search, staggered tool cards), bottom
tab bar, tool headers (back, numbered eyebrow, serif title), Files list
with PDF badges, and Settings cards all match the chosen AI designs.
Tool interiors keep the real engines' controls (quality radios, page
ranges, opacity chips…), which is the honest functional equivalent of
the mockup art.

## Verification

| Gate                            | Result                      |
| ------------------------------- | --------------------------- |
| format / lint / typecheck       | clean, 0 errors             |
| unit tests                      | **85/85** (13 files)        |
| production build                | 13 pages (incl. `/app`)     |
| privacy:check (static dist)     | PASSED                      |
| built CSS contains dark tokens  | confirmed                   |
| built JS contains Urdu strings  | confirmed                   |
| GitHub Actions CI (build + e2e) | green on push               |
| Android APK (Actions)           | `app-v1.1.0` release, 28 MB |

## Release

- Android APK: https://github.com/saturogojo777/FileBound/releases/download/app-v1.1.0/FileBound.apk
  (repo is private — download needs a GitHub login with access;
  making the repo public turns it into a universal direct link.)
- Version: package `1.1.0`, Android `versionName 1.1` (code 4).

## Known limits / next candidates

- Urdu covers app chrome + tool names; tool interiors and content
  pages (About/Privacy) are still English.
- Dark mode: status-bar color follows theme natively; web `theme-color`
  meta updates on toggle.
- Signed release APK (Play Store) not yet cut (debug-signed sideload
  build). Optional: recent-tools ordering on Home, Urdu website copy.
