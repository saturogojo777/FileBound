#!/usr/bin/env node
/**
 * Generate the small fixture PDFs used by the Playwright privacy suite
 * (tests/e2e). Run once after install (needs @napi-rs/canvas, a devDep):
 *   node scripts/gen-fixtures.mjs
 * Fixtures are committed; regenerate only if the tools' intake changes.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { createCanvas } from '@napi-rs/canvas';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'tests', 'fixtures');
mkdirSync(outDir, { recursive: true });

async function textPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const line of ['Fixture page one', 'Fixture page two', 'Fixture page three']) {
    const page = doc.addPage([612, 792]);
    page.drawText(line, { x: 48, y: 700, size: 20, font, color: rgb(0, 0, 0) });
  }
  return doc;
}

async function scannedPdf() {
  // A "scan": black text rendered to an image, embedded full-page.
  const canvas = createCanvas(1240, 1754);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 1240, 1754);
  ctx.fillStyle = '#111111';
  ctx.font = '64px sans-serif';
  ctx.fillText('Scanned fixture text', 80, 260);
  ctx.fillText('The quick brown fox', 80, 380);
  const png = canvas.toBuffer('image/png');
  const doc = await PDFDocument.create();
  const img = await doc.embedPng(png);
  const page = doc.addPage([595, 842]);
  page.drawImage(img, { x: 0, y: 0, width: 595, height: 842 });
  return doc;
}

const sample = await textPdf();
writeFileSync(join(outDir, 'sample.pdf'), await sample.save());
console.log('tests/fixtures/sample.pdf written');

const scanned = await scannedPdf();
writeFileSync(join(outDir, 'scanned.pdf'), await scanned.save());
console.log('tests/fixtures/scanned.pdf written');

{
  const canvas = createCanvas(800, 600);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f3f1ec';
  ctx.fillRect(0, 0, 800, 600);
  ctx.fillStyle = '#22505a';
  ctx.font = '48px sans-serif';
  ctx.fillText('Fixture image', 60, 140);
  writeFileSync(join(outDir, 'sample.png'), canvas.toBuffer('image/png'));
  console.log('tests/fixtures/sample.png written');
}

const locked = await textPdf();
locked.encrypt({
  userPassword: 'test1234',
  ownerPassword: 'test1234',
  algorithm: 'AES-256',
});
writeFileSync(join(outDir, 'locked.pdf'), await locked.save({ useObjectStreams: false }));
console.log('tests/fixtures/locked.pdf written (password: test1234)');
