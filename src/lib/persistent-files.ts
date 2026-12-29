import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { openDB } from 'idb';
import type { IDBPDatabase } from 'idb';

/**
 * Persistent vault for files the tools produce (BUG-04 / BUG-20).
 *
 * - Native (APK): the binary lives in app-private storage
 *   (`Directory.Data/saved/<id><ext>`), so it survives restarts and
 *   is independent of the public Documents copies written by the
 *   save/share flows. Only metadata sits in IndexedDB.
 * - Web: the Blob itself is stored in IndexedDB, so the Files tab
 *   survives reloads too.
 *
 * Metadata is kept in IndexedDB (`idb`, ISC) under one store; the
 * public record returned to the UI never carries the blob — callers
 * fetch bytes on demand via `getPersistentBlob`.
 *
 * Everything stays on this device. Nothing is uploaded.
 */

export interface PersistentFileRecord {
  id: string;
  name: string;
  type: string;
  size: number;
  createdAt: number;
  /** Tool that produced the file ('compress', 'merge', …) or 'unknown'. */
  tool: string;
  /** Web only: the stored Blob. Absent on native (bytes are in Data). */
  blob?: Blob;
  /** Native only: path relative to Directory.Data. */
  dataPath?: string;
}

/** Metadata-only view safe to hand to the UI list. */
export type PersistentFileMeta = Omit<PersistentFileRecord, 'blob'>;

export interface AddPersistentInput {
  name: string;
  type?: string;
  tool?: string;
  bytes?: Uint8Array;
  blob?: Blob;
}

const DB_NAME = 'filebound-files';
const DB_VERSION = 1;
const STORE = 'files';
const DATA_DIR = 'saved';
export const MAX_PERSISTENT_FILES = 20;
export const MAX_PERSISTENT_BYTES = 300 * 1024 * 1024;

let counter = 0;
let dbPromise: Promise<IDBPDatabase | null> | null = null;

function isNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function idbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openVault(): Promise<IDBPDatabase | null> {
  if (!idbAvailable()) return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('by-createdAt', 'createdAt');
      },
    }).catch(() => null);
  }
  return dbPromise;
}

function newId(): string {
  counter += 1;
  return `f${Date.now().toString(36)}-${counter}`;
}

let lastTimestamp = 0;
/**
 * Strictly increasing timestamps: several files saved within the same
 * millisecond must still order (and evict) by insertion sequence.
 */
function nextTimestamp(): number {
  const now = Date.now();
  lastTimestamp = now > lastTimestamp ? now : lastTimestamp + 1;
  return lastTimestamp;
}

function guessType(name: string, fallback?: string): string {
  if (fallback) return fallback;
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.txt')) return 'text/plain';
  return 'application/octet-stream';
}

function extOf(name: string): string {
  const match = name.toLowerCase().match(/(\.[a-z0-9]{1,10})$/);
  return match ? match[1] : '';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function writeNativeCopy(record: PersistentFileRecord, bytes: Uint8Array): Promise<boolean> {
  try {
    await Filesystem.mkdir({ path: DATA_DIR, directory: Directory.Data, recursive: true });
    const dataPath = `${DATA_DIR}/${record.id}${extOf(record.name)}`;
    await Filesystem.writeFile({
      path: dataPath,
      data: bytesToBase64(bytes),
      directory: Directory.Data,
    });
    record.dataPath = dataPath;
    return true;
  } catch {
    return false;
  }
}

async function deleteNativeCopy(dataPath: string | undefined): Promise<void> {
  if (!dataPath) return;
  try {
    await Filesystem.deleteFile({ path: dataPath, directory: Directory.Data });
  } catch {
    /* already gone — fine */
  }
}

function toMeta(record: PersistentFileRecord): PersistentFileMeta {
  const { blob: _blob, ...meta } = record;
  return meta;
}

export interface EvictableRecord {
  id: string;
  size: number;
  createdAt: number;
}

/**
 * Pure eviction plan: ids to remove, oldest first, until both the
 * count and byte caps hold. The single newest record is never evicted.
 */
export function planEviction(records: EvictableRecord[]): string[] {
  if (records.length <= 1) return [];
  const sorted = [...records].sort((a, b) => a.createdAt - b.createdAt);
  const ids: string[] = [];
  let count = sorted.length;
  let bytes = sorted.reduce((sum, r) => sum + r.size, 0);
  // slice(0, -1): the newest record always survives.
  for (const record of sorted.slice(0, -1)) {
    if (count <= MAX_PERSISTENT_FILES && bytes <= MAX_PERSISTENT_BYTES) break;
    ids.push(record.id);
    count -= 1;
    bytes -= record.size;
  }
  return ids;
}

async function evictOldest(db: IDBPDatabase): Promise<void> {
  const all = (await db.getAll(STORE)) as PersistentFileRecord[];
  const byId = new Map(all.map((r) => [r.id, r]));
  for (const id of planEviction(all)) {
    await db.delete(STORE, id);
    const record = byId.get(id);
    if (record) await deleteNativeCopy(record.dataPath);
  }
}

/**
 * Persist a produced file. Returns its metadata, or null when no
 * storage is available (very old WebView without IndexedDB) — callers
 * treat persistence as best-effort and never fail the tool over it.
 */
export async function addPersistentFile(
  input: AddPersistentInput,
): Promise<PersistentFileMeta | null> {
  const db = await openVault();
  if (!db) return null;
  try {
    const blob =
      input.blob ??
      (input.bytes
        ? new Blob([input.bytes.slice(0).buffer as ArrayBuffer], {
            type: guessType(input.name, input.type),
          })
        : null);
    if (!blob) return null;
    const record: PersistentFileRecord = {
      id: newId(),
      name: input.name,
      type: guessType(input.name, input.type ?? blob.type),
      size: blob.size,
      createdAt: nextTimestamp(),
      tool: input.tool ?? 'unknown',
    };
    if (isNative()) {
      const bytes = input.bytes ?? new Uint8Array(await blob.arrayBuffer());
      const written = await writeNativeCopy(record, bytes);
      if (!written) {
        // Native write failed — fall back to keeping the blob in IDB.
        record.blob = blob;
        delete record.dataPath;
      }
    } else {
      record.blob = blob;
    }
    await db.put(STORE, record);
    await evictOldest(db);
    return toMeta(record);
  } catch {
    return null;
  }
}

/** All vault metadata, newest first. Blobs are not included. */
export async function listPersistentFiles(): Promise<PersistentFileMeta[]> {
  const db = await openVault();
  if (!db) return [];
  try {
    const all = (await db.getAll(STORE)) as PersistentFileRecord[];
    return all.map(toMeta).sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

/** Fetch the stored bytes for one record, on either platform. */
export async function getPersistentBlob(id: string): Promise<Blob | null> {
  const db = await openVault();
  if (!db) return null;
  try {
    const record = (await db.get(STORE, id)) as PersistentFileRecord | undefined;
    if (!record) return null;
    if (record.blob) return record.blob;
    if (record.dataPath && isNative()) {
      const result = await Filesystem.readFile({
        path: record.dataPath,
        directory: Directory.Data,
      });
      if (typeof result.data !== 'string') return result.data;
      const bytes = base64ToBytes(result.data);
      return new Blob([bytes.slice(0).buffer as ArrayBuffer], { type: record.type });
    }
    return null;
  } catch {
    return null;
  }
}

export async function removePersistentFile(id: string): Promise<void> {
  const db = await openVault();
  if (!db) return;
  try {
    const record = (await db.get(STORE, id)) as PersistentFileRecord | undefined;
    await db.delete(STORE, id);
    await deleteNativeCopy(record?.dataPath);
  } catch {
    /* best-effort */
  }
}

export async function clearPersistentFiles(): Promise<void> {
  const db = await openVault();
  if (!db) return;
  try {
    const all = (await db.getAll(STORE)) as PersistentFileRecord[];
    await db.clear(STORE);
    for (const record of all) await deleteNativeCopy(record.dataPath);
  } catch {
    /* best-effort */
  }
}
