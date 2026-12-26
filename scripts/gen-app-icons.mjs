/**
 * Generates PWA app icons (192 / 512 / maskable / apple-touch) matching
 * public/icon.svg: deep-teal rounded square, two stacked paper sheets,
 * serif "F". Run: node scripts/gen-app-icons.mjs
 * Output: public/icons/*.png + public/apple-touch-icon.png (committed).
 */
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');

const fontOk = GlobalFonts.registerFromPath(
  join(root, 'node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2'),
  'FrauncesVar',
);
if (!fontOk) {
  console.error('[gen-app-icons] Fraunces registration failed — run npm install first.');
  process.exit(1);
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawIcon(size, { bleed = false } = {}) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const inset = bleed ? 0 : size * 0.04;
  const radius = bleed ? 0 : size * 0.22;

  ctx.fillStyle = '#22505A';
  rr(ctx, inset, inset, size - inset * 2, size - inset * 2, radius);
  ctx.fill();

  // Stacked paper sheets, tilted as one group.
  ctx.save();
  ctx.translate(size / 2, size / 2);
  if (bleed) ctx.scale(0.8, 0.8); // maskable safe zone
  ctx.rotate(-0.13);
  ctx.fillStyle = '#193E46';
  rr(ctx, -size * 0.19, -size * 0.17, size * 0.36, size * 0.44, size * 0.05);
  ctx.fill();
  ctx.fillStyle = '#FBFAF6';
  rr(ctx, -size * 0.11, -size * 0.25, size * 0.36, size * 0.44, size * 0.05);
  ctx.fill();
  ctx.restore();

  // Serif F on the front sheet.
  ctx.fillStyle = '#22505A';
  ctx.font = `600 ${Math.round(size * 0.3)}px FrauncesVar`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('F', size * 0.575, size * 0.49);

  return canvas.toBuffer('image/png');
}

const iconsDir = join(root, 'public/icons');
mkdirSync(iconsDir, { recursive: true });

const outputs = [
  ['public/icons/icon-192.png', drawIcon(192)],
  ['public/icons/icon-512.png', drawIcon(512)],
  ['public/icons/icon-maskable-512.png', drawIcon(512, { bleed: true })],
  ['public/apple-touch-icon.png', drawIcon(180, { bleed: true })],
];

for (const [rel, buf] of outputs) {
  writeFileSync(join(root, rel), buf);
  console.log(`[app-icons] ${rel} (${buf.length} bytes)`);
}
