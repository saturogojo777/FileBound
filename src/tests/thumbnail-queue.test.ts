import { describe, expect, it, vi } from 'vitest';
import { createThumbnailQueue } from '../lib/thumbnail-queue';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Drain pending microtasks (task continuations + finally pumps). */
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('createThumbnailQueue', () => {
  it('runs tasks and caches the ready result', async () => {
    const q = createThumbnailQueue(2);
    q.request('a', async () => 'data:thumb-a');
    expect(q.get('a')?.state).toBe('running');
    await flush();
    expect(q.get('a')).toEqual({ state: 'ready', url: 'data:thumb-a' });
  });

  it('never exceeds the concurrency limit', async () => {
    const q = createThumbnailQueue(2);
    let active = 0;
    let maxActive = 0;
    const gates = Array.from({ length: 5 }, () => deferred<string>());
    gates.forEach((gate, i) =>
      q.request(`k${i}`, async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        try {
          return await gate.promise;
        } finally {
          active -= 1;
        }
      }),
    );
    await flush();
    expect(maxActive).toBe(2);
    expect(q.get('k0')?.state).toBe('running');
    expect(q.get('k1')?.state).toBe('running');
    expect(q.get('k2')?.state).toBe('queued');
    gates.forEach((g, i) => g.resolve(`url-${i}`));
    await flush();
    await flush();
    expect(maxActive).toBe(2);
    expect(q.get('k4')).toEqual({ state: 'ready', url: 'url-4' });
  });

  it('de-duplicates requests for the same key', async () => {
    const q = createThumbnailQueue(1);
    const task = vi.fn(async () => 'thumb');
    q.request('same', task);
    q.request('same', task);
    q.request('same', task);
    await flush();
    q.request('same', task); // already cached — still no-op
    await flush();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('marks rejected tasks as error and keeps pumping', async () => {
    const q = createThumbnailQueue(1);
    q.request('bad', async () => {
      throw new Error('render failed');
    });
    q.request('good', async () => 'ok');
    await flush();
    await flush();
    expect(q.get('bad')?.state).toBe('error');
    expect(q.get('good')).toEqual({ state: 'ready', url: 'ok' });
  });

  it('starts queued work in FIFO order at concurrency 1', async () => {
    const q = createThumbnailQueue(1);
    const started: string[] = [];
    for (const key of ['one', 'two', 'three']) {
      q.request(key, async () => {
        started.push(key);
        return key;
      });
    }
    await flush();
    await flush();
    expect(started).toEqual(['one', 'two', 'three']);
  });

  it('forget() drops queued work and cached results', async () => {
    const q = createThumbnailQueue(1);
    const gate = deferred<string>();
    q.request('first', () => gate.promise);
    const secondTask = vi.fn(async () => 'second-url');
    q.request('second', secondTask);
    q.forget('second');
    expect(q.get('second')).toBeUndefined();
    gate.resolve('first-url');
    await flush();
    expect(secondTask).not.toHaveBeenCalled();

    q.request('first', async () => 'cached-ignored');
    await flush();
    expect(q.get('first')).toEqual({ state: 'ready', url: 'first-url' });
    q.forget('first');
    q.request('first', async () => 'fresh');
    await flush();
    await flush();
    expect(q.get('first')).toEqual({ state: 'ready', url: 'fresh' });
  });

  it('notifies subscribers on state changes and stops after unsubscribe', async () => {
    const q = createThumbnailQueue(2);
    const listener = vi.fn();
    const unsubscribe = q.subscribe(listener);
    q.request('x', async () => 'u');
    await flush();
    const callsWhileSubscribed = listener.mock.calls.length;
    expect(callsWhileSubscribed).toBeGreaterThan(0);
    unsubscribe();
    q.request('y', async () => 'v');
    await flush();
    expect(listener.mock.calls.length).toBe(callsWhileSubscribed);
  });
});
