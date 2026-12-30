import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  decodePDFRawStream,
  degrees,
} from '@cantoo/pdf-lib';
import type { PDFObject } from '@cantoo/pdf-lib';
import { FileBoundError, isPasswordErrorMessage, toFriendlyError } from './errors';

export interface PdfInfo {
  pageCount: number | null;
  /** True when the document carries encryption (even owner-only). */
  isEncrypted: boolean;
  /** True when a password is required just to open it. */
  needsPassword: boolean;
  /**
   * True when every page is a scanned image: pages draw only image
   * XObjects (directly or through Form XObjects), no text is drawn
   * anywhere, and no font is ever selected for text. Conservative —
   * anything undecidable reads false.
   */
  isImageOnly: boolean;
  size: number;
  /**
   * Human-readable damage warning when raw-structure checks fail
   * (missing %%EOF, implausible startxref, missing header). Absent when
   * the file is structurally sound. Advisory only — never blocks.
   */
  warning?: string;
}

export interface LoadOptions {
  password?: string;
}

/**
 * Load a PDF with @cantoo/pdf-lib. Unlike stock pdf-lib, the cantoo fork
 * genuinely decrypts when a password is supplied (Phase 2 spike verified
 * against PDF.js + Ghostscript). We never use `ignoreEncryption` to fake
 * decryption — encrypted input without the password fails loudly.
 */
export async function loadPdf(bytes: Uint8Array, options: LoadOptions = {}): Promise<PDFDocument> {
  const attempt = (password?: string) =>
    PDFDocument.load(bytes, {
      ...(password !== undefined ? { password } : {}),
      updateMetadata: false,
    });
  const checked = async (promise: Promise<PDFDocument>): Promise<PDFDocument> => {
    const doc = await promise;
    if (doc.getPageCount() === 0) {
      // pdf-lib's tolerant parser can "recover" a severely truncated
      // file into a 0-page zombie. No real producer emits those —
      // treat as damaged rather than letting tools emit empty PDFs.
      throw new FileBoundError(
        'INVALID_PDF',
        'That file doesn’t contain any readable pages — it is probably damaged or truncated.',
      );
    }
    return doc;
  };
  try {
    return await checked(attempt(options.password));
  } catch (err) {
    if (err instanceof FileBoundError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    // Owner-password-only files have an EMPTY user password: every real
    // reader opens them without asking. @cantoo's loader does not try
    // the empty password implicitly, so retry once with '' (Phase 2
    // security tests cover this). Only when the caller supplied no
    // explicit password.
    if (options.password === undefined && isPasswordErrorMessage(message)) {
      try {
        return await checked(attempt(''));
      } catch (retryErr) {
        if (retryErr instanceof FileBoundError) throw retryErr;
        // genuinely needs a password — reported below
      }
    }
    if (isPasswordErrorMessage(message)) {
      throw new FileBoundError(
        'PASSWORD_INCORRECT',
        'This PDF is password-protected, or the password is incorrect.',
      );
    }
    throw toFriendlyError(err);
  }
}

function decodeLatin1(bytes: Uint8Array): string {
  try {
    return new TextDecoder('iso-8859-1').decode(bytes);
  } catch {
    let out = '';
    for (const b of bytes) out += String.fromCharCode(b);
    return out;
  }
}

/**
 * Cheap structural sanity checks over raw bytes: a "%PDF-" header near
 * the start, a trailing %%EOF marker and a plausible startxref target.
 * pdf-lib's parser is deliberately tolerant — it happily "recovers"
 * truncated files into shorter documents — so these signals let the UI
 * warn instead of silently dropping pages. Heuristics only; they never
 * block a file (valid writers differ in trailing junk and xref styles).
 */
export function assessPdfStructure(bytes: Uint8Array): string[] {
  const issues: string[] = [];
  if (bytes.byteLength < 8) return ['file is too small to be a PDF'];
  const head = decodeLatin1(bytes.subarray(0, Math.min(bytes.byteLength, 1024)));
  if (!head.includes('%PDF-')) issues.push('missing "%PDF-" header');
  const tailStart = Math.max(0, bytes.byteLength - 1024 * 1024);
  const tail = decodeLatin1(bytes.subarray(tailStart));
  if (!tail.includes('%%EOF')) {
    issues.push('missing "%%EOF" end marker — the file is probably truncated');
  }
  const sxIndex = tail.lastIndexOf('startxref');
  if (sxIndex === -1) {
    issues.push('missing startxref cross-reference pointer');
  } else {
    const match = tail.slice(sxIndex).match(/^startxref\s*(\d+)/);
    const offset = match ? parseInt(match[1], 10) : Number.NaN;
    if (!Number.isFinite(offset) || offset < 0 || offset >= bytes.byteLength) {
      issues.push('startxref points outside the file');
    } else {
      const at = decodeLatin1(bytes.subarray(offset, Math.min(bytes.byteLength, offset + 64)));
      if (!/^\d+\s+\d+\s+obj\b/.test(at) && !at.startsWith('xref')) {
        issues.push('startxref does not point to a cross-reference table');
      }
    }
  }
  return issues;
}

/** One-sentence damage warning for the UI, or undefined when sound. */
export function structureWarning(bytes: Uint8Array): string | undefined {
  const issues = assessPdfStructure(bytes);
  if (issues.length === 0) return undefined;
  return `This file looks damaged or incomplete (${issues.join('; ')}). It may be missing pages or content — tools will process whatever can be read.`;
}

/**
 * Remove indirect objects not reachable from the catalog/trailer.
 * copyPages can drag a donor's whole object graph into the new document
 * (measured: split parts as large as the entire source), so every
 * copy-built document is pruned before saving. Reachability walks the
 * catalog plus trailer Info/Encrypt roots through dicts, arrays and
 * stream dicts; content streams reference resources by name via page
 * dicts, so everything a page needs stays reachable.
 */
export function pruneUnreachableObjects(doc: PDFDocument): void {
  const ctx = doc.context;
  const reachable = new Set<string>();
  const seen = new Set<object>();
  const stack: unknown[] = [
    doc.catalog,
    ctx.trailerInfo.Root,
    ctx.trailerInfo.Info,
    ctx.trailerInfo.Encrypt,
  ].filter((v) => v !== undefined && v !== null);
  while (stack.length > 0) {
    const obj = stack.pop();
    if (obj instanceof PDFRef) {
      const key = obj.toString();
      if (reachable.has(key)) continue;
      reachable.add(key);
      const target = ctx.lookup(obj);
      if (target !== undefined) stack.push(target);
      continue;
    }
    if (obj === null || typeof obj !== 'object' || seen.has(obj)) continue;
    seen.add(obj);
    if (obj instanceof PDFDict) {
      for (const value of obj.values()) stack.push(value);
    } else if (obj instanceof PDFArray) {
      for (const value of obj.asArray()) stack.push(value);
    } else if (obj instanceof PDFStream) {
      stack.push(obj.dict);
    }
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) {
    if (!reachable.has(ref.toString())) ctx.delete(ref);
  }
}

/** Resource-dict categories pruned by used-name filtering. */
const RESOURCE_CATEGORIES = ['XObject', 'Font', 'ExtGState', 'Pattern', 'Shading', 'Properties'];

/** PDF name → comparison key (leading slash dropped, #xx escapes decoded). */
function normalizeResourceName(raw: string): string {
  const name = raw.startsWith('/') ? raw.slice(1) : raw;
  return name.replace(/#([0-9a-fA-F]{2})/g, (_m, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
}

/**
 * Drop resource entries no content stream actually references.
 *
 * Many producers (and copyPages itself) hand every page a *shared*
 * /Resources dictionary listing every image/font in the document, so
 * plain reachability keeps other pages' assets alive in every output.
 * For each page we collect every `/Name` token in its decoded content
 * (plus, over-approximated, its form XObjects' contents), union those
 * names per distinct Resources dictionary object — a dictionary shared
 * by several pages keeps the union of their needs — then delete unused
 * category entries. Annotation appearance streams (/AP) and /DA strings
 * are scanned too, so annotated/linked pages prune safely; only
 * undecodable content or appearance streams poison their dictionaries
 * (never pruned). Follow with pruneUnreachableObjects() to reclaim the
 * orphaned objects.
 */
export function pruneUnusedPageResources(doc: PDFDocument): void {
  const ctx = doc.context;
  const unionByDict = new Map<PDFDict, Set<string>>();
  const poisoned = new Set<PDFDict>();
  const textCache = new Map<object, string | null>();

  const resolve = (value: PDFObject | undefined): PDFObject | undefined =>
    value instanceof PDFRef ? ctx.lookup(value) : value;

  const streamText = (stream: PDFStream): string | null => {
    const cached = textCache.get(stream);
    if (cached !== undefined) return cached;
    let text: string | null = null;
    try {
      // Only raw (parsed) streams can be decoded back to content bytes;
      // anything else (e.g. programmatically built content streams) is
      // treated as undecidable, which poisons the page's dictionaries.
      if (stream instanceof PDFRawStream) {
        // decodePDFRawStream inflates into a DecodeStream (FlateStream
        // etc.) in this fork — .decode() drains it to the content bytes.
        text = decodeLatin1(decodePDFRawStream(stream).decode());
      }
    } catch {
      text = null;
    }
    textCache.set(stream, text);
    return text;
  };

  const collectNames = (text: string, into: Set<string>): void => {
    for (const match of text.matchAll(/\/([^\s\[\]()<>{}/%]+)/g)) {
      into.add(normalizeResourceName(match[1]));
    }
  };

  /** Effective /Resources for a page leaf (walks the /Parent chain). */
  const findResources = (leaf: PDFDict): PDFDict | undefined => {
    let node: PDFObject | undefined = leaf;
    for (let hops = 0; hops < 20; hops += 1) {
      if (!(node instanceof PDFDict)) return undefined;
      const res = node.get(PDFName.of('Resources'));
      if (res !== undefined) {
        const resolved = resolve(res);
        return resolved instanceof PDFDict ? resolved : undefined;
      }
      node = resolve(node.get(PDFName.of('Parent')));
    }
    return undefined;
  };

  /** Decoded content-stream texts for a page; null = undecidable. */
  const contentTexts = (leaf: PDFDict): string[] | null => {
    const contents = resolve(leaf.get(PDFName.of('Contents')));
    if (contents === undefined) return [];
    const streams: PDFStream[] = [];
    if (contents instanceof PDFStream) {
      streams.push(contents);
    } else if (contents instanceof PDFArray) {
      for (const item of contents.asArray()) {
        const resolved = resolve(item);
        if (!(resolved instanceof PDFStream)) return null;
        streams.push(resolved);
      }
    } else {
      return null;
    }
    const texts: string[] = [];
    for (const stream of streams) {
      const text = streamText(stream);
      if (text === null) return null;
      texts.push(text);
    }
    return texts;
  };

  /** Walk Form XObjects under a Resources dict: collect names + dicts. */
  const walkForms = (
    resources: PDFDict | undefined,
    dicts: PDFDict[],
    into: Set<string> | null,
    seenStreams: Set<object>,
  ): boolean => {
    if (!resources) return true;
    const xobjects = resources.lookupMaybe(PDFName.of('XObject'), PDFDict);
    if (!xobjects) return true;
    for (const key of xobjects.keys()) {
      const value = xobjects.get(key);
      const stream =
        value instanceof PDFRef
          ? ctx.lookupMaybe(value, PDFStream)
          : value instanceof PDFStream
            ? value
            : undefined;
      if (!stream || seenStreams.has(stream)) continue;
      seenStreams.add(stream);
      const subtype = stream.dict.get(PDFName.of('Subtype'));
      if (!(subtype instanceof PDFName) || subtype.toString() !== '/Form') continue;
      if (into) {
        const text = streamText(stream);
        if (text === null) return false;
        collectNames(text, into);
      }
      const formResources = stream.dict.lookupMaybe(PDFName.of('Resources'), PDFDict);
      if (formResources) {
        dicts.push(formResources);
        if (!walkForms(formResources, dicts, into, seenStreams)) return false;
      }
    }
    return true;
  };

  /**
   * Collect resource names referenced by a page's annotations: their
   * appearance streams (/AP — Form XObjects for the /N, /R, /D states,
   * each a stream or a dict of state streams) and /DA default-appearance
   * strings (font names). Appearance streams' own /Resources dicts are
   * appended to `dicts`. Returns false on anything undecidable — the
   * caller poisons the page's dictionaries instead of pruning.
   */
  const annotationNames = (
    leaf: PDFDict,
    dicts: PDFDict[],
    into: Set<string>,
    seen: Set<object>,
  ): boolean => {
    const annots = resolve(leaf.get(PDFName.of('Annots')));
    if (annots === undefined) return true;
    if (!(annots instanceof PDFArray)) return false;
    for (const item of annots.asArray()) {
      const annot = resolve(item);
      if (!(annot instanceof PDFDict)) return false;
      const da = annot.get(PDFName.of('DA'));
      if (typeof da === 'string') collectNames(da, into);
      else if (da instanceof PDFString) collectNames(da.toString(), into);
      const ap = annot.lookupMaybe(PDFName.of('AP'), PDFDict);
      if (!ap) continue;
      for (const stateKey of ap.keys()) {
        const state = resolve(ap.get(stateKey));
        const streams: PDFStream[] = [];
        if (state instanceof PDFStream) {
          streams.push(state);
        } else if (state instanceof PDFDict) {
          for (const key of state.keys()) {
            const stream = resolve(state.get(key));
            if (stream instanceof PDFStream) streams.push(stream);
          }
        }
        for (const stream of streams) {
          if (seen.has(stream)) continue;
          seen.add(stream);
          const text = streamText(stream);
          if (text === null) return false;
          collectNames(text, into);
          const formResources = stream.dict.lookupMaybe(PDFName.of('Resources'), PDFDict);
          if (formResources) {
            dicts.push(formResources);
            if (!walkForms(formResources, dicts, into, seen)) return false;
          }
        }
      }
    }
    return true;
  };

  for (const page of doc.getPages()) {
    const leaf: PDFDict = page.node;
    const dicts: PDFDict[] = [];
    const pageResources = findResources(leaf);
    if (pageResources) dicts.push(pageResources);
    const poison = () => {
      for (const dict of dicts) poisoned.add(dict);
    };

    const texts = contentTexts(leaf);
    if (texts === null) {
      walkForms(pageResources, dicts, null, new Set());
      poison();
      continue;
    }
    const used = new Set<string>();
    for (const text of texts) collectNames(text, used);
    // Annotations (links, widgets, stamps…) may draw through appearance
    // streams or /DA strings — scan those too so annotated pages can be
    // pruned without breaking them. (pdf-lib stamps an empty /Annots []
    // on pages it creates; the scan simply finds nothing there.)
    const seenStreams = new Set<object>();
    if (!annotationNames(leaf, dicts, used, seenStreams)) {
      poison();
      continue;
    }
    if (!walkForms(pageResources, dicts, used, seenStreams)) {
      poison();
      continue;
    }
    for (const dict of dicts) {
      let union = unionByDict.get(dict);
      if (!union) {
        union = new Set<string>();
        unionByDict.set(dict, union);
      }
      for (const name of used) union.add(name);
    }
  }

  for (const [dict, used] of unionByDict) {
    if (poisoned.has(dict)) continue;
    for (const category of RESOURCE_CATEGORIES) {
      const sub = dict.lookupMaybe(PDFName.of(category), PDFDict);
      if (!sub) continue;
      for (const key of [...sub.keys()]) {
        if (!used.has(normalizeResourceName(key.toString()))) sub.delete(key);
      }
    }
  }
}

/* ---------------- image-only (scanned) detection ---------------- */

/** Decoded content bytes as latin1 text; null when undecidable. Mirrors
 * the stream handling in pruneUnusedPageResources: only raw (parsed)
 * streams decode back to content bytes. */
function decodeContentText(stream: PDFStream): string | null {
  try {
    if (stream instanceof PDFRawStream) {
      return decodeLatin1(decodePDFRawStream(stream).decode());
    }
  } catch {
    return null;
  }
  return null;
}

/** Decoded content-stream texts for a stream dict value (single stream
 * or array of streams); null = undecidable. */
function streamsText(ctx: PDFDocument['context'], value: PDFObject | undefined): string[] | null {
  const resolve = (v: PDFObject | undefined): PDFObject | undefined =>
    v instanceof PDFRef ? ctx.lookup(v) : v;
  const resolved = resolve(value);
  if (resolved === undefined) return [];
  const streams: PDFStream[] = [];
  if (resolved instanceof PDFStream) {
    streams.push(resolved);
  } else if (resolved instanceof PDFArray) {
    for (const item of resolved.asArray()) {
      const stream = resolve(item);
      if (!(stream instanceof PDFStream)) return null;
      streams.push(stream);
    }
  } else {
    return null;
  }
  const texts: string[] = [];
  for (const stream of streams) {
    const text = decodeContentText(stream);
    if (text === null) return null;
    texts.push(text);
  }
  return texts;
}

/** Effective /Resources for a page leaf (walks the /Parent chain). */
function pageResourcesDict(ctx: PDFDocument['context'], leaf: PDFDict): PDFDict | undefined {
  const resolve = (v: PDFObject | undefined): PDFObject | undefined =>
    v instanceof PDFRef ? ctx.lookup(v) : v;
  let node: PDFObject | undefined = leaf;
  for (let hops = 0; hops < 20; hops += 1) {
    if (!(node instanceof PDFDict)) return undefined;
    const res = node.get(PDFName.of('Resources'));
    if (res !== undefined) {
      const resolved = resolve(res);
      return resolved instanceof PDFDict ? resolved : undefined;
    }
    node = resolve(node.get(PDFName.of('Parent')));
  }
  return undefined;
}

type ContentToken =
  { kind: 'name'; value: string } | { kind: 'op'; value: string } | { kind: 'other' };

const PDF_DELIMITERS = new Set(['(', ')', '<', '>', '[', ']', '{', '}', '/', '%']);

/**
 * Minimal content-stream tokeniser: separates name operands (/Im1) and
 * operator words (Do, Tf, BT…) from strings, numbers and comments, so
 * operator detection cannot be fooled by "(BT)" inside a literal string
 * or by bytes inside a hex string.
 */
function contentTokens(text: string): ContentToken[] {
  const tokens: ContentToken[] = [];
  const isSpace = (c: string) =>
    c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\0';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (isSpace(c)) {
      i += 1;
      continue;
    }
    if (c === '%') {
      while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i += 1;
      continue;
    }
    if (c === '(') {
      // Literal string: skip with escape + nesting handling.
      let depth = 1;
      i += 1;
      while (i < text.length && depth > 0) {
        const ch = text[i];
        if (ch === '\\') {
          i += 2;
          continue;
        }
        if (ch === '(') depth += 1;
        else if (ch === ')') depth -= 1;
        i += 1;
      }
      tokens.push({ kind: 'other' });
      continue;
    }
    if (c === '<') {
      if (text[i + 1] === '<') {
        // Dictionary: skip to the closing '>>' (nested dicts are not
        // expected in page content; stopping early only risks seeing a
        // stray '>' delimiter, which the word reader ignores).
        const end = text.indexOf('>>', i + 2);
        i = end === -1 ? text.length : end + 2;
      } else {
        const end = text.indexOf('>', i + 1);
        i = end === -1 ? text.length : end + 1;
      }
      tokens.push({ kind: 'other' });
      continue;
    }
    if (c === '/') {
      let j = i + 1;
      while (j < text.length && !isSpace(text[j]) && !PDF_DELIMITERS.has(text[j])) j += 1;
      tokens.push({ kind: 'name', value: normalizeResourceName(text.slice(i + 1, j)) });
      i = j;
      continue;
    }
    if (PDF_DELIMITERS.has(c)) {
      i += 1;
      continue;
    }
    // Bare word: operator, number or keyword.
    let j = i;
    while (j < text.length && !isSpace(text[j]) && !PDF_DELIMITERS.has(text[j])) j += 1;
    const word = text.slice(i, j);
    tokens.push(/^[A-Za-z'"*]+$/.test(word) ? { kind: 'op', value: word } : { kind: 'other' });
    i = j;
  }
  return tokens;
}

/** XObject streams of a Resources dict, keyed by normalised name. */
function xobjectsByName(
  ctx: PDFDocument['context'],
  resources: PDFDict | undefined,
): Map<string, PDFStream> {
  const byName = new Map<string, PDFStream>();
  const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
  if (!xobjects) return byName;
  for (const key of xobjects.keys()) {
    const value = xobjects.get(key);
    const stream =
      value instanceof PDFRef
        ? ctx.lookupMaybe(value, PDFStream)
        : value instanceof PDFStream
          ? value
          : undefined;
    if (stream) byName.set(normalizeResourceName(key.toString()), stream);
  }
  return byName;
}

interface ContentScan {
  ok: boolean;
  /** Image XObjects drawn (directly or through unwrapped forms). */
  images: number;
}

/**
 * Scan one content stream sequence: ok=false the moment anything other
 * than image drawing is found — a text-showing operator (Tj/TJ/'/"),
 * a font selection (Tf — a text-used font), an inline image (BI), or a
 * Do that does not resolve to an /Image or an unwrappable /Form.
 *
 * Text objects (BT…ET) are tracked: an empty BT…ET shell — positioning
 * operators only, nothing shown, no font selected — draws no text and
 * does not disqualify. (Real scanned producers emit exactly such a
 * shell next to the page image: `BT 0 842 Td ET`.) A text object left
 * open at the end of the content is malformed and disqualifies.
 */
function scanContent(
  ctx: PDFDocument['context'],
  texts: string[],
  resources: PDFDict | undefined,
  formPath: Set<PDFStream>,
  depth: number,
): ContentScan {
  let images = 0;
  let inText = false;
  let pendingNames: string[] = [];
  for (const text of texts) {
    for (const token of contentTokens(text)) {
      if (token.kind === 'name') {
        pendingNames.push(token.value);
        continue;
      }
      if (token.kind !== 'op') continue;
      const op = token.value;
      if (op === 'BT') {
        if (inText) return { ok: false, images };
        inText = true;
      } else if (op === 'ET') {
        inText = false;
      } else if (
        op === 'Tf' ||
        op === 'Tj' ||
        op === 'TJ' ||
        op === "'" ||
        op === '"' ||
        op === 'BI'
      ) {
        return { ok: false, images };
      } else if (op === 'Do') {
        const name = pendingNames[pendingNames.length - 1];
        if (name === undefined) return { ok: false, images };
        const stream = xobjectsByName(ctx, resources).get(name);
        if (!stream) return { ok: false, images };
        const subtype = stream.dict.get(PDFName.of('Subtype'));
        if (!(subtype instanceof PDFName)) return { ok: false, images };
        if (subtype.toString() === '/Image') {
          images += 1;
        } else if (subtype.toString() === '/Form') {
          // Unwrap the form: its content must itself draw only images.
          if (depth >= 10 || formPath.has(stream)) return { ok: false, images };
          const formText = decodeContentText(stream);
          if (formText === null) return { ok: false, images };
          const formResources =
            stream.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) ?? resources;
          formPath.add(stream);
          const inner = scanContent(ctx, [formText], formResources, formPath, depth + 1);
          formPath.delete(stream);
          if (!inner.ok) return { ok: false, images };
          images += inner.images;
        } else {
          return { ok: false, images };
        }
      }
      pendingNames = [];
    }
  }
  if (inText) return { ok: false, images };
  return { ok: true, images };
}

/**
 * True when the document is a scanned, image-only PDF: every page
 * draws at least one image XObject (directly, or through Form
 * XObjects, which are unwrapped), no page draws any text, and no page
 * ever selects a font for text. Anything undecidable (undecodable
 * streams, missing resources, PostScript XObjects, form cycles, blank
 * pages) reads false — callers use this to warn about readability, so
 * it must never fire on a document it cannot fully account for.
 */
export function isImageOnlyPdf(doc: PDFDocument): boolean {
  try {
    const ctx = doc.context;
    const pages = doc.getPages();
    if (pages.length === 0) return false;
    for (const page of pages) {
      const leaf: PDFDict = page.node;
      const texts = streamsText(ctx, leaf.get(PDFName.of('Contents')));
      if (texts === null) return false;
      const scan = scanContent(ctx, texts, pageResourcesDict(ctx, leaf), new Set(), 0);
      if (!scan.ok || scan.images === 0) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface ProbeWithDoc {
  info: PdfInfo;
  /**
   * The document loaded during probing (null when a password is
   * required). Lets callers that immediately re-open the file — e.g.
   * compression sampling, which copyPages from the source — skip a
   * second full parse of a potentially huge file.
   */
  doc: PDFDocument | null;
}

/** Probe a file without needing its password (page count may be unknown). */
export async function probePdfWithDoc(bytes: Uint8Array, size?: number): Promise<ProbeWithDoc> {
  const byteSize = size ?? bytes.byteLength;
  const warning = structureWarning(bytes);
  const toInfo = (doc: PDFDocument, isEncrypted: boolean): PdfInfo => ({
    pageCount: doc.getPageCount(),
    isEncrypted,
    needsPassword: false,
    isImageOnly: isImageOnlyPdf(doc),
    size: byteSize,
    warning,
  });
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    if (doc.getPageCount() === 0) {
      throw new FileBoundError(
        'INVALID_PDF',
        'That file doesn’t contain any readable pages — it is probably damaged or truncated.',
      );
    }
    return { info: toInfo(doc, doc.isEncrypted), doc };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!isPasswordErrorMessage(message)) {
      throw toFriendlyError(err);
    }
    // Retry with the empty user password: owner-only-protected files
    // open freely in every reader (incl. PDF.js), so they must report
    // needsPassword=false with a real page count — but isEncrypted=true.
    let doc: PDFDocument;
    try {
      doc = await PDFDocument.load(bytes, { password: '', updateMetadata: false });
    } catch {
      return {
        info: {
          pageCount: null,
          isEncrypted: true,
          needsPassword: true,
          isImageOnly: false,
          size: byteSize,
          warning,
        },
        doc: null,
      };
    }
    if (doc.getPageCount() === 0) {
      throw new FileBoundError(
        'INVALID_PDF',
        'That file doesn’t contain any readable pages — it is probably damaged or truncated.',
      );
    }
    return { info: toInfo(doc, true), doc };
  }
}

/** Probe a file without needing its password (page count may be unknown). */
export async function probePdf(bytes: Uint8Array, size?: number): Promise<PdfInfo> {
  return (await probePdfWithDoc(bytes, size)).info;
}

export async function getPdfInfo(
  bytes: Uint8Array,
  options: LoadOptions & { size?: number } = {},
): Promise<PdfInfo> {
  const doc = await loadPdf(bytes, options);
  return {
    pageCount: doc.getPageCount(),
    isEncrypted: doc.isEncrypted,
    needsPassword: false,
    isImageOnly: isImageOnlyPdf(doc),
    size: options.size ?? bytes.byteLength,
    warning: structureWarning(bytes),
  };
}

/** Merge several PDFs (already in the desired order) into one. */
export async function mergePdfs(
  sources: Uint8Array[],
  options: LoadOptions = {},
): Promise<Uint8Array> {
  if (sources.length === 0) {
    throw new FileBoundError('EMPTY_SELECTION', 'Add at least one PDF to merge.');
  }
  const merged = await PDFDocument.create();
  for (const sourceBytes of sources) {
    const donor = await loadPdf(sourceBytes, options);
    const pages = await merged.copyPages(donor, donor.getPageIndices());
    for (const page of pages) merged.addPage(page);
  }
  pruneUnusedPageResources(merged);
  pruneUnreachableObjects(merged);
  return merged.save();
}

/**
 * Split into one output per group of 0-based page indices.
 *
 * Preferred path is qpdf (see qpdf-split.ts): it copies only what each
 * part's pages reference, fixing the pdf-lib bloat where every part
 * could balloon to the size of the whole source. Whichever path runs,
 * each part is re-opened and its page count verified against the
 * group before being returned — a part that fails verification is
 * never handed to the user.
 */
export async function splitPdf(
  bytes: Uint8Array,
  groups: number[][],
  options: LoadOptions = {},
): Promise<Uint8Array[]> {
  const source = await loadPdf(bytes, options);
  const pageCount = source.getPageCount();
  const cleanGroups = groups.filter((g) => g.length > 0);
  if (cleanGroups.length === 0) {
    throw new FileBoundError('EMPTY_SELECTION', 'No pages were selected to split.');
  }
  for (const group of cleanGroups) {
    for (const idx of group) {
      if (idx < 0 || idx >= pageCount) {
        throw new FileBoundError(
          'INVALID_RANGE',
          `Page numbers must be between 1 and ${pageCount}.`,
        );
      }
    }
  }

  let results: Uint8Array[] | null = null;
  try {
    const { splitPdfWithQpdf } = await import('./qpdf-split');
    const viaQpdf = await splitPdfWithQpdf(bytes, cleanGroups, {
      password: options.password,
      pageCount,
    });
    if (viaQpdf) {
      await assertSplitIntegrity(viaQpdf, cleanGroups);
      results = viaQpdf;
    }
  } catch {
    results = null;
  }
  if (!results) {
    results = await splitPdfWithPdfLib(source, cleanGroups);
    await assertSplitIntegrity(results, cleanGroups);
  }
  return results;
}

/** Re-open each part and confirm it holds exactly the pages promised. */
async function assertSplitIntegrity(parts: Uint8Array[], groups: number[][]): Promise<void> {
  const fail = () =>
    new FileBoundError(
      'SPLIT_FAILED',
      'Splitting produced a file that could not be verified — nothing was saved. Try a different split.',
    );
  for (let i = 0; i < parts.length; i++) {
    let actual: number;
    try {
      actual = (await PDFDocument.load(parts[i], { updateMetadata: false })).getPageCount();
    } catch {
      throw fail();
    }
    if (actual !== groups[i].length) throw fail();
  }
}

/** pdf-lib implementation, used when qpdf is unavailable. */
async function splitPdfWithPdfLib(source: PDFDocument, groups: number[][]): Promise<Uint8Array[]> {
  const results: Uint8Array[] = [];
  for (const group of groups) {
    const doc = await PDFDocument.create();
    const pages = await doc.copyPages(source, group);
    for (const page of pages) doc.addPage(page);
    pruneUnusedPageResources(doc);
    pruneUnreachableObjects(doc);
    results.push(await doc.save());
  }
  return results;
}

/** Extract the given 0-based pages (in the given order) into a new PDF. */
export async function extractPages(
  bytes: Uint8Array,
  indices: number[],
  options: LoadOptions = {},
): Promise<Uint8Array> {
  const source = await loadPdf(bytes, options);
  if (indices.length === 0) {
    throw new FileBoundError('EMPTY_SELECTION', 'Select at least one page to extract.');
  }
  const doc = await PDFDocument.create();
  const pages = await doc.copyPages(source, indices);
  for (const page of pages) doc.addPage(page);
  pruneUnusedPageResources(doc);
  pruneUnreachableObjects(doc);
  return doc.save();
}

/** Delete pages in place (keeps the rest of the document structure). */
export async function deletePdfPages(
  bytes: Uint8Array,
  indicesToDelete: number[],
  options: LoadOptions = {},
): Promise<Uint8Array> {
  const source = await loadPdf(bytes, options);
  const all = source.getPageIndices();
  const drop = new Set(indicesToDelete);
  const keep = all.filter((i) => !drop.has(i));
  if (keep.length === 0) {
    throw new FileBoundError('EMPTY_SELECTION', 'Cannot delete every page.');
  }
  const doc = await PDFDocument.create();
  const pages = await doc.copyPages(source, keep);
  for (const page of pages) doc.addPage(page);
  pruneUnusedPageResources(doc);
  pruneUnreachableObjects(doc);
  return doc.save();
}

/** Rotate individual pages by delta degrees (90/180/270), in place. */
export async function rotatePdfPages(
  bytes: Uint8Array,
  rotations: ReadonlyMap<number, number>,
  options: LoadOptions = {},
): Promise<Uint8Array> {
  const doc = await loadPdf(bytes, options);
  const pages = doc.getPages();
  for (const [index, delta] of rotations) {
    if (index < 0 || index >= pages.length) continue;
    const current = pages[index].getRotation().angle;
    pages[index].setRotation(degrees((((current + delta) % 360) + 360) % 360));
  }
  return doc.save();
}

export interface OrganizeOptions extends LoadOptions {
  /** New order as 0-based source indices. Defaults to natural order. */
  order?: number[];
  /** Source indices to remove entirely. */
  deleteIndices?: number[];
  /** Per-source-index rotation deltas in degrees. */
  rotations?: ReadonlyMap<number, number>;
}

/**
 * The Rotate & Reorder tool's single operation: reorder + delete + rotate
 * in one pass into a fresh document (rotation composes with each page's
 * existing rotation and is lossless metadata).
 */
export async function organizePdf(bytes: Uint8Array, opts: OrganizeOptions): Promise<Uint8Array> {
  const source = await loadPdf(bytes, opts);
  const all = source.getPageIndices();
  const drop = new Set(opts.deleteIndices ?? []);
  const order = (opts.order ?? all).filter((i) => i >= 0 && i < all.length && !drop.has(i));
  if (order.length === 0) {
    throw new FileBoundError('EMPTY_SELECTION', 'Cannot delete every page.');
  }
  const rotations = opts.rotations ?? new Map<number, number>();
  const doc = await PDFDocument.create();
  const pages = await doc.copyPages(source, order);
  pages.forEach((page, position) => {
    const sourceIndex = order[position];
    const delta = rotations.get(sourceIndex) ?? 0;
    if (delta !== 0) {
      const original = source.getPage(sourceIndex).getRotation().angle;
      page.setRotation(degrees((((original + delta) % 360) + 360) % 360));
    }
    doc.addPage(page);
  });
  pruneUnusedPageResources(doc);
  pruneUnreachableObjects(doc);
  return doc.save();
}

/** Reorder pages only (convenience wrapper over organizePdf). */
export async function reorderPdfPages(
  bytes: Uint8Array,
  newOrder: number[],
  options: LoadOptions = {},
): Promise<Uint8Array> {
  return organizePdf(bytes, { ...options, order: newOrder });
}
