/**
 * FileBound logo generator — Concept A ("Straight Stack") master artwork.
 *
 * One geometry drives every asset: SVG masters (web), PWA icons, Android
 * launcher icons (legacy + adaptive foreground at full 432px + monochrome
 * vector layer), and the light/dark splash screens. The "F" is a
 * hand-authored outlined path (F_OPS below) — no font/text elements — so
 * it renders identically everywhere and at tiny sizes.
 *
 * Run: node scripts/gen-app-icons.mjs   (needs @napi-rs/canvas)
 */
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const resDir = join(root, 'android/app/src/main/res');

/* ------------------------------------------------------------------ *
 * Master artwork (512-unit space).
 * Deep-teal tile, two upright stacked sheets, bold slab-serif F.
 * ------------------------------------------------------------------ */
const TEAL = '#22505A';
const TEAL_DARK = '#193E46';
const PAPER = '#FBFAF6';
const PAPER_BG = '#F3F1EC';
const DARK_BG = '#14161A';

/** F outline ops. Local box: x -16..190, y 0..260 (centre 87, 130). */
const F_OPS = [
  ['M', -8, 0],
  ['H', 190],
  ['V', 38],
  ['H', 44],
  ['V', 104],
  ['H', 150],
  ['V', 138],
  ['H', 44],
  ['V', 226],
  ['H', 62],
  ['V', 260],
  ['H', -16],
  ['V', 226],
  ['H', 0],
  ['V', 38],
  ['H', -8],
  ['Z'],
];
const F_CX = 87;
const F_CY = 130;

/** Sheets in 512 space. */
const SHEET_W = 184;
const SHEET_H = 225;
const SHEET_R = 26;
const BACK = { cx: 212, cy: 204, fill: TEAL_DARK };
const FRONT = { cx: 264, cy: 266, fill: PAPER };
const F_SCALE = 0.646;
const F_AT = { cx: 262, cy: 266 };

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Trace the F outline onto a canvas ctx already scaled to 512-space. */
function traceF(ctx, scale, cx, cy) {
  const ox = cx - F_CX * scale;
  const oy = cy - F_CY * scale;
  let px = 0;
  let py = 0;
  ctx.beginPath();
  for (const op of F_OPS) {
    if (op[0] === 'M') {
      px = ox + op[1] * scale;
      py = oy + op[2] * scale;
      ctx.moveTo(px, py);
    } else if (op[0] === 'H') {
      px = ox + op[1] * scale;
      ctx.lineTo(px, py);
    } else if (op[0] === 'V') {
      py = oy + op[1] * scale;
      ctx.lineTo(px, py);
    } else {
      ctx.closePath();
    }
  }
}

/** Absolute SVG path data for the F at a given transform. */
function fPathData(scale, cx, cy) {
  const ox = cx - F_CX * scale;
  const oy = cy - F_CY * scale;
  const n = (v) => Math.round(v * 100) / 100;
  const parts = [];
  for (const op of F_OPS) {
    if (op[0] === 'M') parts.push(`M${n(ox + op[1] * scale)} ${n(oy + op[2] * scale)}`);
    else if (op[0] === 'H') parts.push(`H${n(ox + op[1] * scale)}`);
    else if (op[0] === 'V') parts.push(`V${n(oy + op[1] * scale)}`);
    else parts.push('Z');
  }
  return parts.join(' ');
}

/** Draw the two sheets + F. ctx must be scaled so 1 unit = 512-space unit. */
function drawSheets(ctx, sheetsScale = 1) {
  ctx.save();
  ctx.translate(256, 256);
  ctx.scale(sheetsScale, sheetsScale);
  ctx.translate(-256, -256);

  ctx.fillStyle = BACK.fill;
  rr(ctx, BACK.cx - SHEET_W / 2, BACK.cy - SHEET_H / 2, SHEET_W, SHEET_H, SHEET_R);
  ctx.fill();

  ctx.fillStyle = FRONT.fill;
  rr(ctx, FRONT.cx - SHEET_W / 2, FRONT.cy - SHEET_H / 2, SHEET_W, SHEET_H, SHEET_R);
  ctx.fill();

  ctx.fillStyle = TEAL;
  traceF(ctx, F_SCALE, F_AT.cx, F_AT.cy);
  ctx.fill();
  ctx.restore();
}

/** Render the full mark at `size` px. tile: 'inset' | 'bleed' | 'none'. */
function renderMark(size, { tile = 'inset', sheetsScale = 1 } = {}) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.scale(size / 512, size / 512);
  if (tile !== 'none') {
    const inset = tile === 'inset' ? 512 * 0.04 : 0;
    ctx.fillStyle = TEAL;
    rr(ctx, inset, inset, 512 - inset * 2, 512 - inset * 2, 512 * 0.22);
    ctx.fill();
  }
  drawSheets(ctx, sheetsScale);
  return canvas;
}

const bufferOf = (canvas) => canvas.toBuffer('image/png');

function writePng(rel, canvas) {
  writeFileSync(join(root, rel), bufferOf(canvas));
  console.log(`[icons] ${rel}`);
}

/* ------------------------------------------------------------------ *
 * SVG masters (web) — same geometry, F as outlined path data.
 * ------------------------------------------------------------------ */
function masterSVG() {
  const f = fPathData(F_SCALE, F_AT.cx, F_AT.cy);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="FileBound">
  <rect x="20.48" y="20.48" width="471.04" height="471.04" rx="112.64" fill="${TEAL}"/>
  <rect x="${BACK.cx - SHEET_W / 2}" y="${BACK.cy - SHEET_H / 2}" width="${SHEET_W}" height="${SHEET_H}" rx="${SHEET_R}" fill="${TEAL_DARK}"/>
  <rect x="${FRONT.cx - SHEET_W / 2}" y="${FRONT.cy - SHEET_H / 2}" width="${SHEET_W}" height="${SHEET_H}" rx="${SHEET_R}" fill="${PAPER}"/>
  <path d="${f}" fill="${TEAL}"/>
</svg>
`;
}

/* ------------------------------------------------------------------ *
 * Android monochrome vector (108dp viewport, silhouette paths).
 * ------------------------------------------------------------------ */
function monochromeXML() {
  // Adaptive fg mapping: sheets scaled 1.18 about (256,256), then 512 -> 108.
  const S = 1.18;
  const map = (x, y) => {
    const gx = 256 + (x - 256) * S;
    const gy = 256 + (y - 256) * S;
    return [Math.round(((gx * 108) / 512) * 100) / 100, Math.round(((gy * 108) / 512) * 100) / 100];
  };
  const rect = (cx, cy, w, h) => {
    const [x1, y1] = map(cx - w / 2, cy - h / 2);
    const [x2, y2] = map(cx + w / 2, cy + h / 2);
    return `M${x1} ${y1}H${x2}V${y2}H${x1}Z`;
  };
  const fScale = (F_SCALE * S * 108) / 512;
  const [fcx, fcy] = map(F_AT.cx, F_AT.cy);
  // Specialise fPathData math through the same transform:
  const ox = fcx - F_CX * fScale;
  const oy = fcy - F_CY * fScale;
  const n = (v) => Math.round(v * 100) / 100;
  const parts = [];
  for (const op of F_OPS) {
    if (op[0] === 'M') parts.push(`M${n(ox + op[1] * fScale)} ${n(oy + op[2] * fScale)}`);
    else if (op[0] === 'H') parts.push(`H${n(ox + op[1] * fScale)}`);
    else if (op[0] === 'V') parts.push(`V${n(oy + op[1] * fScale)}`);
    else parts.push('Z');
  }
  const d = [
    rect(BACK.cx, BACK.cy, SHEET_W, SHEET_H),
    rect(FRONT.cx, FRONT.cy, SHEET_W, SHEET_H),
    parts.join(' '),
  ].join('');
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#FFFFFF"
        android:pathData="${d}" />
</vector>
`;
}

/* ------------------------------------------------------------------ *
 * Splash screens: redraw light + dark variants for every existing
 * drawable* folder, keeping each file's canvas size and tile placement
 * (measured from the current art's teal-tile bounding box).
 * ------------------------------------------------------------------ */
function measureTile(img) {
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, img.width, img.height);
  let minX = Infinity,
    minY = Infinity,
    maxX = -1,
    maxY = -1;
  // Sample every 4th pixel — enough for a bounding box.
  for (let y = 0; y < img.height; y += 4) {
    for (let x = 0; x < img.width; x += 4) {
      const i = (y * img.width + x) * 4;
      // teal tile ≈ (34, 80, 90)
      if (
        Math.abs(data[i] - 34) < 22 &&
        Math.abs(data[i + 1] - 80) < 22 &&
        Math.abs(data[i + 2] - 90) < 22
      ) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

async function genSplashes() {
  const tileCanvas = renderMark(620, { tile: 'inset' });
  const dirs = readdirSync(resDir).filter(
    (d) => d.startsWith('drawable') && !d.includes('night') && !d.includes('v24'),
  );
  let count = 0;
  for (const dir of dirs) {
    const srcPath = join(resDir, dir, 'splash.png');
    let img;
    try {
      img = await loadImage(readFileSync(srcPath));
    } catch {
      continue;
    }
    const box = measureTile(img);
    if (!(box.w > 0)) continue;
    for (const dark of [false, true]) {
      const canvas = createCanvas(img.width, img.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = dark ? DARK_BG : PAPER_BG;
      ctx.fillRect(0, 0, img.width, img.height);
      ctx.drawImage(tileCanvas, box.x, box.y, box.w, box.h);
      // aapt2 qualifier order: orientation, then night, then density
      // (drawable-night-port-xxxhdpi and drawable-port-xxxhdpi-night
      // are both rejected; drawable-port-night-xxxhdpi is valid).
      const outDir = dark
        ? join(
            resDir,
            dir === 'drawable'
              ? 'drawable-night'
              : dir.replace(/^(drawable-(?:port|land))-(\w+)$/, '$1-night-$2'),
          )
        : join(resDir, dir);
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, 'splash.png'), bufferOf(canvas));
      count++;
    }
  }
  console.log(`[icons] splash screens: ${count} files (light + dark)`);
}

/* ------------------------------------------------------------------ */
async function main() {
  // Web / PWA assets.
  mkdirSync(join(root, 'public/icons'), { recursive: true });
  writeFileSync(join(root, 'public/icon.svg'), masterSVG());
  writeFileSync(join(root, 'public/favicon.svg'), masterSVG());
  console.log('[icons] public/icon.svg + public/favicon.svg (master)');
  writePng('public/icons/icon-192.png', renderMark(192));
  writePng('public/icons/icon-512.png', renderMark(512));
  writePng(
    'public/icons/icon-maskable-512.png',
    renderMark(512, { tile: 'bleed', sheetsScale: 0.8 }),
  );
  writePng('public/apple-touch-icon.png', renderMark(180, { tile: 'bleed', sheetsScale: 0.92 }));

  // Android legacy launcher icons (system masks them on modern launchers).
  const densities = [
    ['mdpi', 48],
    ['hdpi', 72],
    ['xhdpi', 96],
    ['xxhdpi', 144],
    ['xxxhdpi', 192],
  ];
  for (const [name, px] of densities) {
    const dir = join(resDir, `mipmap-${name}`);
    mkdirSync(dir, { recursive: true });
    const legacy = renderMark(px, { tile: 'bleed' });
    writeFileSync(join(dir, 'ic_launcher.png'), bufferOf(legacy));
    writeFileSync(join(dir, 'ic_launcher_round.png'), bufferOf(legacy));
    // Adaptive foreground: 108dp canvas per density, sheets only.
    writeFileSync(
      join(dir, 'ic_launcher_foreground.png'),
      bufferOf(renderMark(px * 2.25, { tile: 'none', sheetsScale: 1.18 })),
    );
    console.log(`[icons] android mipmap-${name}`);
  }

  // Monochrome vector layer + adaptive-icon XML + teal background colour.
  writeFileSync(join(resDir, 'drawable/ic_launcher_monochrome.xml'), monochromeXML());
  const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
`;
  const anydpi = join(resDir, 'mipmap-anydpi-v26');
  mkdirSync(anydpi, { recursive: true });
  writeFileSync(join(anydpi, 'ic_launcher.xml'), adaptive);
  writeFileSync(join(anydpi, 'ic_launcher_round.xml'), adaptive);
  writeFileSync(
    join(resDir, 'values/ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${TEAL}</color>\n</resources>\n`,
  );
  console.log('[icons] adaptive-icon XML + monochrome + background colour');

  await genSplashes();
  console.log('[icons] done');
}

await main();
