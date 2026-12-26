#!/usr/bin/env node
/**
 * Copy self-hosted Tesseract.js browser assets into public/tesseract/.
 *
 * Why: the OCR tool must never call a CDN (privacy + offline). The
 * browser worker bundle and the LSTM core (.wasm.js glue + .wasm) are
 * copied from node_modules; eng.traineddata.gz is committed in the repo
 * (source: tesseract-ocr/tessdata_fast eng.traineddata, gzipped -9).
 *
 * Run automatically via the predev/prebuild npm hooks. Generated files
 * are gitignored except eng.traineddata.gz.
 */
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');
const dest = join(root, 'public', 'tesseract');
const coreDest = join(dest, 'core');

mkdirSync(coreDest, { recursive: true });

const workerSrc = join(nm, 'tesseract.js', 'dist', 'worker.min.js');
if (!existsSync(workerSrc)) {
  console.error(`[prepare-tesseract] missing ${workerSrc} — run npm install first.`);
  process.exit(1);
}
cpSync(workerSrc, join(dest, 'worker.min.js'));
console.log('[prepare-tesseract] worker.min.js copied');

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
  if (!existsSync(src)) {
    console.error(`[prepare-tesseract] missing ${src}`);
    process.exit(1);
  }
  cpSync(src, join(coreDest, file));
}
console.log(`[prepare-tesseract] ${coreFiles.length} core files copied to public/tesseract/core/`);

if (!existsSync(join(dest, 'eng.traineddata.gz'))) {
  console.error(
    '[prepare-tesseract] eng.traineddata.gz is missing from public/tesseract/ (it is committed — check git status).',
  );
  process.exit(1);
}
console.log('[prepare-tesseract] eng.traineddata.gz present (committed).');
