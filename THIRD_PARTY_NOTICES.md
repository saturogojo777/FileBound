# Third-party notices

FileBound itself is licensed under **AGPL-3.0** (see `LICENSE`). This file
records the third-party components it uses, their licences, and the role
each plays. It is updated as dependencies land (Phase 2 adds the PDF
engines). Nothing listed here is a paid API, paid SDK, or paid service.

## Runtime (bundled into the built site)

| Component                                            | Licence     | Role                                                         |
| ---------------------------------------------------- | ----------- | ------------------------------------------------------------ |
| Astro                                                | MIT         | Static site framework                                        |
| @astrojs/react                                       | MIT         | React islands integration                                    |
| React / ReactDOM                                     | MIT         | Tool-page interactivity (Phase 3+)                           |
| Tailwind CSS (`tailwindcss`, `@tailwindcss/postcss`) | MIT         | Utility styling via PostCSS (see note in `astro.config.mjs`) |
| @fontsource-variable/fraunces                        | SIL OFL 1.1 | Self-hosted Fraunces variable font (display serif)           |
| @fontsource-variable/inter                           | SIL OFL 1.1 | Self-hosted Inter variable font (body/UI)                    |

## Development only (not distributed in the build output)

TypeScript (Apache-2.0); Vitest, ESLint, Prettier and their plugins,
@astrojs/check, @types/* (MIT).

## Planned for Phase 2 (approved decisions, not yet bundled)

| Component                | Licence      | Role                                                                       |
| ------------------------ | ------------ | -------------------------------------------------------------------------- |
| @cantoo/pdf-lib          | MIT          | PDF editing + AES-256 protect/unlock                                       |
| pdfjs-dist (PDF.js)      | Apache-2.0   | Rendering thumbnails/previews                                              |
| @jspawn/ghostscript-wasm | **AGPL-3.0** | Compression engine (Worker) — licence-compatible with FileBound's AGPL-3.0 |
| tesseract.js             | Apache-2.0   | OCR engine (Worker), self-hosted trained data                              |
| jszip                    | MIT          | ZIP packaging for multi-file outputs                                       |

Full licence texts for npm components ship inside `node_modules/<pkg>/`
(`LICENSE` files) in development and are available from the npm registry;
font OFL texts ship with the @fontsource packages.
