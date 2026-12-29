/**
 * Concurrency-limited queue for PDF thumbnails (BUG-08). Rendering a
 * first-page thumbnail needs pdf.js + canvas time on the main thread,
 * so Files rows request thumbnails as they scroll into view and the
 * queue runs at most N renders at once, de-duplicated by key and
 * cached for the session. Framework-free — the render function is
 * injected per request, which keeps the queue unit-testable in Node.
 */

export type ThumbnailState = 'queued' | 'running' | 'ready' | 'error';

export interface ThumbnailEntry {
  state: ThumbnailState;
  url?: string;
}

type Listener = () => void;
type RenderTask = () => Promise<string>;

export interface ThumbnailQueue {
  /** Enqueue a render for `key`; no-op when the key is already known or in flight. */
  request(key: string, task: RenderTask): void;
  get(key: string): ThumbnailEntry | undefined;
  subscribe(listener: Listener): () => void;
  /** Drop one cached/queued entry (state reset to unknown). */
  forget(key: string): void;
}

export function createThumbnailQueue(concurrency = 2): ThumbnailQueue {
  const limit = Math.max(1, concurrency);
  const entries = new Map<string, ThumbnailEntry>();
  const tasks = new Map<string, RenderTask>();
  const waiting: string[] = [];
  const listeners = new Set<Listener>();
  let running = 0;

  const emit = (): void => {
    for (const listener of listeners) listener();
  };

  const pump = (): void => {
    while (running < limit && waiting.length > 0) {
      const key = waiting.shift() as string;
      const task = tasks.get(key);
      if (!task) continue;
      running += 1;
      entries.set(key, { state: 'running' });
      emit();
      task()
        .then(
          (url) => {
            entries.set(key, { state: 'ready', url });
          },
          () => {
            entries.set(key, { state: 'error' });
          },
        )
        .finally(() => {
          running -= 1;
          tasks.delete(key);
          emit();
          pump();
        });
    }
  };

  return {
    request(key, task) {
      if (entries.has(key)) return;
      entries.set(key, { state: 'queued' });
      tasks.set(key, task);
      waiting.push(key);
      emit();
      pump();
    },
    get(key) {
      return entries.get(key);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    forget(key) {
      if (entries.get(key)?.state === 'queued') {
        const index = waiting.indexOf(key);
        if (index >= 0) waiting.splice(index, 1);
        tasks.delete(key);
      }
      entries.delete(key);
      emit();
    },
  };
}

/**
 * App-wide shared queue. Two concurrent renders keeps list scrolling
 * smooth on mid-range phones while thumbnails appear quickly.
 */
export const thumbnailQueue: ThumbnailQueue = createThumbnailQueue(2);
