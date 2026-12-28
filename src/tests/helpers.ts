/* Test-only helpers. Uses @napi-rs/canvas (devDependency) to rasterise
 * fixtures under Node; never imported by the browser bundle. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { createCanvas } from '@napi-rs/canvas';
import { PDFDict, PDFDocument, PDFName, StandardFonts, degrees, rgb } from '@cantoo/pdf-lib';
import type { GsModuleLike } from '../lib/compress';

export interface TextPageSpec {
  text: string;
  width?: number;
  height?: number;
  rotation?: number;
}

/** PDF with distinctive page sizes/text so order operations are observable. */
export async function makeTextPdf(specs: TextPageSpec[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const spec of specs) {
    const page = doc.addPage([spec.width ?? 612, spec.height ?? 792]);
    page.drawText(spec.text, {
      x: 40,
      y: (spec.height ?? 792) - 80,
      size: 16,
      font,
      color: rgb(0, 0, 0),
    });
    if (spec.rotation) page.setRotation(degrees(spec.rotation));
  }
  return doc.save();
}

export async function pageShapes(
  bytes: Uint8Array,
): Promise<{ width: number; height: number; rotation: number }[]> {
  const doc = await PDFDocument.load(bytes.slice(0), { updateMetadata: false });
  return doc.getPages().map((p) => {
    const { width, height } = p.getSize();
    return { width, height, rotation: p.getRotation().angle };
  });
}

export function canvasPng(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): Uint8Array {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  draw(ctx);
  return new Uint8Array(canvas.toBuffer('image/png'));
}

export function textImagePng(lines: string[], width = 1400, height = 420): Uint8Array {
  return canvasPng(width, height, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#000000';
    ctx.font = '72px sans-serif';
    lines.forEach((line, i) => ctx.fillText(line, 40, 170 + i * 140));
  });
}

/**
 * Photo-like fixture: PDF pages embedding a big random-noise image
 * (incompressible, like a real scan/photo). Uses crypto randomness —
 * a seeded LCG's low bytes compress unrealistically well (spike lesson).
 */
export async function makeNoiseImagePdf(
  pages = 2,
  width = 1700,
  height = 2200,
): Promise<Uint8Array> {
  const png = canvasPng(width, height, (ctx) => {
    const img = ctx.createImageData(width, height);
    img.data.set(randomBytes(img.data.length));
    ctx.putImageData(img, 0, 0);
  });
  const doc = await PDFDocument.create();
  const embedded = await doc.embedPng(png);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([612, 792]);
    page.drawImage(embedded, { x: 0, y: 0, width: 612, height: 792 });
  }
  return doc.save();
}

/** Mixed fixture: one page drawing both an image and real text. */
export async function makeMixedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const embedded = await doc.embedJpg(TINY_JPEG);
  const page = doc.addPage([612, 792]);
  page.drawImage(embedded, { x: 0, y: 0, width: 612, height: 792 });
  page.drawText('mixed content', { x: 40, y: 700, size: 16, font, color: rgb(0, 0, 0) });
  return doc.save();
}

/**
 * Challan-like fixture: the page image is drawn only through a Form
 * XObject (page content invokes the form; the form invokes the image).
 */
export async function makeFormWrappedImagePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const embedded = await doc.embedJpg(TINY_JPEG);
  const page = doc.addPage([612, 792]);
  const ctx = doc.context;
  const formResources = ctx.obj({
    XObject: ctx.obj({ Im1: embedded.ref }),
  }) as PDFDict;
  const formStream = ctx.flateStream('q\n612 0 0 792 0 0 cm\n/Im1 Do\nQ\n');
  formStream.dict.set(PDFName.of('Type'), PDFName.of('XObject'));
  formStream.dict.set(PDFName.of('Subtype'), PDFName.of('Form'));
  formStream.dict.set(PDFName.of('BBox'), ctx.obj([0, 0, 612, 792]));
  formStream.dict.set(PDFName.of('Resources'), formResources);
  const formRef = ctx.register(formStream);
  page.node.set(
    PDFName.of('Resources'),
    ctx.obj({ XObject: ctx.obj({ Fm1: formRef }) }) as PDFDict,
  );
  page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream('q\n/Fm1 Do\nQ\n')));
  return doc.save();
}

/** 1x1 white JPEG (valid embeddable fixture). */
export const TINY_JPEG: Uint8Array = new Uint8Array(
  Buffer.from(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAADH/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==',
    'base64',
  ),
);

/**
 * Initialise Ghostscript-WASM the Node way (instantiateWasm from bytes).
 * The browser Worker instead streams gs.wasm via locateFile + ?url;
 * the Emscripten glue otherwise tries fetch() on a filesystem path.
 */
export async function initGhostscriptNode(): Promise<GsModuleLike> {
  const gsDir = join(process.cwd(), 'node_modules/@jspawn/ghostscript-wasm');
  const initGs = createRequire(import.meta.url)('@jspawn/ghostscript-wasm/gs.js') as (
    opts: never,
  ) => Promise<GsModuleLike>;
  const wasmBytes = readFileSync(join(gsDir, 'gs.wasm'));
  let mod: GsModuleLike | null = null;
  // Mirror the browser worker: the glue binds console.log once at factory
  // call time, so patch it first and forward "Page N" lines (printed per
  // page with -dQUIET off) to the module's progress hook.
  const originalLog = console.log;
  console.log = (...args: unknown[]) => {
    const text = args.map(String).join(' ');
    const m = /^Page (\d+)$/.exec(text.trim());
    if (m) mod?.onProgressPage?.(Number(m[1]));
    originalLog.apply(console, args);
  };
  const promise = initGs({
    instantiateWasm(imports: never, success: (i: unknown, m: unknown) => void) {
      void WebAssembly.instantiate(wasmBytes, imports as never).then((r) =>
        success(r.instance, r.module),
      );
      return {};
    },
  } as never);
  return promise.then(
    (resolved) => {
      mod = resolved;
      console.log = originalLog;
      return resolved;
    },
    (err: unknown) => {
      console.log = originalLog;
      throw err;
    },
  );
}
