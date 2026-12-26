import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { protectPdf, unlockPdf } from '../lib/security';
import { loadPdf, probePdf } from '../lib/pdf';
import { extractTextByPage } from '../lib/pdfjs';
import { makeTextPdf, initGhostscriptNode } from './helpers';

const PLAIN = () =>
  makeTextPdf([
    { text: 'Secret spike text', width: 612, height: 792 },
    { text: 'Second secret', width: 612, height: 792 },
  ]);

describe('protectPdf (AES-256 via @cantoo/pdf-lib)', () => {
  it('round-trips with user and owner passwords in pdf-lib', async () => {
    const enc = await protectPdf(await PLAIN(), {
      userPassword: 'open123',
      ownerPassword: 'owner123',
      permissions: { printing: 'highResolution', copying: true, modifying: false },
    });
    expect((await loadPdf(enc, { password: 'open123' })).getPageCount()).toBe(2);
    expect((await loadPdf(enc, { password: 'owner123' })).getPageCount()).toBe(2);
    await expect(loadPdf(enc, { password: 'wrong' })).rejects.toThrow(/password/i);
    await expect(loadPdf(enc)).rejects.toThrow(/password/i);
  });

  it('is opened independently by PDF.js (cross-reader interop)', async () => {
    const enc = await protectPdf(await PLAIN(), { userPassword: 'open123' });
    const pages = await extractTextByPage(enc, { password: 'open123' });
    expect(pages[0]).toContain('Secret spike text');
    await expect(extractTextByPage(enc, { password: 'nope' })).rejects.toThrow();
    await expect(extractTextByPage(enc)).rejects.toThrow();
  });

  it('is decrypted independently by Ghostscript (-sPDFPassword)', async () => {
    const enc = await protectPdf(await PLAIN(), {
      userPassword: 'open123',
      ownerPassword: 'owner123',
    });
    const gs = await initGhostscriptNode();
    gs.FS.writeFile('/enc.pdf', new Uint8Array(enc));
    gs.callMain([
      '-sDEVICE=pdfwrite',
      '-dCompatibilityLevel=1.5',
      '-dNOPAUSE',
      '-dBATCH',
      '-dQUIET',
      '-sPDFPassword=open123',
      '-sOutputFile=/out.pdf',
      '/enc.pdf',
    ]);
    const out = gs.FS.readFile('/out.pdf');
    expect(out.byteLength).toBeGreaterThan(0);
    const doc = await PDFDocument.load(out.slice(0));
    expect(doc.getPageCount()).toBe(2);
  }, 60_000);

  it('requires a password', async () => {
    await expect(protectPdf(await PLAIN(), {})).rejects.toThrow(/Enter a password/);
  });

  it('owner-only protection opens freely but reports encrypted', async () => {
    const enc = await protectPdf(await PLAIN(), { userPassword: '', ownerPassword: 'owneronly' });
    const info = await probePdf(enc);
    expect(info.isEncrypted).toBe(true);
    expect(info.needsPassword).toBe(false);
    expect(info.pageCount).toBe(2);
    const pages = await extractTextByPage(enc);
    expect(pages[0]).toContain('Secret spike text');
  });

  it('probe reports needsPassword for user-password files', async () => {
    const enc = await protectPdf(await PLAIN(), { userPassword: 'open123' });
    const info = await probePdf(enc);
    expect(info).toMatchObject({ isEncrypted: true, needsPassword: true, pageCount: null });
  });
});

describe('unlockPdf', () => {
  it('removes protection with the correct password (stock-loadable result)', async () => {
    const enc = await protectPdf(await PLAIN(), {
      userPassword: 'open123',
      ownerPassword: 'owner123',
    });
    const unlocked = await unlockPdf(enc, 'open123');
    const info = await probePdf(unlocked);
    expect(info).toMatchObject({ pageCount: 2, isEncrypted: false, needsPassword: false });
    const pages = await extractTextByPage(unlocked);
    expect(pages.join(' ')).toContain('Second secret');
  });

  it('also unlocks with the owner password', async () => {
    const enc = await protectPdf(await PLAIN(), {
      userPassword: 'open123',
      ownerPassword: 'owner123',
    });
    const unlocked = await unlockPdf(enc, 'owner123');
    expect((await probePdf(unlocked)).pageCount).toBe(2);
  });

  it('wrong password throws and never emits a file', async () => {
    const enc = await protectPdf(await PLAIN(), { userPassword: 'open123' });
    await expect(unlockPdf(enc, 'bad-guess')).rejects.toThrow(/password/i);
  });
});
