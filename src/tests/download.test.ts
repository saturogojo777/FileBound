import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => false),
  saveBytesNative: vi.fn(async () => ({
    name: 'x.pdf',
    uri: 'file:///x',
    directory: 'Documents' as const,
    folderPath: 'Documents/FileBound',
  })),
  bytesToBase64: vi.fn(() => 'BASE64DATA'),
  saveBytesNativeBytes: vi.fn(async () => ({
    name: 'x.pdf',
    uri: 'file:///x',
    directory: 'Documents' as const,
    folderPath: 'Documents/FileBound',
  })),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: mocks.isNativePlatform },
}));

vi.mock('../ui/save', () => ({
  saveBytesNative: mocks.saveBytesNative,
  bytesToBase64: mocks.bytesToBase64,
  saveBytesNativeBytes: mocks.saveBytesNativeBytes,
}));

import { downloadBytes } from '../ui/files';

interface AnchorStub {
  href: string;
  download: string;
  click: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
}

function stubAnchorDom() {
  const anchor: AnchorStub = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
  const appendChild = vi.fn();
  vi.stubGlobal('document', { createElement: () => anchor, body: { appendChild } });
  vi.stubGlobal('window', { setTimeout: () => 0 });
  const createObjectURL = vi.fn(() => 'blob:fake-url');
  const revokeObjectURL = vi.fn();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  return { anchor, appendChild, createObjectURL, revokeObjectURL };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  mocks.isNativePlatform.mockReturnValue(false);
});

describe('downloadBytes', () => {
  it('routes to the native save on Capacitor native', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    const { anchor } = stubAnchorDom();
    const bytes = new Uint8Array([1, 2, 3]);
    downloadBytes(bytes, 'merged.pdf');
    await flush();
    // Native path uses the chunked writer with raw bytes (no whole-file
    // base64 string through the bridge).
    expect(mocks.saveBytesNativeBytes).toHaveBeenCalledWith(bytes, 'merged.pdf');
    expect(mocks.bytesToBase64).not.toHaveBeenCalled();
    expect(mocks.saveBytesNative).not.toHaveBeenCalled();
    expect(anchor.click).not.toHaveBeenCalled();
  });

  it('falls back to the anchor download when the native save fails', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.saveBytesNativeBytes.mockRejectedValueOnce(new Error('disk full'));
    const { anchor, createObjectURL } = stubAnchorDom();
    downloadBytes(new Uint8Array([9]), 'x.zip', 'application/zip');
    await flush();
    await flush();
    expect(anchor.click).toHaveBeenCalledTimes(1);
    expect(anchor.download).toBe('x.zip');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('uses the anchor download off-native (web)', async () => {
    const { anchor } = stubAnchorDom();
    downloadBytes(new Uint8Array([7, 7]), 'page.pdf');
    expect(mocks.saveBytesNative).not.toHaveBeenCalled();
    expect(mocks.saveBytesNativeBytes).not.toHaveBeenCalled();
    expect(anchor.click).toHaveBeenCalledTimes(1);
    expect(anchor.href).toBe('blob:fake-url');
    expect(anchor.download).toBe('page.pdf');
  });
});
