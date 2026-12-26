/** Human-readable file size, e.g. "1.4 MB". */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** "My Report (final).PDF" -> "my-report-final" (safe, short, lowercase). */
export function slugifyBaseName(name: string): string {
  const base = name.replace(/\.[^/.]+$/, '');
  const slug = base
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug || 'document';
}

/** Display name for an output file: `<slug><suffix>.pdf`. */
export function outputPdfName(sourceName: string, suffix: string): string {
  const clean = suffix.startsWith('-') || suffix.startsWith('_') ? suffix : `-${suffix}`;
  return `${slugifyBaseName(sourceName)}${clean}.pdf`;
}

/** Make a name unique within a set by appending -2, -3, ... before the extension. */
export function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const match = name.match(/(\.[^.]+)$/);
  const ext = match?.[1] ?? '';
  const base = ext ? name.slice(0, -ext.length) : name;
  let i = 2;
  let candidate = `${base}-${i}${ext}`;
  while (used.has(candidate)) {
    i += 1;
    candidate = `${base}-${i}${ext}`;
  }
  used.add(candidate);
  return candidate;
}
