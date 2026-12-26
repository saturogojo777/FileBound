import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

describe('PWA shell', () => {
  it('ships a valid standalone manifest themed to the design', () => {
    const manifest = JSON.parse(read('public/manifest.webmanifest')) as {
      name: string;
      display: string;
      theme_color: string;
      background_color: string;
      icons: { src: string }[];
    };
    expect(manifest.name).toContain('FileBound');
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color.toUpperCase()).toBe('#22505A');
    expect(manifest.background_color.toUpperCase()).toBe('#F3F1EC');
    for (const icon of manifest.icons) {
      expect(existsSync(join(process.cwd(), 'public', icon.src))).toBe(true);
    }
  });

  it('service worker precaches the shell and an offline fallback', () => {
    const sw = read('public/sw.js');
    for (const url of ['/', '/privacy/', '/about/', '/offline/', '/manifest.webmanifest']) {
      expect(sw).toContain(`'${url}'`);
    }
    expect(sw).toContain("caches.match('/offline/')");
  });

  it('service worker never handles non-GET or cross-origin requests (your files are never fetched)', () => {
    const sw = read('public/sw.js');
    expect(sw).toContain("request.method !== 'GET'");
    expect(sw).toContain('url.origin !== self.location.origin');
  });

  it('layout registers the service worker in production builds only', () => {
    const layout = read('src/layouts/Layout.astro');
    expect(layout).toContain('import.meta.env.PROD');
    expect(layout).toContain("navigator.serviceWorker.register('/sw.js')");
  });
});
