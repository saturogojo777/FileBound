import { describe, expect, it, vi } from 'vitest';
import { MAX_SAVED_FILES, SavedFilesStore } from '../lib/files-store';

const pdf = (text: string) => new Blob([text], { type: 'application/pdf' });

describe('SavedFilesStore (app Files tab, in-memory only)', () => {
  it('adds files newest-first with size and timestamp', () => {
    const store = new SavedFilesStore();
    const first = store.add({ name: 'a.pdf', type: 'application/pdf', blob: pdf('abc') });
    store.add({ name: 'b.pdf', type: 'application/pdf', blob: pdf('hello') });
    const list = store.list();
    expect(list.map((f) => f.name)).toEqual(['b.pdf', 'a.pdf']);
    expect(first.size).toBe(3);
    expect(first.createdAt).toBeGreaterThan(0);
    expect(store.totalBytes).toBe(3 + 5);
  });

  it('evicts the oldest files beyond the cap', () => {
    const store = new SavedFilesStore();
    for (let i = 0; i < MAX_SAVED_FILES + 3; i += 1) {
      store.add({ name: `f${i}.pdf`, type: 'application/pdf', blob: pdf('x') });
    }
    expect(store.list()).toHaveLength(MAX_SAVED_FILES);
    expect(store.list()[0]?.name).toBe(`f${MAX_SAVED_FILES + 2}.pdf`);
  });

  it('removes and clears files', () => {
    const store = new SavedFilesStore();
    const a = store.add({ name: 'a.pdf', type: 'application/pdf', blob: pdf('x') });
    store.add({ name: 'b.pdf', type: 'application/pdf', blob: pdf('y') });
    store.remove(a.id);
    expect(store.list().map((f) => f.name)).toEqual(['b.pdf']);
    store.remove('does-not-exist');
    expect(store.list()).toHaveLength(1);
    store.clear();
    expect(store.list()).toEqual([]);
    expect(store.totalBytes).toBe(0);
  });

  it('notifies subscribers and supports unsubscribe', () => {
    const store = new SavedFilesStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.add({ name: 'a.pdf', type: 'application/pdf', blob: pdf('x') });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    store.clear();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('returns a copy of the list', () => {
    const store = new SavedFilesStore();
    store.add({ name: 'a.pdf', type: 'application/pdf', blob: pdf('x') });
    store.list().pop();
    expect(store.list()).toHaveLength(1);
  });
});
