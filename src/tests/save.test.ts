import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextSavedName } from '../lib/download';

const mocks = vi.hoisted(() => ({
  writeFile: vi.fn(),
  stat: vi.fn(),
  requestPermissions: vi.fn(),
  share: vi.fn(),
}));

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Documents: 'DOCUMENTS', External: 'EXTERNAL', Data: 'DATA', Cache: 'CACHE' },
  Filesystem: mocks,
}));

vi.mock('@capacitor/share', () => ({
  Share: { share: mocks.share },
}));

import { saveBytesNative } from '../ui/save';

const notExists = () => Promise.reject(new Error('File does not exist'));

describe('nextSavedName', () => {
  it('returns the name unchanged when free', () => {
    expect(nextSavedName('report.pdf', new Set())).toBe('report.pdf');
  });

  it('adds (1), then (2), before the extension', () => {
    expect(nextSavedName('report.pdf', new Set(['report.pdf']))).toBe('report (1).pdf');
    expect(nextSavedName('report.pdf', new Set(['report.pdf', 'report (1).pdf']))).toBe(
      'report (2).pdf',
    );
  });

  it('handles names without extensions', () => {
    expect(nextSavedName('archive', new Set(['archive']))).toBe('archive (1)');
  });
});

describe('saveBytesNative', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requestPermissions.mockResolvedValue({ permissions: { publicStorage: 'granted' } });
    mocks.stat.mockImplementation(notExists);
    mocks.share.mockResolvedValue(undefined);
    mocks.writeFile.mockImplementation(async (opts: { path: string }) => ({
      uri: `file:///storage/${opts.path}`,
    }));
  });

  it('writes to Documents and opens the share sheet', async () => {
    const res = await saveBytesNative('aGVsbG8=', 'report.pdf');
    expect(mocks.requestPermissions).toHaveBeenCalledTimes(1);
    expect(mocks.writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'FileBound/report.pdf', directory: 'DOCUMENTS' }),
    );
    expect(mocks.share).toHaveBeenCalledWith(expect.objectContaining({ title: 'report.pdf' }));
    expect(res).toMatchObject({
      name: 'report.pdf',
      directory: 'Documents',
      folderPath: 'Documents/FileBound',
    });
  });

  it('never overwrites: skips to (1), (2) when names are taken', async () => {
    const taken = new Set(['FileBound/report.pdf', 'FileBound/report (1).pdf']);
    mocks.stat.mockImplementation(async (opts: { path: string }) => {
      if (taken.has(opts.path)) return { type: 'file', size: 10, mtime: 0, uri: 'x' };
      throw new Error('nope');
    });
    const res = await saveBytesNative('aGVsbG8=', 'report.pdf');
    expect(res.name).toBe('report (2).pdf');
    expect(mocks.writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'FileBound/report (2).pdf' }),
    );
  });

  it('falls back to app-specific External storage when Documents fails', async () => {
    mocks.writeFile.mockImplementation(async (opts: { directory: string }) => {
      if (opts.directory === 'DOCUMENTS') throw new Error('Permission denied');
      return { uri: 'file:///external/FileBound/report.pdf' };
    });
    const res = await saveBytesNative('aGVsbG8=', 'report.pdf');
    expect(res.directory).toBe('External');
    // Fallback location must be reportable so the UI can tell the user
    // the file is in (hidden) app-specific storage, not Documents.
    expect(res.folderPath).toBe('Android/data/com.filebound.app/files/FileBound');
    expect(mocks.writeFile).toHaveBeenCalledTimes(2);
  });

  it('throws a friendly error when every target fails', async () => {
    mocks.writeFile.mockRejectedValue(new Error('disk full'));
    await expect(saveBytesNative('aGVsbG8=', 'report.pdf')).rejects.toThrow(
      /Could not save the file on this device/,
    );
  });
});
