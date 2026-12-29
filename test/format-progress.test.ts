import { describe, it, expect } from 'vitest';
import {
  formatBytes,
  formatMB,
  formatSpeed,
  formatEta,
  formatRelativeDoneTime
} from '../src/shared/format';
import { splitStreamLines, parseFfmpegStatsLine } from '../src/main/download/progressParser';
import { buildFormatArgs } from '../src/main/download/formatSelector';
import { classifyErrorFromStderr } from '../src/main/download/errors';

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

describe('HTTPS Orientation-Aware Format Selector & 403 Classification', () => {
  it('uses res:<H> and proto:https for specific video resolutions (fixes vertical Shorts)', () => {
    const args = buildFormatArgs('480p', 'mp4', false);
    expect(args).toContain('-S');
    const sortArg = args[args.indexOf('-S') + 1];
    expect(sortArg).toBe('res:480,proto:https,ext:mp4:m4a,vcodec:h264');
    const fmtArg = args[args.indexOf('-f') + 1];
    expect(fmtArg).toContain('protocol=https');
    expect(args).toContain('--merge-output-format');
    expect(args[args.indexOf('--merge-output-format') + 1]).toBe('mp4');
  });

  it('prefers direct HTTPS H.264 for Best available (avoids f616 m3u8 Premium HLS)', () => {
    const args = buildFormatArgs('Best available · 1080p', 'mp4', false);
    expect(args[args.indexOf('-S') + 1]).toBe('res,proto:https,ext:mp4:m4a,vcodec:h264');
  });

  it('prefers direct HTTPS audio for audio-only downloads', () => {
    const args = buildFormatArgs('192 kbps', 'mp3', true);
    expect(args[args.indexOf('-f') + 1]).toContain('ba[protocol=https]');
    expect(args[args.indexOf('--audio-format') + 1]).toBe('mp3');
    expect(args[args.indexOf('--audio-quality') + 1]).toBe('192K');
  });

  it('does not freeze whole queue on single-video HTTP 403, only on HTTP 429', () => {
    const err403 = classifyErrorFromStderr('ERROR: unable to download video data: HTTP Error 403: Forbidden', 1);
    expect(err403.type).toBe('403');
    expect(err403.isRateLimit).toBe(false);

    const err429 = classifyErrorFromStderr('ERROR: [youtube] HTTP Error 429: Too Many Requests', 1);
    expect(err429.type).toBe('429');
    expect(err429.isRateLimit).toBe(true);
  });
});
