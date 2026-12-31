import fs from 'fs';
import path from 'path';
import { formatBytes } from '../../shared/format';

export const LOW_DISK_ABSOLUTE_BYTES = 1_000_000_000; // 1 GB
export const LOW_DISK_BUFFER_BYTES = 250_000_000; // 250 MB safety margin

export interface DiskSpaceCheckResult {
  low: boolean;
  freeBytes: number | null;
  requiredBytes: number;
  message: string;
}

/**
 * Walks up from `targetDir` until an existing directory is found, then reads
 * free disk space via Node's built-in `fs.statfsSync`.
 */
export function getFreeDiskSpaceBytes(targetDir: string): number | null {
  try {
    let probe = path.resolve(targetDir || process.cwd());
    while (!fs.existsSync(probe)) {
      const parent = path.dirname(probe);
      if (parent === probe) return null;
      probe = parent;
    }
    const stat = fs.statfsSync(probe);
    const freeBytes = Number(stat.bavail) * Number(stat.bsize);
    return Number.isFinite(freeBytes) && freeBytes >= 0 ? freeBytes : null;
  } catch {
    return null;
  }
}

/**
 * Pure threshold check for low disk space warnings before large downloads or playlists.
 */
export function evaluateDiskSpace(
  freeBytes: number | null,
  estimatedBytes = 0,
  bufferBytes = LOW_DISK_BUFFER_BYTES,
  absoluteFloorBytes = LOW_DISK_ABSOLUTE_BYTES
): DiskSpaceCheckResult {
  const safeEstimated = Math.max(0, Number(estimatedBytes) || 0);
  const requiredBytes = safeEstimated > 0 ? safeEstimated + bufferBytes : absoluteFloorBytes;

  if (freeBytes === null || !Number.isFinite(freeBytes)) {
    return { low: false, freeBytes: null, requiredBytes, message: '' };
  }

  const isLow =
    (safeEstimated > 0 && freeBytes < safeEstimated + bufferBytes) ||
    freeBytes < absoluteFloorBytes;

  if (!isLow) {
    return { low: false, freeBytes, requiredBytes, message: '' };
  }

  const freeText = formatBytes(freeBytes);
  const message =
    safeEstimated > 0
      ? `Low disk space: ${freeText} free (estimated need ≈ ${formatBytes(safeEstimated)}). Free up space before downloading.`
      : `Low disk space: only ${freeText} free on the download drive.`;

  return { low: true, freeBytes, requiredBytes, message };
}

export function checkDiskSpaceForTarget(targetDir: string, estimatedBytes = 0): DiskSpaceCheckResult {
  return evaluateDiskSpace(getFreeDiskSpaceBytes(targetDir), estimatedBytes);
}
