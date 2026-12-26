#!/usr/bin/env node
/**
 * After `cap sync android`, replace the bundled root index.html with a
 * redirect to the app shell so the APK opens the FileBound app design
 * instead of the marketing homepage (dist/index.html).
 *
 * The target MUST be the explicit file `./app/index.html`: extension-less
 * paths like `./app/` fall back to the root index.html inside the
 * WebView's local server, which made the redirect page reload itself
 * forever (stuck on "Opening FileBound…").
 *
 * Run: node scripts/prepare-android.mjs   (CI runs this after cap sync)
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const target = join(root, 'android/app/src/main/assets/public/index.html');

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta http-equiv="refresh" content="0; url=./app/index.html" />
    <title>FileBound</title>
    <style>
      body {
        margin: 0;
        background: #f3f1ec;
        color: #22505a;
        font-family: Georgia, 'Times New Roman', serif;
        display: grid;
        place-items: center;
        min-height: 100dvh;
        font-size: 18px;
      }
    </style>
  </head>
  <body>
    <p>Opening FileBound…</p>
    <script>
      location.replace('./app/index.html');
    </script>
  </body>
</html>
`;

writeFileSync(target, html);
console.log('[prepare-android] APK start page now redirects to /app/index.html');
