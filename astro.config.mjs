// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';

// Tailwind CSS v4 is wired through PostCSS (postcss.config.mjs) rather than
// the Vite plugin: Astro 6.4's bundled Vite (rolldown-based) is incompatible
// with @tailwindcss/vite 4.x's plugin API ("Missing field tsconfigPaths").
// The PostCSS integration produces identical utilities/theme output.

// Cloudflare Pages is the approved launch host (free tier). `site` is set at
// deploy time via ASTRO_SITE if a custom domain is configured; the build is
// valid without it.
const site = process.env.ASTRO_SITE || undefined;

export default defineConfig({
  ...(site ? { site } : {}),
  // Sitemap only when a deployment origin is configured (ASTRO_SITE):
  // absolute loc URLs are meaningless with a placeholder/localhost site.
  integrations: [react(), ...(site ? [sitemap()] : [])],
  // Bind 0.0.0.0 so the dev/preview server is reachable behind proxies
  // (e.g. sandboxed live previews), not only via localhost.
  server: { host: true, port: 4321 },
  preview: { host: true, port: 4321 },
  vite: {
    worker: { format: 'es' },
    server: { allowedHosts: true },
    optimizeDeps: { exclude: ['pdfjs-dist'] },
  },
});
