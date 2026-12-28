import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addPersistentFile,
  clearPersistentFiles,
  getPersistentBlob,
  listPersistentFiles,
  removePersistentFile,
  MAX_PERSISTENT_FILES,
} from '../lib/persistent-files';

const pdfBytes = (label: string) =>
  new TextEncoder().encode(`%PDF-1.7\n% ${label}\n`.repeat(8));

beforeEach(async () => {
  await clearPersistentFiles();
});

describe('persistent-files vault (IndexedDB)', () => {
  it('stores bytes and lists metadata newest-first', async () => {
    const first = await addPersistentFile({
      name: 'first.pdf',
      bytes: pdfBytes('first'),
      tool: 'merge',
    });
    const second = await addPersistentFile({
      name: 'second.pdf',
      bytes: pdfBytes('second'),
      tool: 'compress',
    });
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    const list = await listPersistentFiles();
    expect(list.map((f) => f.name)).toEqual(['second.pdf', 'first.pdf']);
    expect(list[0]?.tool).toBe('compress');
    expect(list[0]?.size).toBe(pdfBytes('second').byteLength);
    // Metadata view must not carry the blob payload.
    expect((list[0] as { blob?: unknown }).blob).toBeUndefined();
  });

  it('round-trips the blob bytes', async () => {
    const added = await addPersistentFile({ name: 'round.pdf', bytes: pdfBytes('round') });
    expect(added).not.toBeNull();
    const blob = await getPersistentBlob(added!.id);
    expect(blob).not.toBeNull();
    const back = new Uint8Array(await blob!.arrayBuffer());
    expect(back).toEqual(pdfBytes('round'));
  });

  it('removes a single file and clears the whole vault', async () => {
    const a = await addPersistentFile({ name: 'a.pdf', bytes: pdfBytes('a') });
    await addPersistentFile({ name: 'b.pdf', bytes: pdfBytes('b') });
    await removePersistentFile(a!.id);
    expect((await listPersistentFiles()).map((f) => f.name)).toEqual(['b.pdf']);
    expect(await getPersistentBlob(a!.id)).toBeNull();
    await clearPersistentFiles();
    expect(await listPersistentFiles()).toEqual([]);
  });

  it('evicts oldest files beyond the count cap', async () => {
    for (let i = 0; i < MAX_PERSISTENT_FILES + 3; i += 1) {
      await addPersistentFile({ name: `f${i}.pdf`, bytes: pdfBytes(`f${i}`) });
    }
    const list = await listPersistentFiles();
    expect(list).toHaveLength(MAX_PERSISTENT_FILES);
    expect(list[0]?.name).toBe(`f${MAX_PERSISTENT_FILES + 2}.pdf`);
    expect(list.some((f) => f.name === 'f0.pdf')).toBe(false);
  });
});
