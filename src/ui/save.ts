import { Directory, Filesystem } from '@capacitor/filesystem';

/** Bytes → base64 for Filesystem.writeFile, chunked to avoid arg limits. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}
import { Share } from '@capacitor/share';
import { nextSavedName } from '../lib/download';

/**
 * On-device saving for the Android APK.
 *
 * Why the chain below: Capacitor's Filesystem writes to the *public*
 * Documents directory, which on Android ≤ 10 (API ≤ 29) requires the
 * legacy storage permissions — those are now declared in our manifest
 * (WRITE up to API 29, READ up to API 32, which is exactly the window
 * where scoped storage doesn't yet apply) and the plugin prompts for
 * them at write time. `requestPermissions()` up-front makes that
 * prompt happen deliberately, in save context, instead of failing
 * mid-write. The manifest also sets requestLegacyExternalStorage so
 * Android 10 keeps honouring the legacy model. If the user denies
 * (or the device is exotic), app-specific
 * external storage (`Directory.External`) needs no permission on any
 * API level and is the fallback — the share sheet then hands the file
 * to wherever the user wants it. A total failure throws: callers must
 * show it, never silently pretend a browser download happened.
 *
 * Existing files are never overwritten: names are made unique with
 * " (1)", " (2)", … suffixes via stat checks before every write.
 */

export interface NativeSaveResult {
  /** Final on-device file name (may carry a " (1)" suffix). */
  name: string;
  uri: string;
  directory: 'Documents' | 'External';
  /**
   * Human-readable folder the file was saved into, for user-facing
   * messages. The External fallback is app-specific storage
   * (Android/data/<appId>/files), which file managers hide — callers
   * must tell the user when that is where the file went.
   */
  folderPath: string;
}

/** App id from capacitor.config.ts — used only for display paths. */
const APP_ID = 'com.filebound.app';

async function pathExists(directory: Directory, path: string): Promise<boolean> {
  try {
    await Filesystem.stat({ path, directory });
    return true;
  } catch {
    return false;
  }
}

/** First free `FileBound/<name>` in the directory, suffixing (1), (2), … */
async function uniquePathIn(directory: Directory, name: string): Promise<string> {
  const taken = new Set<string>();
  let candidate = name;
  for (let attempts = 0; attempts < 100; attempts += 1) {
    if (!(await pathExists(directory, `FileBound/${candidate}`))) return candidate;
    taken.add(candidate);
    candidate = nextSavedName(name, taken);
  }
  return candidate;
}

export async function saveBytesNative(dataBase64: string, name: string): Promise<NativeSaveResult> {
  // Prime the legacy storage permission where Android ≤ 10 needs it.
  // Best-effort: on newer Android (and when already granted) this
  // resolves immediately without any dialog.
  try {
    await Filesystem.requestPermissions();
  } catch {
    /* fallback below still applies */
  }

  const targets = [
    {
      directory: Directory.Documents,
      label: 'Documents' as const,
      folderPath: 'Documents/FileBound',
    },
    {
      directory: Directory.External,
      label: 'External' as const,
      folderPath: `Android/data/${APP_ID}/files/FileBound`,
    },
  ];
  let lastError: unknown = null;
  for (const target of targets) {
    try {
      const finalName = await uniquePathIn(target.directory, name);
      const saved = await Filesystem.writeFile({
        path: `FileBound/${finalName}`,
        data: dataBase64,
        directory: target.directory,
        recursive: true,
      });
      try {
        await Share.share({ title: finalName, url: saved.uri });
      } catch {
        /* share sheet dismissed — the file is saved regardless */
      }
      return {
        name: finalName,
        uri: saved.uri,
        directory: target.label,
        folderPath: target.folderPath,
      };
    } catch (err) {
      lastError = err;
    }
  }
  const detail = lastError instanceof Error ? lastError.message : String(lastError ?? '');
  throw new Error(`Could not save the file on this device.${detail ? ` (${detail})` : ''}`);
}
