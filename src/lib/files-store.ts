/**
 * In-memory store for files created inside the FileBound app.
 *
 * The app captures downloads the user explicitly makes (via the tools'
 * download links) and keeps a copy in memory only, so the Files tab can
 * list and re-download them during this session. Nothing is persisted to
 * disk or storage, nothing leaves the device, and a page refresh clears
 * the list — matching FileBound's privacy story.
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
  blob: Blob;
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
