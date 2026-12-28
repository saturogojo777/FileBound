/**
 * Store for files created inside the FileBound app.
 *
 * Two kinds of entries share the SavedFile shape:
 *  - in-memory copies captured from the tools' download links (web):
 *    kept only for this session, a page refresh clears them;
 *  - native disk files (Android): listed from the real FileBound folder
 *    in Documents via Filesystem readdir (see src/ui/save.ts), so saves
 *    survive restarts. These carry `native` metadata and no blob.
 * Nothing is ever uploaded — everything stays on this device.
 */

export interface SavedFileInput {
  name: string;
  type: string;
  blob: Blob;
}

export interface SavedFile {
  id: string;
  name: string;
  type: string;
  size: number;
  createdAt: number;
  /** Present for in-memory (web session) files; null for disk files. */
  blob: Blob | null;
  /** Present for files read from the native FileBound folder. */
  native?: { directory: 'Documents' | 'External'; uri?: string };
}

export const MAX_SAVED_FILES = 20;
export const MAX_SAVED_BYTES = 300 * 1024 * 1024;

let counter = 0;

export class SavedFilesStore {
  #files: SavedFile[] = [];
  #listeners = new Set<() => void>();

  /** Newest first. Returns a copy so callers cannot mutate the store. */
  list(): SavedFile[] {
    return [...this.#files];
  }

  get totalBytes(): number {
    return this.#files.reduce((sum, f) => sum + f.size, 0);
  }

  add(input: SavedFileInput): SavedFile {
    counter += 1;
    const file: SavedFile = {
      id: `f${Date.now().toString(36)}-${counter}`,
      name: input.name,
      type: input.type,
      size: input.blob.size,
      createdAt: Date.now(),
      blob: input.blob,
    };
    this.#files = [file, ...this.#files];
    this.#evict();
    this.#emit();
    return file;
  }

  remove(id: string): void {
    const next = this.#files.filter((f) => f.id !== id);
    if (next.length !== this.#files.length) {
      this.#files = next;
      this.#emit();
    }
  }

  clear(): void {
    if (this.#files.length === 0) return;
    this.#files = [];
    this.#emit();
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #evict(): void {
    while (this.#files.length > MAX_SAVED_FILES) {
      this.#files.pop();
    }
    while (this.#files.length > 1 && this.totalBytes > MAX_SAVED_BYTES) {
      this.#files.pop();
    }
  }

  #emit(): void {
    for (const listener of this.#listeners) {
      listener();
    }
  }
}
