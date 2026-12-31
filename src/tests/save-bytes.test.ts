import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

// Capacitor plugins are stubbed: only the pure bytesToBase64 helper is
// exercised here (native chunked writing is covered by the device).
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Documents: 'DOCUMENTS', External: 'EXTERNAL', Data: 'DATA' },
  Filesystem: {},
}));
vi.mock('@capacitor/share', () => ({
  Share: { share: async () => undefined },
}));

const { bytesToBase64 } = await import('../ui/save');

function decodeBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

describe('bytesToBase64 (chunked encoding)', () => {
  it('encodes small inputs exactly as btoa does', () => {
    expect(bytesToBase64(new Uint8Array(0))).toBe('');
    expect(bytesToBase64(new Uint8Array([104, 101, 108, 108, 111]))).toBe('aGVsbG8=');
    expect(bytesToBase64(new Uint8Array([1]))).toBe('AQ==');
    expect(bytesToBase64(new Uint8Array([1, 2]))).toBe('AQI=');
    expect(bytesToBase64(new Uint8Array([1, 2, 3]))).toBe('AQID');
  });

  it('round-trips arbitrary bytes across chunk boundaries', () => {
    // Sizes straddle the 3*16384 encoding slice (and its ±1 edges):
    // a slice length that is not a multiple of 3 would corrupt output.
    for (const size of [49151, 49152, 49153, 98304, 300_001]) {
      const bytes = new Uint8Array(randomBytes(size));
      expect(decodeBase64(bytesToBase64(bytes))).toEqual(bytes);
    }
  });
});
