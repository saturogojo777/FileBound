import { describe, expect, it } from 'vitest';
import { FileBoundError } from '../lib/errors';
import { getPdfInfo, loadPdf, organizePdf, probePdf } from '../lib/pdf';
import { protectPdf } from '../lib/security';
import { canvasPng, makeTextPdf } from './helpers';

/**
 * Phase 4 corpus: hostile/odd inputs every tool must fail kindly on
 * (non-PDF renamed .pdf, truncated files, empty uploads, wrong
 * passwords, very large page counts). Real-engine paths (scanned
 * images, photo-heavy, AES-256 interop) live in compress/ocr/security
 * suites.
 */
describe('corpus: malformed inputs fail with friendly errors', () => {
  it('rejects an empty file', async () => {
    await expect(probePdf(new Uint8Array(0))).rejects.toMatchObject({
      code: 'INVALID_PDF',
    } satisfies Partial<FileBoundError>);
  });

  it('rejects a PNG renamed as .pdf', async () => {
    const png = canvasPng(10, 10, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 10, 10);
    });
    await expect(probePdf(png)).rejects.toMatchObject({ code: 'INVALID_PDF' });
  });

  it('rejects a header-only "PDF"', async () => {
    const fake = new TextEncoder().encode(
      '%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n',
    );
    await expect(probePdf(fake)).rejects.toThrow();
  });

  it('rejects a severely truncated real PDF (0-page zombie parse)', async () => {
    const real = await makeTextPdf([{ text: 'will be cut', width: 612, height: 792 }]);
    const truncated = real.slice(0, 200);
    await expect(probePdf(truncated)).rejects.toMatchObject({ code: 'INVALID_PDF' });
    await expect(loadPdf(truncated)).rejects.toMatchObject({ code: 'INVALID_PDF' });
  });

  it('tolerates a PDF missing only its xref/trailer (parser reconstruction)', async () => {
    // pdf-lib (like most viewers) rebuilds the xref from the object
    // streams when the trailer is cut — content intact, so accepting
    // it is correct reader behaviour, not corruption.
    const real = await makeTextPdf([{ text: 'still readable', width: 612, height: 792 }]);
    const truncated = real.slice(0, Math.floor(real.length * 0.35));
    const info = await probePdf(truncated);
    expect(info.pageCount).toBe(1);
  });

  it('rejects plain text renamed .pdf', async () => {
    const text = new TextEncoder().encode('Dear diary, this is not a PDF at all. '.repeat(50));
    await expect(loadPdf(text)).rejects.toMatchObject({ code: 'INVALID_PDF' });
  });
});

describe('corpus: password & scale handling', () => {
  it('wrong password surfaces PASSWORD_INCORRECT (not a crash)', async () => {
    const plain = await makeTextPdf([{ text: 'locked away', width: 612, height: 792 }]);
    const enc = await protectPdf(plain, {
      userPassword: 'correct-horse',
      ownerPassword: 'owner-1',
    });
    const err = await getPdfInfo(enc, { password: 'wrong-horse' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FileBoundError);
    expect((err as FileBoundError).code).toBe('PASSWORD_INCORRECT');
    // …and the right password still works afterwards.
    expect((await getPdfInfo(enc, { password: 'correct-horse' })).pageCount).toBe(1);
  });

  it('organises a 300-page document (reverse order) correctly', async () => {
    const specs = Array.from({ length: 300 }, (_, i) => ({
      text: `page-${i}`,
      width: 200 + (i % 7) * 10,
      height: 300,
    }));
    const bytes = await makeTextPdf(specs);
    const reversed = Array.from({ length: 300 }, (_, i) => 299 - i);
    const out = await organizePdf(bytes, { order: reversed });
    const info = await probePdf(out);
    expect(info.pageCount).toBe(300);
    // Spot-check first/last pages landed correctly.
    const doc = await loadPdf(out);
    expect(doc.getPage(0).getSize().width).toBe(200 + (299 % 7) * 10);
    expect(doc.getPage(299).getSize().width).toBe(200);
  }, 60_000);
});
