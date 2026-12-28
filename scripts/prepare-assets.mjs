#!/usr/bin/env node
/**
 * Copy self-hosted browser assets into public/ so tools never call a CDN
 * (privacy + offline):
 *
 *  1. Tesseract.js worker bundle + LSTM core (.wasm.js glue + .wasm)
 *     from node_modules -> public/tesseract/ (+ core/). The gzipped
 *     English language data (eng.traineddata.gz) is committed in-repo.
 *  2. PDF.js standard fonts (Foxit .pfb set, ~820 KB) from
 *     pdfjs-dist -> public/pdfjs/standard_fonts/, referenced via
 *     standardFontDataUrl in src/lib/pdfjs.ts.
 *
 * Run automatically via the predev/prebuild npm hooks. Everything copied
 * here is gitignored (regenerated); eng.traineddata.gz is the exception.
 */
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');
const mustExist = (p) => {
  if (!existsSync(p)) {
    console.error(`[prepare-assets] missing ${p} — run npm install first.`);
    process.exit(1);
  }
};

// --- 1. Tesseract -----------------------------------------------------------
const tessDest = join(root, 'public', 'tesseract');
const coreDest = join(tessDest, 'core');
mkdirSync(coreDest, { recursive: true });

const workerSrc = join(nm, 'tesseract.js', 'dist', 'worker.min.js');
mustExist(workerSrc);
cpSync(workerSrc, join(tessDest, 'worker.min.js'));
console.log('[prepare-assets] tesseract worker.min.js copied');

const coreFiles = [
  'tesseract-core-lstm.js',
  'tesseract-core-lstm.wasm',
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.js',
  'tesseract-core-simd-lstm.wasm',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-relaxedsimd-lstm.js',
  'tesseract-core-relaxedsimd-lstm.wasm',
  'tesseract-core-relaxedsimd-lstm.wasm.js',
];
const coreSrcDir = join(nm, 'tesseract.js-core');
for (const file of coreFiles) {
  const src = join(coreSrcDir, file);
  mustExist(src);
  cpSync(src, join(coreDest, file));
}
console.log(`[prepare-assets] ${coreFiles.length} tesseract core files copied`);

const lang = join(tessDest, 'eng.traineddata.gz');
mustExist(lang);
console.log('[prepare-assets] eng.traineddata.gz present (committed)');

// --- 2. PDF.js standard fonts ----------------------------------------------
const fontsSrc = join(nm, 'pdfjs-dist', 'standard_fonts');
const fontsDest = join(root, 'public', 'pdfjs', 'standard_fonts');
mustExist(fontsSrc);
mkdirSync(fontsDest, { recursive: true });
cpSync(fontsSrc, fontsDest, { recursive: true });
console.log('[prepare-assets] pdf.js standard fonts copied to public/pdfjs/standard_fonts/');
