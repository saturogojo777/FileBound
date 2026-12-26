import { formatFileSize } from './download';

/**
 * Device-memory guardrails (Phase 2 spike, Node measurements — see PLAN.md
 * spike results). Browsers hold the whole parsed PDF graph in memory, so
 * FileBound warns early and refuses absurd totals instead of letting the
 * tab be killed silently. Thresholds apply to the *sum* of files loaded
 * for one operation.
 */
export const FILE_SIZE_WARN_BYTES = 100 * 1024 * 1024;
export const FILE_SIZE_BLOCK_BYTES = 250 * 1024 * 1024;

export type SizeLevel = 'ok' | 'warn' | 'block';

export interface SizeAssessment {
  level: SizeLevel;
  totalBytes: number;
  message: string | null;
}

export function assessTotalSize(totalBytes: number): SizeAssessment {
  if (totalBytes >= FILE_SIZE_BLOCK_BYTES) {
    return {
      level: 'block',
      totalBytes,
      message: `Those files total ${formatFileSize(totalBytes)} — too large to process safely in a browser tab. Split them into smaller batches (under ${formatFileSize(FILE_SIZE_BLOCK_BYTES)}) and try again.`,
    };
  }
  if (totalBytes >= FILE_SIZE_WARN_BYTES) {
    return {
      level: 'warn',
      totalBytes,
      message: `Those files total ${formatFileSize(totalBytes)}. This may be slow, or the tab may run out of memory on a phone or low-memory device.`,
    };
  }
  return { level: 'ok', totalBytes, message: null };
}
