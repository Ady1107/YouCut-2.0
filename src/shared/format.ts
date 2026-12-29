/**
 * Single source of truth for file sizes, download speeds, ETA, and relative timestamps.
 *
 * UNIT SYSTEM: Decimal SI (base 1000) everywhere in YouCut v2.0.
 * - Sizes: B, KB (1,000 B), MB (1,000,000 B), GB (1,000,000,000 B)
 * - Speeds: B/s, KB/s, MB/s, GB/s
 *
 * Using one decimal unit system across main process and renderer prevents
 * mismatches such as yt-dlp reporting "1.55 MiB/s" while the overview strip
 * reports "2.0 MB/s".
 */

export const UNIT_BASE = 1000;

export function formatBytes(bytes: number): string {
  if (!bytes || !isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= UNIT_BASE ** 3) {
    return `${(bytes / UNIT_BASE ** 3).toFixed(2)} GB`;
  }
  if (bytes >= UNIT_BASE ** 2) {
    return `${(bytes / UNIT_BASE ** 2).toFixed(1)} MB`;
  }
  if (bytes >= UNIT_BASE) {
    return `${(bytes / UNIT_BASE).toFixed(0)} KB`;
  }
  return `${Math.round(bytes)} B`;
}

export function formatMB(bytes: number): string {
  if (!bytes || !isFinite(bytes) || bytes <= 0) return '0.0';
  return (bytes / UNIT_BASE ** 2).toFixed(1);
}

export function formatSpeed(bps: number): string {
  if (!bps || !isFinite(bps) || bps <= 0) return '—';
  if (bps >= UNIT_BASE ** 3) {
    return `${(bps / UNIT_BASE ** 3).toFixed(1)} GB/s`;
  }
  if (bps >= UNIT_BASE ** 2) {
    return `${(bps / UNIT_BASE ** 2).toFixed(1)} MB/s`;
  }
  if (bps >= UNIT_BASE) {
    return `${(bps / UNIT_BASE).toFixed(0)} KB/s`;
  }
  return `${Math.round(bps)} B/s`;
}

export function formatEta(seconds: number): string {
  if (!seconds || !isFinite(seconds) || seconds <= 0) return '—';
  const s = Math.max(1, Math.round(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function formatRelativeDoneTime(finishedAtMs?: number, nowMs: number = Date.now()): string {
  if (!finishedAtMs) return 'Done';
  const diffSec = Math.max(0, Math.floor((nowMs - finishedAtMs) / 1000));
  if (diffSec < 60) return 'Done · just now';
  if (diffSec < 3600) return `Done · ${Math.floor(diffSec / 60)} min ago`;
  if (diffSec < 86400) return `Done · ${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 30) return `Done · ${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `Done · ${months}mo ago`;
  const years = Math.floor(days / 365);
  return `Done · ${years}y ago`;
}
