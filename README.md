# FileBound

Free, open-source PDF tools that run **entirely in your browser**. Compress, merge, split,
convert images, watermark, protect, rearrange and OCR PDFs — your files are processed in memory
on your own device and are never uploaded anywhere. No accounts, no ads, no daily limits.

Licensed under **AGPL-3.0**. See `PLAN.md` for the full build plan and
`COMPETITIVE-STRATEGY.md` for the market analysis.

## Status

Phase 1 (project setup + design system + shell pages) is in progress, following `PLAN.md`.
Tools arrive one at a time in Phase 3. No PDF processing happens yet in this phase.

## Develop

```bash
npm install
npm run dev       # dev server on http://localhost:4321
npm run build     # static production build into dist/
npm run preview   # preview the production build
npm run typecheck # astro check
npm test          # vitest (design tokens, PWA shell, tool index)
npm run lint
```

## Privacy

There is no backend. Files are read into browser memory, processed with JavaScript/WebAssembly
libraries bundled with the site, and downloaded again. The service worker caches only the site's
own code for offline use — never your files. See the Privacy page on the site for details and a
60-second way to verify it yourself in your browser's Network tab.
