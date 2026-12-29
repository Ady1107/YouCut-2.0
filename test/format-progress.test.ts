import { describe, it, expect } from 'vitest';
import {
  formatBytes,
  formatMB,
  formatSpeed,
  formatEta,
  formatRelativeDoneTime
} from '../src/shared/format';
import { splitStreamLines, parseFfmpegStatsLine } from '../src/main/download/progressParser';

describe('Shared Decimal SI Formatter (Gate 2 Follow-up #3)', () => {
  it('formats bytes and MB in decimal SI (base 1000)', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(500)).toBe('500 B');
    expect(formatBytes(1500)).toBe('2 KB');
    expect(formatBytes(12_400_000)).toBe('12.4 MB');
    expect(formatMB(12_400_000)).toBe('12.4');
    expect(formatBytes(1_500_000_000)).toBe('1.50 GB');
  });

  it('formats speeds in decimal SI (base 1000)', () => {
    expect(formatSpeed(0)).toBe('—');
    expect(formatSpeed(405_000)).toBe('405 KB/s');
    expect(formatSpeed(2_000_000)).toBe('2.0 MB/s');
    expect(formatSpeed(1_550_000_000)).toBe('1.6 GB/s');
  });

  it('formats ETA and relative done times cleanly (no 1059h ago)', () => {
    expect(formatEta(0)).toBe('—');
    expect(formatEta(31)).toBe('00:31');
    expect(formatEta(3725)).toBe('1:02:05');

    const now = 1_800_000_000_000;
    expect(formatRelativeDoneTime(now - 30_000, now)).toBe('Done · just now');
    expect(formatRelativeDoneTime(now - 120_000, now)).toBe('Done · 2 min ago');
    expect(formatRelativeDoneTime(now - 3 * 3600_000, now)).toBe('Done · 3h ago');
    expect(formatRelativeDoneTime(now - 10 * 86400_000, now)).toBe('Done · 10d ago');
    expect(formatRelativeDoneTime(now - 1059 * 3600_000, now)).toBe('Done · 1mo ago');
    expect(formatRelativeDoneTime(now - 65 * 86400_000, now)).toBe('Done · 2mo ago');
  });
});

describe('FFmpeg \\r-separated Progress Parser (Gate 2 Follow-up #1)', () => {
  it('splits mixed \\r and \\n progress chunks accurately', () => {
    const chunk = 'frame= 10 size= 100KiB time=00:00:01.00 speed=1.0x\rframe= 60 size= 512KiB time=00:00:05.00 speed=2.0x\nframe= 90 Lsize= 1024KiB time=00:00:10.00 speed=2.5x';
    const lines = splitStreamLines(chunk);
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('512KiB');
    expect(lines[2]).toContain('Lsize=');
  });

  it('parses active clip progress, decimal byte delta speed, and time-based ETA', () => {
    const line = 'frame= 1800 fps= 48 q=28.0 size= 12800KiB time=00:01:00.00 bitrate=1747.6kbits/s speed=2.0x';
    const parsed = parseFfmpegStatsLine(line, 120, 11_000_000, 1000, 2000);
    expect(parsed).not.toBeNull();
    expect(parsed!.percent).toBe(50);
    expect(parsed!.downloadedBytes).toBe(12800 * 1024); // 13,107,200 bytes
    expect(parsed!.speedBps).toBe(13_107_200 - 11_000_000);
    expect(parsed!.etaSec).toBe(30); // remaining 60s / 2.0x
    expect(parsed!.eta).toBe('00:30');
    expect(parsed!.totalBytes).toBe(26_214_400);
  });

  it('ignores N/A time values and handles final Lsize line', () => {
    expect(parseFfmpegStatsLine('frame= 0 size= 0KiB time=N/A bitrate=N/A speed=N/A', 120)).toBeNull();

    const finalLine = 'frame= 2880 fps= 48 q=-1.0 Lsize= 25600KiB time=00:02:00.00 bitrate=1747.6kbits/s speed=2.0x';
    const parsed = parseFfmpegStatsLine(finalLine, 120, 25_000_000, 1000, 2000);
    expect(parsed).not.toBeNull();
    expect(parsed!.percent).toBe(99);
    expect(parsed!.downloadedBytes).toBe(25600 * 1024);
    expect(parsed!.totalBytes).toBe(25600 * 1024);
    expect(parsed!.etaSec).toBe(0);
    expect(parsed!.phase).toBe('Finalizing');
  });
});
