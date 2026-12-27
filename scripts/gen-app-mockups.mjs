#!/usr/bin/env node
/**
 * FileBound mobile-app UI mockups (design exploration, Phase 5+).
 *
 * Renders four phone screens (Home / Compress / Merge / OCR) plus a
 * presentation board, in the paper/desk design system, using
 * @napi-rs/canvas with the self-hosted Fraunces/Inter fonts — so all
 * text is pixel-perfect (unlike AI-generated mockup art).
 * Output: design/mobile-app/{home,compress,merge,ocr,board}.png
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'design', 'mobile-app');
mkdirSync(outDir, { recursive: true });

const reg = (p, f) => GlobalFonts.registerFromPath(join(root, p), f);
reg('node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2', 'FrauncesVar');
reg('node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-italic.woff2', 'FrauncesIt');
reg('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'InterVar');

const PAPER = '#F3F1EC';
const CARD = '#FBFAF6';
const INK = '#1B1E22';
const ACCENT = '#22505A';
const ACCENT_DEEP = '#193E46';
const RULE = '#D9D2C4';
const BRICK = '#A33B2E';
const SUCCESS = '#2F6B4F';
const TINT = 'rgba(34,80,90,0.08)';

const SW = 390; // logical screen width
const SH = 844; // logical screen height
const SS = 2; // supersample

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function text(ctx, str, x, y, font, color, align = 'left') {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(str, x, y);
  ctx.textAlign = 'left';
}

function wrap(ctx, str, maxWidth) {
  const words = str.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

/* ---------- icons (24-unit box, scaled) ---------- */
function icon(ctx, name, cx, cy, s, color) {
  const u = s / 24;
  ctx.save();
  ctx.translate(cx - 12 * u, cy - 12 * u);
  ctx.scale(u, u);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const L = (x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
  const P = (pts) => { ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]); ctx.stroke(); };
  switch (name) {
    case 'compress': // arrows pointing inward
      L(12, 3, 12, 9); P([8.5, 6.5, 12, 10, 15.5, 6.5]);
      L(12, 21, 12, 15); P([8.5, 17.5, 12, 14, 15.5, 17.5]);
      L(5, 12, 19, 12);
      break;
    case 'merge':
      rr(ctx, 3, 3, 12, 12, 3); ctx.stroke();
      rr(ctx, 9, 9, 12, 12, 3); ctx.stroke();
      break;
    case 'split':
      rr(ctx, 4, 4, 16, 16, 2.5); ctx.stroke();
      ctx.setLineDash([2.2, 2.2]); L(12, 4, 12, 20); ctx.setLineDash([]);
      break;
    case 'image':
      rr(ctx, 3.5, 4.5, 17, 15, 2.5); ctx.stroke();
      ctx.beginPath(); ctx.arc(8.5, 9.5, 2, 0, Math.PI * 2); ctx.stroke();
      P([4.5, 19, 10, 12.5, 14, 16, 16.8, 13.5, 19.5, 19]);
      break;
    case 'watermark':
      ctx.font = '600 13px FrauncesVar';
      ctx.textAlign = 'center';
      ctx.fillText('Aa', 12, 16.5);
      ctx.textAlign = 'left';
      break;
    case 'shield':
      P([12, 3, 19, 5.5, 19, 11, 17.5, 17, 12, 21, 6.5, 17, 5, 11, 5, 5.5]);
      P([9, 11.5, 11.2, 13.8, 15.5, 9]);
      break;
    case 'rotate':
      ctx.beginPath(); ctx.arc(12, 12, 7.5, -0.6, Math.PI * 1.65); ctx.stroke();
      P([17.8, 4.2, 19.6, 8.2, 15.6, 7.6]);
      break;
    case 'ocr':
      P([4, 8, 4, 4, 8, 4]); P([16, 4, 20, 4, 20, 8]);
      P([20, 16, 20, 20, 16, 20]); P([8, 20, 4, 20, 4, 16]);
      L(8, 9.5, 16, 9.5); L(8, 13, 14.5, 13); L(8, 16.5, 16, 16.5);
      break;
    case 'lock':
      rr(ctx, 5.5, 10.5, 13, 9.5, 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(12, 10.5, 3.8, Math.PI, 0); ctx.stroke();
      ctx.beginPath(); ctx.arc(12, 15.2, 1.5, 0, Math.PI * 2); ctx.fill();
      break;
    case 'search':
      ctx.beginPath(); ctx.arc(10.5, 10.5, 5.5, 0, Math.PI * 2); ctx.stroke();
      L(14.5, 14.5, 20, 20);
      break;
    case 'home':
      P([4.5, 11, 12, 4.5, 19.5, 11]); P([6.5, 9.5, 6.5, 19.5, 17.5, 19.5, 17.5, 9.5]);
      break;
    case 'grid':
      for (const [x, y] of [[4.5, 4.5], [13.5, 4.5], [4.5, 13.5], [13.5, 13.5]]) { rr(ctx, x, y, 6, 6, 1.6); ctx.stroke(); }
      break;
    case 'folder':
      P([4, 5.5, 10, 5.5, 12, 8, 20, 8, 20, 19, 4, 19]);
      break;
    case 'gear':
      ctx.beginPath(); ctx.arc(12, 12, 3.4, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        L(12 + Math.cos(a) * 5.4, 12 + Math.sin(a) * 5.4, 12 + Math.cos(a) * 8.2, 12 + Math.sin(a) * 8.2);
      }
      break;
    case 'chevL':
      P([14.5, 5, 8, 12, 14.5, 19]);
      break;
    case 'chevR':
      P([9.5, 5, 16, 12, 9.5, 19]);
      break;
    case 'plus':
      L(12, 5, 12, 19); L(5, 12, 19, 12);
      break;
    case 'db': // document (filled look via stroke)
      P([7, 3.5, 15, 3.5, 19, 7.5, 19, 20.5, 7, 20.5, 7, 3.5]);
      P([15, 3.5, 15, 7.5, 19, 7.5]);
      break;
    default:
      ctx.beginPath(); ctx.arc(12, 12, 8, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

/* ---------- shared chrome ---------- */
function statusBar(ctx) {
  text(ctx, '9:41', 26, 30, '600 15px InterVar', INK);
  // signal bars
  ctx.fillStyle = INK;
  let x = SW - 96;
  for (let i = 0; i < 4; i++) {
    const h = 4 + i * 3;
    rr(ctx, x, 24 - h / 2 + 6, 3.4, h, 1);
    ctx.fill();
    x += 6;
  }
  // wifi arcs
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  for (const r of [3.4, 6.4, 9.4]) {
    ctx.beginPath();
    ctx.arc(SW - 58, 26, r, Math.PI * 1.25, Math.PI * 1.75);
    ctx.stroke();
  }
  // battery
  rr(ctx, SW - 42, 19, 22, 11, 3.5);
  ctx.strokeStyle = 'rgba(27,30,34,0.45)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = INK;
  rr(ctx, SW - 40, 21, 15, 7, 2);
  ctx.fill();
  ctx.fillRect(SW - 18.5, 22.5, 2, 4);
}

const TABS = [
  ['home', 'Home'],
  ['grid', 'All Tools'],
  ['folder', 'Files'],
  ['gear', 'Settings'],
];

function tabBar(ctx, activeIdx) {
  const y = SH - 66;
  ctx.fillStyle = CARD;
  ctx.fillRect(0, y, SW, 66);
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, y + 0.5);
  ctx.lineTo(SW, y + 0.5);
  ctx.stroke();
  TABS.forEach(([name, label], i) => {
    const cx = (SW / 4) * i + SW / 8;
    const color = i === activeIdx ? ACCENT : 'rgba(27,30,34,0.45)';
    icon(ctx, name, cx, y + 22, 23, color);
    text(ctx, label, cx, y + 50, `${i === activeIdx ? '600' : '500'} 11px InterVar`, color, 'center');
  });
}

function toolHeader(ctx, eyebrow, title, sub) {
  // back button
  icon(ctx, 'chevL', 36, 68, 22, INK);
  ctx.font = '600 12px InterVar';
  ctx.fillStyle = ACCENT;
  try { ctx.letterSpacing = '2.5px'; } catch {}
  ctx.fillText(eyebrow.toUpperCase(), 20, 112);
  try { ctx.letterSpacing = '0px'; } catch {}
  text(ctx, title, 20, 150, '600 33px FrauncesVar', INK);
  text(ctx, sub, 20, 176, '400 14.5px InterVar', 'rgba(27,30,34,0.62)');
}

function primaryButton(ctx, x, y, w, label, rightChip) {
  ctx.fillStyle = ACCENT;
  rr(ctx, x, y, w, 56, 28);
  ctx.fill();
  ctx.fillStyle = PAPER;
  ctx.font = '600 17px InterVar';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2 - (rightChip ? 24 : 0), y + 35);
  ctx.textAlign = 'left';
  if (rightChip) {
    ctx.font = '600 13px InterVar';
    const tw = ctx.measureText(rightChip).width;
    const cw = tw + 22;
    ctx.fillStyle = 'rgba(243,241,236,0.22)';
    rr(ctx, x + w - cw - 10, y + 14, cw, 28, 14);
    ctx.fill();
    ctx.fillStyle = PAPER;
    ctx.fillText(rightChip, x + w - cw - 10 + 11, y + 33);
  }
}

function docBadge(ctx, x, y, s) {
  ctx.fillStyle = CARD;
  rr(ctx, x, y, s * 0.72, s, 5);
  ctx.fill();
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // folded corner
  ctx.fillStyle = PAPER;
  ctx.beginPath();
  ctx.moveTo(x + s * 0.72 - 13, y);
  ctx.lineTo(x + s * 0.72, y + 13);
  ctx.lineTo(x + s * 0.72 - 13, y + 13);
  ctx.closePath();
  ctx.fill();
  text(ctx, 'PDF', x + s * 0.36, y + s * 0.68, '700 13px InterVar', BRICK, 'center');
}

const TOOLS = [
  ['compress', 'Compress PDF', 'Make it smaller'],
  ['merge', 'Merge PDF', 'Bind files together'],
  ['split', 'Split PDF', 'Pull pages out'],
  ['image', 'Images to PDF', 'Photos into pages'],
  ['watermark', 'Watermark', 'Stamp every page'],
  ['shield', 'Protect & Unlock', 'Passwords, locally'],
];

/* ---------- Screen 1: Home ---------- */
function paintHome(ctx) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, SW, SH);
  statusBar(ctx);

  // header row
  ctx.fillStyle = ACCENT;
  rr(ctx, 20, 52, 40, 40, 11);
  ctx.fill();
  text(ctx, 'FB', 40, 79, '600 18px FrauncesVar', PAPER, 'center');
  text(ctx, 'FileBound', 72, 79, '600 24px FrauncesVar', INK);
  icon(ctx, 'gear', SW - 40, 72, 22, 'rgba(27,30,34,0.65)');

  // headline
  text(ctx, 'Your desk,', 20, 152, '600 38px FrauncesVar', INK);
  ctx.font = '600 38px FrauncesIt';
  ctx.fillStyle = ACCENT;
  ctx.fillText('in your pocket.', 20, 196);

  ctx.font = '400 15px InterVar';
  ctx.fillStyle = 'rgba(27,30,34,0.65)';
  const sub = wrap(ctx, 'All 8 PDF tools — offline and private. Your files never leave this device.', SW - 40);
  sub.forEach((line, i) => ctx.fillText(line, 20, 230 + i * 21));

  // privacy pill
  ctx.fillStyle = TINT;
  rr(ctx, 20, 282, SW - 40, 42, 21);
  ctx.fill();
  icon(ctx, 'lock', 44, 303, 17, ACCENT_DEEP);
  text(ctx, 'On-device only — nothing uploads, ever', 62, 308, '600 13.5px InterVar', ACCENT_DEEP);

  // search
  ctx.fillStyle = CARD;
  rr(ctx, 20, 338, SW - 40, 48, 14);
  ctx.fill();
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  icon(ctx, 'search', 44, 362, 19, 'rgba(27,30,34,0.4)');
  text(ctx, 'Search tools…', 64, 367, '400 15px InterVar', 'rgba(27,30,34,0.45)');

  // section label
  text(ctx, 'ALL TOOLS', 20, 422, '600 12px InterVar', ACCENT);
  text(ctx, '8 tools · free forever', SW - 20, 422, '500 12px InterVar', 'rgba(27,30,34,0.5)', 'right');

  // tool rows
  let y = 434;
  for (const [ic, name, tag] of TOOLS) {
    ctx.fillStyle = CARD;
    rr(ctx, 20, y, SW - 40, 62, 16);
    ctx.fill();
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.fillStyle = TINT;
    rr(ctx, 32, y + 9, 44, 44, 12);
    ctx.fill();
    icon(ctx, ic, 54, y + 31, 24, ACCENT);
    text(ctx, name, 92, y + 28, '600 16.5px InterVar', INK);
    text(ctx, tag, 92, y + 48, '400 13px InterVar', 'rgba(27,30,34,0.55)');
    icon(ctx, 'chevR', SW - 44, y + 31, 18, 'rgba(27,30,34,0.35)');
    y += 70;
  }

  // bottom fade (implies scroll)
  const grad = ctx.createLinearGradient(0, SH - 170, 0, SH - 66);
  grad.addColorStop(0, 'rgba(243,241,236,0)');
  grad.addColorStop(1, 'rgba(243,241,236,0.92)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, SH - 170, SW, 104);

  tabBar(ctx, 0);
}

/* ---------- Screen 2: Compress ---------- */
function paintCompress(ctx) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, SW, SH);
  statusBar(ctx);
  toolHeader(ctx, '01 · Make it smaller', 'Compress PDF', 'Same look, smaller file — recompressed on-device.');

  // file card
  ctx.fillStyle = CARD;
  rr(ctx, 20, 204, SW - 40, 78, 16);
  ctx.fill();
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 1.1;
  ctx.stroke();
  docBadge(ctx, 36, 218, 46);
  text(ctx, 'report-final.pdf', 104, 240, '600 16px InterVar', INK);
  text(ctx, '24.6 MB · 18 pages', 104, 262, '400 13px InterVar', 'rgba(27,30,34,0.55)');
  text(ctx, '×', SW - 42, 234, '400 24px InterVar', 'rgba(27,30,34,0.45)', 'center');

  text(ctx, 'QUALITY', 20, 322, '600 12px InterVar', ACCENT);

  const options = [
    ['Screen', '72 dpi · smallest — best for email & screens', false],
    ['eBook', '150 dpi · balanced size and readability', true],
    ['Print', '300 dpi · high quality, larger file', false],
    ['Prepress', '300+ dpi · maximum quality, largest file', false],
  ];
  let y = 336;
  for (const [name, desc, sel] of options) {
    ctx.fillStyle = sel ? TINT : CARD;
    rr(ctx, 20, y, SW - 40, 62, 14);
    ctx.fill();
    ctx.strokeStyle = sel ? ACCENT : RULE;
    ctx.lineWidth = sel ? 2 : 1.1;
    ctx.stroke();
    // radio
    ctx.beginPath();
    ctx.arc(SW - 52, y + 31, 11, 0, Math.PI * 2);
    if (sel) {
      ctx.fillStyle = ACCENT;
      ctx.fill();
      ctx.fillStyle = PAPER;
      ctx.beginPath();
      ctx.arc(SW - 52, y + 31, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(27,30,34,0.35)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    text(ctx, name, 38, y + 27, '600 16px InterVar', INK);
    text(ctx, desc, 38, y + 48, '400 12.5px InterVar', 'rgba(27,30,34,0.58)');
    y += 72;
  }

  ctx.font = '400 12.5px InterVar';
  ctx.fillStyle = 'rgba(27,30,34,0.5)';
  wrap(ctx, 'The compression engine (~16 MB) downloads once, then works fully offline.', SW - 40)
    .forEach((line, i) => ctx.fillText(line, 20, y + 16 + i * 17));

  primaryButton(ctx, 20, SH - 66 - 72, SW - 40, 'Compress file', 'est. −62%');
  tabBar(ctx, 1);
}

/* ---------- Screen 3: Merge ---------- */
function paintMerge(ctx) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, SW, SH);
  statusBar(ctx);
  toolHeader(ctx, '02 · Bind files together', 'Merge PDF', 'Add PDFs in order. Drag the handles to rearrange.');

  // dropzone
  ctx.fillStyle = CARD;
  ctx.setLineDash([7, 6]);
  rr(ctx, 20, 204, SW - 40, 104, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(34,80,90,0.55)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = ACCENT;
  ctx.beginPath();
  ctx.arc(SW / 2, 240, 19, 0, Math.PI * 2);
  ctx.fill();
  icon(ctx, 'plus', SW / 2, 240, 20, PAPER);
  text(ctx, 'Add PDFs', SW / 2, 282, '600 16px InterVar', INK, 'center');
  text(ctx, 'Files · Photos · Drive', SW / 2, 300, '400 12.5px InterVar', 'rgba(27,30,34,0.55)', 'center');

  const files = [
    ['cover-letter.pdf', '0.4 MB · 1 page', 'Cover'],
    ['appendix-a.pdf', '9.8 MB · 22 pages', 'Data'],
    ['signatures.pdf', '8.0 MB · 18 pages', 'Sign'],
  ];
  let y = 330;
  for (const [name, meta] of files) {
    ctx.fillStyle = CARD;
    rr(ctx, 20, y, SW - 40, 66, 15);
    ctx.fill();
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 1.1;
    ctx.stroke();
    // thumb
    ctx.fillStyle = '#FFFFFF';
    rr(ctx, 34, y + 9, 36, 48, 4);
    ctx.fill();
    ctx.strokeStyle = RULE;
    ctx.stroke();
    ctx.fillStyle = 'rgba(27,30,34,0.28)';
    for (let i = 0; i < 4; i++) ctx.fillRect(40, y + 20 + i * 8, i === 3 ? 15 : 24, 3.4);
    text(ctx, name, 86, y + 30, '600 15px InterVar', INK);
    text(ctx, meta, 86, y + 51, '400 12.5px InterVar', 'rgba(27,30,34,0.55)');
    // grip dots
    ctx.fillStyle = 'rgba(27,30,34,0.35)';
    for (const dx of [0, 9]) for (const dy of [0, 9, 18]) {
      ctx.beginPath();
      ctx.arc(SW - 52 + dx, y + 24 + dy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    y += 76;
  }

  text(ctx, '3 files · 41 pages · 18.2 MB', 20, y + 8, '500 13px InterVar', 'rgba(27,30,34,0.55)');

  primaryButton(ctx, 20, SH - 66 - 72, SW - 40, 'Merge PDFs', null);
  tabBar(ctx, 1);
}

/* ---------- Screen 4: OCR ---------- */
function paintOcr(ctx) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, SW, SH);
  statusBar(ctx);
  toolHeader(ctx, '08 · Scans become text', 'OCR', 'Scanned pages become searchable text.');

  // scanned page preview
  const px = 64;
  const py = 204;
  const pw = SW - 128;
  const ph = 330;
  ctx.fillStyle = 'rgba(27,30,34,0.10)';
  rr(ctx, px + 6, py + 10, pw, ph, 8);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  rr(ctx, px, py, pw, ph, 8);
  ctx.fill();
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  text(ctx, 'SCAN_001 · 300 DPI', px + 22, py + 36, '600 10.5px InterVar', 'rgba(27,30,34,0.45)');
  ctx.strokeStyle = 'rgba(27,30,34,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px + 22, py + 48);
  ctx.lineTo(px + pw - 22, py + 48);
  ctx.stroke();

  // fake scanned text lines + three highlighted recognitions
  const bars = [0.92, 0.78, 0.88, 0.6, 0.84, 0.7];
  let ly = py + 76;
  for (const f of bars) {
    ctx.fillStyle = 'rgba(27,30,34,0.16)';
    rr(ctx, px + 22, ly, pw * f - 30, 9, 4.5);
    ctx.fill();
    ly += 26;
  }
  ctx.font = '600 20px InterVar';
  let cursorX = px + 22;
  for (const w of ['FileBound', 'quick']) {
    const tw = ctx.measureText(w).width;
    ctx.fillStyle = 'rgba(34,80,90,0.20)';
    rr(ctx, cursorX - 4, py + 250 - 19, tw + 8, 27, 6);
    ctx.fill();
    text(ctx, w, cursorX, py + 250, '600 20px InterVar', INK);
    cursorX += tw + 18;
  }
  {
    const w = 'fox 12345';
    const tw = ctx.measureText(w).width;
    ctx.fillStyle = 'rgba(34,80,90,0.20)';
    rr(ctx, px + 22 - 4, py + 282 - 19, tw + 8, 27, 6);
    ctx.fill();
    text(ctx, w, px + 22, py + 282, '600 20px InterVar', INK);
  }
  ctx.fillStyle = 'rgba(27,30,34,0.16)';
  rr(ctx, px + 140, py + 266, pw * 0.55 - 60, 9, 4.5);
  ctx.fill();
  rr(ctx, px + 22, py + 300, pw * 0.8 - 30, 9, 4.5);
  ctx.fill();

  // done card
  const dy = py + ph + 26;
  ctx.fillStyle = CARD;
  rr(ctx, 20, dy, SW - 40, 74, 16);
  ctx.fill();
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.fillStyle = SUCCESS;
  ctx.beginPath();
  ctx.arc(56, dy + 37, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(47, dy + 37);
  ctx.lineTo(53.5, dy + 44);
  ctx.lineTo(66, dy + 29);
  ctx.stroke();
  text(ctx, 'Searchable PDF ready', 86, dy + 32, '600 16.5px InterVar', INK);
  text(ctx, '12 pages · 8,431 characters recognized', 86, dy + 54, '400 13px InterVar', 'rgba(27,30,34,0.58)');

  primaryButton(ctx, 20, dy + 94, SW - 40, 'Download searchable PDF', null);

  // secondary button
  ctx.fillStyle = CARD;
  rr(ctx, 20, dy + 164, SW - 40, 50, 25);
  ctx.fill();
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  text(ctx, 'Plain text (.txt)', SW / 2, dy + 196, '600 15px InterVar', INK, 'center');

  ctx.font = '400 12.5px InterVar';
  ctx.fillStyle = 'rgba(27,30,34,0.5)';
  wrap(ctx, 'Pages are images with a hidden text layer — your original stays untouched.', SW - 40)
    .forEach((line, i) => ctx.fillText(line, 20, dy + 244 + i * 17));

  tabBar(ctx, 1);
}

/* ---------- phone framing + composition ---------- */
function makeScreen(painter) {
  const c = createCanvas(SW * SS, SH * SS);
  const ctx = c.getContext('2d');
  ctx.scale(SS, SS);
  painter(ctx);
  return c;
}

function drawPhone(ctx, screen, x, y, w) {
  const h = (w * SH) / SW;
  const rOuter = w * 0.11;
  // shadow
  ctx.fillStyle = 'rgba(27,30,34,0.16)';
  rr(ctx, x + 12, y + 16, w, h, rOuter);
  ctx.fill();
  // frame
  ctx.fillStyle = INK;
  rr(ctx, x, y, w, h, rOuter);
  ctx.fill();
  // side buttons
  ctx.fillRect(x + w, y + h * 0.22, 4, h * 0.09);
  ctx.fillRect(x - 4, y + h * 0.18, 4, h * 0.05);
  ctx.fillRect(x - 4, y + h * 0.26, 4, h * 0.05);
  // screen (clipped)
  const inset = w * 0.028;
  ctx.save();
  rr(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, rOuter * 0.82);
  ctx.clip();
  ctx.drawImage(screen, x + inset, y + inset, w - inset * 2, h - inset * 2);
  ctx.restore();
  return h;
}

const screens = [
  ['home', paintHome, 'Home — all 8 tools'],
  ['compress', paintCompress, 'Compress — quality picker'],
  ['merge', paintMerge, 'Merge — reorder files'],
  ['ocr', paintOcr, 'OCR — searchable result'],
];
const canvases = screens.map(([, painter]) => makeScreen(painter));

// individual framed shots
for (let i = 0; i < screens.length; i++) {
  const pw = 820;
  const ph = (pw * SH) / SW;
  const c = createCanvas(pw + 120, ph + 120);
  const ctx = c.getContext('2d');
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, c.width, c.height);
  drawPhone(ctx, canvases[i], 60, 60, pw);
  writeFileSync(join(outDir, `${screens[i][0]}.png`), c.toBuffer('image/png'));
  console.log(`[mockups] design/mobile-app/${screens[i][0]}.png`);
}

// presentation board
{
  const BW = 3400;
  const BH = 1640;
  const board = createCanvas(BW, BH);
  const ctx = board.getContext('2d');
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, BW, BH);
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 28, BW - 56, BH - 56);

  ctx.fillStyle = ACCENT;
  ctx.font = '600 30px InterVar';
  try { ctx.letterSpacing = '6px'; } catch {}
  ctx.fillText('FILEBOUND · MOBILE APP', 84, 108);
  try { ctx.letterSpacing = '0px'; } catch {}
  text(ctx, 'Your desk, in your pocket.', 84, 196, '600 76px FrauncesVar', INK);
  text(ctx, 'Same 8 tools · same paper theme · 100% on-device — files never leave the phone.', 84, 248, '400 32px InterVar', 'rgba(27,30,34,0.62)');

  const phoneW = 560;
  const phoneH = (phoneW * SH) / SW;
  const gap = 64;
  const totalW = phoneW * 4 + gap * 3;
  let x = (BW - totalW) / 2;
  const y = 300;
  const labels = ['Home', 'Compress', 'Merge', 'OCR'];
  for (let i = 0; i < 4; i++) {
    drawPhone(ctx, canvases[i], x, y, phoneW);
    text(ctx, labels[i], x + phoneW / 2, y + phoneH + 56, '600 32px InterVar', 'rgba(27,30,34,0.7)', 'center');
    x += phoneW + gap;
  }
  writeFileSync(join(outDir, 'board.png'), board.toBuffer('image/png'));
  console.log('[mockups] design/mobile-app/board.png');
}
