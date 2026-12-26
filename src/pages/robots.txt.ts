import type { APIRoute } from 'astro';

/**
 * robots.txt generated at build time so the Sitemap line carries the
 * real deployment origin (ASTRO_SITE) instead of a baked-in guess.
 * Without a configured site it degrades to a plain allow-all.
 */
export const GET: APIRoute = ({ site }) => {
  const lines = ['User-agent: *', 'Allow: /', ''];
  if (site) {
    lines.push(`Sitemap: ${new URL('/sitemap-index.xml', site).toString()}`);
  }
  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
