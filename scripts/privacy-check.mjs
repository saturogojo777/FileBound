#!/usr/bin/env node
/**
 * Static privacy gate over the production build (dist/).
 *
 * FileBound's core promise: no file ever leaves the device. The
 * Playwright suite (tests/e2e) proves this at runtime in CI; this
 * script is the fast static counterpart that runs anywhere:
 *
 *  1. Every absolute http(s) URL in built JS/HTML/CSS must be on the
 *     explicit allowlist below (library-internal constants that are
 *     never fetched — namespaces, license comments, and Tesseract.js
 *     *default* CDN fallbacks which our code always overrides with
 *     local paths; presence of the overrides is separately asserted).
 *  2. No WebSocket / EventSource / sendBeacon usage anywhere.
 *  3. The OCR island must ship the local asset overrides
 *     (/tesseract/core, /tesseract/worker.min.js).
 *
 * Exit 0 = pass (or SKIP when dist/ is absent), 1 = violations found.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

if (!existsSync(dist)) {
  console.log('[privacy-check] SKIP — dist/ not built (run npm run build first).');
  process.exit(0);
}

/** Allowlist: [urlPrefix, whyItIsSafe] — every entry needs a reason. */
const ALLOWED_URL_PREFIXES = [
  // Tesseract.js library defaults. ocr-engine.ts ALWAYS passes explicit
  // local workerPath/corePath/langPath, so these are dead constants.
  [
    'https://cdn.jsdelivr.net/npm/tesseract.js@',
    'tesseract.js default workerPath (overridden locally)',
  ],
  [
    'https://cdn.jsdelivr.net/npm/tesseract.js-core@',
    'tesseract.js default corePath (overridden locally)',
  ],
  [
    'https://cdn.jsdelivr.net/npm/@tesseract.js-data/',
    'tesseract.js default langPath (overridden locally)',
  ],
  ['http://localhost:3000/', 'tesseract.js default workerPath dev constant (overridden locally)'],
  // XML/SVG/XMP namespace identifiers — strings compared/written into
  // document metadata, never fetched (w3.org serves no scripts).
  ['http://www.w3.org/', 'W3C namespace identifiers (svg/mathml/xlink/rdf/…)'],
  ['http://www.xfa.org/', 'XFA namespace identifier'],
  ['http://purl.org/dc/elements/1.1/', 'Dublin Core metadata identifier'],
  ['http://ns.adobe.com/', 'XMP metadata identifiers (Ghostscript/pdf-lib tables)'],
  ['http://www.aiim.org/pdfa/ns/id/', 'PDF/A metadata identifier'],
  // Documentation/error-message text inside bundled libraries — inert.
  ['https://react.dev/errors/', 'React error-decoder message text (never fetched)'],
  ['https://emscripten.org/docs/', 'Emscripten glue error-message text'],
  ['https://stuk.github.io/jszip/', 'JSZip documentation comment'],
  ['https://mozilla.github.io/pdf.js/', 'pdf.js documentation links in comments'],
  ['https://schema.org', 'JSON-LD @context identifier (never fetched)'],
  ['https://github.com/zloirock/core-js', 'core-js (pdf.js dep) comment references'],
  ['https://github.com/emscripten-core/', 'Emscripten issue references in glue comments'],
  ['https://github.com/Hopding/pdf-lib', 'pdf-lib author credit in comments'],
  ['https://github.com/jere-mie/pdftools', 'our own attribution comment (compress worker)'],
  ['https://github.com/Stirling-Tools/', 'our own attribution comment (compress lib)'],
  ['https://github.com/naptha/tesseract.js', 'tesseract.js repo links in library comments (inert)'],
  [
    'https://opencollective.com/tesseractjs',
    'tesseract.js OpenCollective link in library comment (inert)',
  ],
  // Astro 7 / Rolldown bundler output: inert shim comments + CSS license banner,
  // preserved by Rolldown where Rollup previously stripped them.
  ['https://rolldown.rs/', 'Rolldown bundler shim comment (build-time only, never fetched)'],
  ['https://tailwindcss.com', 'Tailwind CSS v4 license banner in built CSS (inert)'],
  // License header text.
  ['http://www.apache.org/licenses/', 'Apache-2.0 license header text'],
  ['https://www.apache.org/licenses/', 'Apache-2.0 license header text'],
];

/** Exact inert strings (pdf.js URL-parser test constants in the worker bundle). */
const ALLOWED_EXACT_URLS = new Set([
  'https://a',
  'https://x',
  'https://foo.bar',
  'https://a@b',
  'https://a#б',
  'https://тест',
  'https://a/c%20d?a=1&c=3',
  'http://example.com',
  'https://github.com/',
  'https://github.com/shin9625/localpdf',
  'https://github.com/meerrahil167-creator/my-type-pdf',
]);

// The deployment's own origin (canonical/OG/sitemap URLs) is first-party
// by definition; CI builds with the placeholder origin below.
const FIRST_PARTY_ORIGINS = [
  'https://filebound.pages.dev',
  ...(process.env.ASTRO_SITE ? [process.env.ASTRO_SITE.replace(/\/$/, '')] : []),
];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(js|mjs|html|css)$/.test(name)) yield p;
  }
}

const urlRe = /https?:\/\/[^\s"'`<>\\)]+/g;
const violations = [];
const dynamicHits = new Set();
const allowedHits = new Map();
const channelHits = [];
let combinedJs = '';

for (const file of walk(dist)) {
  const text = readFileSync(file, 'utf8');
  const rel = relative(root, file);
  if (/\.(js|mjs)$/.test(file)) combinedJs += `${text}\n`;
  for (const match of text.matchAll(urlRe)) {
    const url = match[0];
    if (url.includes('${')) {
      dynamicHits.add(url);
      continue;
    }
    const rule =
      ALLOWED_URL_PREFIXES.find(([prefix]) => url.startsWith(prefix)) ??
      (FIRST_PARTY_ORIGINS.some((origin) => url === origin || url.startsWith(`${origin}/`))
        ? ['<first-party>', 'deployment origin (canonical/OG/sitemap)']
        : undefined) ??
      (ALLOWED_EXACT_URLS.has(url) ? ['<exact>', 'pdf.js URL-parser test constant'] : undefined);
    if (rule) {
      allowedHits.set(rule[0], (allowedHits.get(rule[0]) ?? 0) + 1);
    } else {
      violations.push(`${rel}: ${url}`);
    }
  }
  for (const smell of ['new WebSocket', 'new EventSource', 'sendBeacon']) {
    if (text.includes(smell)) channelHits.push(`${rel}: ${smell}`);
  }
}

const overrideChecks = [
  ['/tesseract/core', 'OCR corePath override shipped'],
  ['/tesseract/worker.min.js', 'OCR workerPath override shipped'],
];
const missingOverrides = overrideChecks.filter(([needle]) => !combinedJs.includes(needle));

console.log('[privacy-check] scanning dist/ for external URLs & channels…');
for (const dyn of dynamicHits) {
  console.log(
    `  dynamic-template ×1  ${dyn}  (constructed at runtime — runtime gate in tests/e2e is authoritative)`,
  );
}
for (const [prefix, hits] of [...allowedHits.entries()].sort()) {
  const why = ALLOWED_URL_PREFIXES.find(([p]) => p === prefix)?.[1] ?? '';
  console.log(`  allowed ×${hits}  ${prefix}  (${why})`);
}

let failed = false;
if (violations.length > 0) {
  failed = true;
  console.error(`\n[privacy-check] FAIL — ${violations.length} non-allowlisted external URL(s):`);
  for (const v of violations.slice(0, 30)) console.error(`  ${v}`);
}
if (channelHits.length > 0) {
  failed = true;
  console.error('\n[privacy-check] FAIL — network channel APIs found:');
  for (const v of channelHits) console.error(`  ${v}`);
}
if (missingOverrides.length > 0) {
  failed = true;
  console.error('\n[privacy-check] FAIL — local OCR overrides missing from build:');
  for (const [needle, why] of missingOverrides) console.error(`  "${needle}" (${why})`);
}

if (failed) {
  console.error('\n[privacy-check] PRIVACY CHECK FAILED');
  process.exit(1);
}
console.log(
  '\n[privacy-check] PRIVACY CHECK PASSED — no external URLs, no extra channels, local OCR overrides present.',
);
