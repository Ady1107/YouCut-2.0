/**
 * B1 & B2: Progress Parser
 * Parses both yt-dlp numeric JSON progress output and FFmpeg \r-separated stats lines for section clipping.
 * Uses decimal SI units (base 1000) via src/shared/format.ts everywhere.
 */
import { formatBytes, formatSpeed, formatEta } from '../../shared/format';

export { formatBytes, formatSpeed, formatEta };

export interface ParsedProgress {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBps: number;
  speed: string;
  etaSec: number;
  eta: string;
  phase?: string;
  rawLine?: string;
}

export function parseHmsToSeconds(hmsStr: string): number {
  if (!hmsStr || typeof hmsStr !== 'string') return 0;
  const parts = hmsStr.trim().split(':');
  if (parts.length === 3) {
    const h = parseFloat(parts[0]) || 0;
    const m = parseFloat(parts[1]) || 0;
    const s = parseFloat(parts[2]) || 0;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const m = parseFloat(parts[0]) || 0;
    const s = parseFloat(parts[1]) || 0;
    return m * 60 + s;
  }
  return parseFloat(hmsStr) || 0;
}

function parseSizeToBytes(valStr: string, unitRaw: string): number {
  const val = parseFloat(valStr);
  if (!isFinite(val) || val < 0) return 0;
  const unit = (unitRaw || 'kib').toLowerCase();
  if (unit === 'gib') return Math.round(val * 1024 ** 3);
  if (unit === 'gb') return Math.round(val * 1000 ** 3);
  if (unit === 'mib') return Math.round(val * 1024 ** 2);
  if (unit === 'mb' || unit === 'm') return Math.round(val * 1000 ** 2);
  if (unit === 'kib') return Math.round(val * 1024);
  if (unit === 'kb' || unit === 'k') return Math.round(val * 1000);
  if (unit === 'b') return Math.round(val);
  return Math.round(val * 1024);
}

/**
 * Parses FFmpeg stats line emitted to stderr/stdout separated by \r or \n.
 * e.g. "frame= 147 fps= 19 q=31.0 size=     512KiB time=00:00:02.41 bitrate=1735.7kbits/s speed=0.311x"
 * e.g. "frame= 300 fps= 23 q=-1.0 Lsize=    2542KiB time=00:00:04.96 bitrate=4192.5kbits/s speed=0.375x"
 */
export function parseFfmpegStatsLine(
  line: string,
  clipDurationSec: number,
  lastBytes = 0,
  lastTimeMs = Date.now(),
  nowMs = Date.now()
): ParsedProgress | null {
  if (!line || (!line.includes('time=') && !line.includes('size=') && !line.includes('Lsize='))) {
    return null;
  }

  // Extract time=HH:MM:SS.xx
  const timeMatch = line.match(/time=\s*(-?[0-9:.]+|N\/A)/i);
  if (!timeMatch || timeMatch[1].toUpperCase() === 'N/A' || timeMatch[1].startsWith('-')) {
    return null;
  }

  const currentTimeSec = parseHmsToSeconds(timeMatch[1]);
  if (!isFinite(currentTimeSec) || currentTimeSec < 0) return null;

  // Extract size= (or Lsize=)
  let bytesWritten = lastBytes;
  const sizeMatch = line.match(/(?:L?size)=\s*([0-9.]+)\s*([kKmMgG]?[iI]?[bB]?)/);
  if (sizeMatch) {
    const parsedSize = parseSizeToBytes(sizeMatch[1], sizeMatch[2]);
    if (parsedSize > 0) bytesWritten = parsedSize;
  }

  // Extract speed multiplier (e.g. speed=0.311x or speed=1.2x)
  let speedMultiplier = 0;
  const speedMatch = line.match(/speed=\s*([0-9.]+)x/i);
  if (speedMatch) {
    speedMultiplier = parseFloat(speedMatch[1]) || 0;
  }

  const duration = Math.max(1, clipDurationSec);
  const fraction = Math.min(0.99, Math.max(0, currentTimeSec / duration));
  const percent = Math.round(fraction * 100);
  const isFinal = line.includes('Lsize=');

  // Estimate speed in bytes per second from real byte delta over elapsed time
  let speedBps = 0;
  const timeDeltaSec = (nowMs - lastTimeMs) / 1000;
  if (timeDeltaSec >= 0.25 && bytesWritten > lastBytes) {
    speedBps = Math.round((bytesWritten - lastBytes) / timeDeltaSec);
  }

  // Estimate total output bytes once we have meaningful elapsed clip time & written bytes
  const totalBytes = isFinal
    ? bytesWritten
    : bytesWritten > 0 && fraction >= 0.02
      ? Math.round(bytesWritten / fraction)
      : 0;

  // ETA = remaining clip duration / processing speed multiplier
  const remainingClipSec = Math.max(0, duration - currentTimeSec);
  const etaSec = isFinal
    ? 0
    : speedMultiplier > 0.01
      ? Math.round(remainingClipSec / speedMultiplier)
      : 0;

  return {
    percent: isFinal ? 99 : percent,
    downloadedBytes: bytesWritten,
    totalBytes,
    speedBps,
    speed: formatSpeed(speedBps),
    etaSec,
    eta: formatEta(etaSec),
    phase: isFinal ? 'Finalizing' : 'Encoding clip',
    rawLine: line
  };
}

/**
 * Splits streaming chunks on BOTH \r and \n to handle carriage returns properly.
 */
export function splitStreamLines(chunk: string): string[] {
  if (!chunk) return [];
  return chunk.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
}
