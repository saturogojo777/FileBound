// Node test environment polyfills for pdf.js (legacy build).
// Browsers provide DOMMatrix natively; Node needs @napi-rs/canvas's copy.
// @napi-rs/canvas is a devDependency used ONLY by tests/fixtures — it is
// never bundled into the browser build.
import { DOMMatrix } from '@napi-rs/canvas';

(globalThis as Record<string, unknown>).DOMMatrix ??= DOMMatrix;
