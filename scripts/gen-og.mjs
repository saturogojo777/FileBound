#!/usr/bin/env node
/**
 * Generate Open Graph / social preview images (1200×630) in the paper
 * theme: public/og/default.png + one per tool (public/og/<slug>.png).
 *
 * Rendering uses @napi-rs/canvas (devDependency) with the self-hosted
 * Fraunces/Inter variable fonts from node_modules — the same faces the
 * site ships. Run once after `npm install`; PNGs are committed.
 * Keep the TOOLS list in sync with src/data/tools.ts.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'og');
mkdirSync(outDir, { recursive: true });

const ok1 = GlobalFonts.registerFromPath(
  join(root, 'node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2'),
  'FrauncesVar',
);
const ok2 = GlobalFonts.registerFromPath(
  join(root, 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'),
  'InterVar',
);
if (!ok1 || !ok2) {
  console.error('[gen-og] font registration failed — is @fontsource-variable installed?');
  process.exit(1);
}

const PAPER = '#F3F1EC';
const CARD = '#FBFAF6';
const INK = '#1B1E22';
const ACCENT = '#22505A';
const RULE = '#D9D2C4';

const TOOLS = [
  {
    slug: 'compress',
    numeral: '01',
    name: 'Compress PDF',
    tagline: 'Make it smaller',
    blurb: 'Shrink a PDF for email or upload — real image recompression, right in your browser.',
  },
  {
    slug: 'merge',
    numeral: '02',
    name: 'Merge PDF',
    tagline: 'Bind files together',
    blurb: 'Combine several PDFs into one document, in the order you choose.',
  },
  {
    slug: 'split',
    numeral: '03',
    name: 'Split PDF',
    tagline: 'Pull pages out',
    blurb: 'Extract page ranges — or every page — as clean, separate PDFs.',
  },
  {
    slug: 'images-to-pdf',
    numeral: '04',
    name: 'Images to PDF',
    tagline: 'Photos into pages',
    blurb: 'Turn JPG, PNG or WebP images into a tidy PDF on A4, Letter, or fit-to-image pages.',
  },
  {
    slug: 'watermark',
    numeral: '05',
    name: 'Watermark',
    tagline: 'Stamp every page',
    blurb: 'Lay a text or image watermark across your pages — diagonal, centred, or tiled.',
  },
  {
    slug: 'protect',
    numeral: '06',
    name: 'Protect & Unlock',
    tagline: 'Passwords, locally',
    blurb:
      'Add an AES-256 open password — or remove one you know — without your file leaving the device.',
  },
  {
    slug: 'rotate-reorder',
    numeral: '07',
    name: 'Rotate & Reorder',
    tagline: 'Arrange the pages',
    blurb:
      'See every page as a thumbnail. Drag to reorder, rotate the strays, delete or extract pages.',
  },
  {
    slug: 'ocr',
    numeral: '08',
    name: 'OCR',
    tagline: 'Scans become text',
    blurb:
      'Make scanned pages searchable: recognise the text and add a hidden, selectable text layer.',
  },
];

function wrapText(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawCard({ eyebrow, headline, blurb }) {
  const W = 1200;
  const H = 630;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // Paper background + thin inset frame.
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 2;
  ctx.strokeRect(26, 26, W - 52, H - 52);

  // The tilted "sheet" card.
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate((-1.6 * Math.PI) / 180);
  ctx.translate(-W / 2, -H / 2);
  const cardX = 120;
  const cardY = 84;
  const cardW = W - 240;
  const cardH = H - 168;
  ctx.fillStyle = 'rgba(27,30,34,0.10)';
  ctx.fillRect(cardX + 10, cardY + 14, cardW, cardH);
  ctx.fillStyle = CARD;
  ctx.fillRect(cardX, cardY, cardW, cardH);
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 2;
  ctx.strokeRect(cardX, cardY, cardW, cardH);

  const tx = cardX + 64;
  let y = cardY + 84;

  // Eyebrow.
  ctx.fillStyle = ACCENT;
  ctx.font = '600 25px InterVar';
  try {
    ctx.letterSpacing = '4px';
  } catch {
    /* older canvas: no letter-spacing, still fine */
  }
  ctx.fillText(eyebrow.toUpperCase(), tx, y);
  try {
    ctx.letterSpacing = '0px';
  } catch {
    /* ignore */
  }
  y += 34;

  // Headline (Fraunces), up to two lines.
  ctx.fillStyle = INK;
  ctx.font = '600 84px FrauncesVar';
  const headLines = wrapText(ctx, headline, cardW - 128).slice(0, 2);
  for (const line of headLines) {
    y += 88;
    ctx.fillText(line, tx, y);
  }
  y += 26;

  // Teal accent rule.
  ctx.fillStyle = ACCENT;
  ctx.fillRect(tx, y, 120, 7);
  y += 46;

  // Blurb (Inter), up to two lines.
  ctx.fillStyle = 'rgba(27,30,34,0.72)';
  ctx.font = '400 32px InterVar';
  const blurbLines = wrapText(ctx, blurb, cardW - 128).slice(0, 2);
  for (const line of blurbLines) {
    ctx.fillText(line, tx, y);
    y += 42;
  }

  // Seal: teal disc with FB monogram, top-right of the card.
  const sealX = cardX + cardW - 86;
  const sealY = cardY + 78;
  ctx.beginPath();
  ctx.arc(sealX, sealY, 52, 0, Math.PI * 2);
  ctx.fillStyle = ACCENT;
  ctx.fill();
  ctx.fillStyle = PAPER;
  ctx.font = '600 40px FrauncesVar';
  ctx.textAlign = 'center';
  ctx.fillText('FB', sealX, sealY + 14);
  ctx.textAlign = 'left';

  ctx.restore();

  // Footer strip.
  ctx.fillStyle = 'rgba(27,30,34,0.55)';
  ctx.font = '500 25px InterVar';
  ctx.fillText('Free · Private · Runs entirely in your browser', 64, H - 58);

  return canvas.toBuffer('image/png');
}

const jobs = [
  {
    file: 'default.png',
    eyebrow: 'FileBound — free PDF tools',
    headline: 'Your PDFs never leave your desk.',
    blurb:
      'Compress, merge, split, watermark, protect, rotate and OCR — entirely in your browser. No uploads, no ads.',
  },
  ...TOOLS.map((t) => ({
    file: `${t.slug}.png`,
    eyebrow: `FileBound · ${t.numeral} — ${t.tagline}`,
    headline: t.name,
    blurb: t.blurb,
  })),
];

for (const job of jobs) {
  const png = drawCard(job);
  writeFileSync(join(outDir, job.file), png);
  console.log(`[gen-og] public/og/${job.file} (${Math.round(png.length / 1024)} KB)`);
}
