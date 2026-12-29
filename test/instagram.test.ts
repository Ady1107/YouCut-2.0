import { describe, it, expect } from 'vitest';
import {
  isInstagramUrl,
  isInstagramReelUrl,
  extractInstagramShortcode,
  normalizeInstagramTitle,
  extractShortSideResolutions,
  pickInstagramPreviewUrl,
  estimateInstagramFileSizeBytes
} from '../src/shared/instagram';
import { classifyErrorFromStderr } from '../src/main/download/errors';
import { buildFormatArgs } from '../src/main/download/formatSelector';

describe('Instagram URL detection helpers', () => {
  it('detects Instagram Reel, post, tv, share, and short links', () => {
    expect(isInstagramUrl('https://www.instagram.com/reel/ABC123xyz/')).toBe(true);
    expect(isInstagramUrl('https://instagram.com/reels/XYZ_99/')).toBe(true);
    expect(isInstagramUrl('https://www.instagram.com/p/POST123/')).toBe(true);
    expect(isInstagramUrl('https://m.instagram.com/share/reel/SHARE1/')).toBe(true);
    expect(isInstagramUrl('https://instagr.am/p/SHORT1/')).toBe(true);
    expect(isInstagramUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(false);
    expect(isInstagramUrl('https://evil-instagram.com/reel/abc')).toBe(false);
  });

  it('distinguishes Reels from non-reel Instagram links', () => {
    expect(isInstagramReelUrl('https://www.instagram.com/reel/ABC123/')).toBe(true);
    expect(isInstagramReelUrl('https://www.instagram.com/reels/ABC123/')).toBe(true);
    expect(isInstagramReelUrl('https://www.instagram.com/share/reel/ABC123/')).toBe(true);
    expect(isInstagramReelUrl('https://www.instagram.com/p/POST123/')).toBe(false);
  });

  it('extracts shortcode from valid Instagram URLs', () => {
    expect(extractInstagramShortcode('https://www.instagram.com/reel/CxYz_12-3/?igsh=abc')).toBe('CxYz_12-3');
    expect(extractInstagramShortcode('https://www.instagram.com/p/DEF456/')).toBe('DEF456');
    expect(extractInstagramShortcode('https://www.instagram.com/explore/')).toBeNull();
  });
});

describe('Instagram metadata normalization & quality extraction', () => {
  it('replaces generic "Video by" titles with caption or fallback', () => {
    expect(
      normalizeInstagramTitle('Video by creator', 'सूर्यास्त की सुंदर रील\n#nature', 'creator', 'ABC')
    ).toBe('सूर्यास्त की सुंदर रील #nature');
    expect(normalizeInstagramTitle('Video by creator', '', 'creator', 'ABC')).toBe('Reel by creator (ABC)');
    expect(normalizeInstagramTitle('Custom Reel Title', 'Caption', 'creator', 'ABC')).toBe('Custom Reel Title');
  });

  it('uses short-side resolution for vertical Reels (1080x1920 -> 1080p)', () => {
    const formats = [
      { vcodec: 'avc1', width: 1080, height: 1920, filesize: 8_000_000 },
      { vcodec: 'avc1', width: 720, height: 1280, filesize_approx: 4_500_000 },
      { vcodec: 'avc1', width: 540, height: 960, filesize: 2_500_000 },
      { vcodec: 'none', acodec: 'mp4a', filesize: 500_000 }
    ];
    const { resolutions, sizeByResolution } = extractShortSideResolutions(formats);
    expect(resolutions).toEqual(['1080p', '720p', '540p']);
    expect(sizeByResolution['1080p']).toBe(8_000_000);
    expect(sizeByResolution['720p']).toBe(4_500_000);
  });

  it('falls back gracefully when no format dimensions exist', () => {
    const { resolutions } = extractShortSideResolutions([]);
    expect(resolutions).toEqual(['1080p', '720p', '540p', '360p']);
  });

  it('prefers progressive HTTPS MP4 with audio+video for preview playback', () => {
    const preview = pickInstagramPreviewUrl({
      formats: [
        { url: 'https://cdn.example/video-only.mp4', vcodec: 'avc1', acodec: 'none', width: 1080, height: 1920, ext: 'mp4' },
        { url: 'https://cdn.example/stream.m3u8', vcodec: 'avc1', acodec: 'mp4a', width: 720, height: 1280, protocol: 'm3u8_native', ext: 'mp4' },
        { url: 'https://cdn.example/muxed-720.mp4', vcodec: 'avc1', acodec: 'mp4a', width: 720, height: 1280, ext: 'mp4' },
        { url: 'https://cdn.example/muxed-540.mp4', vcodec: 'avc1', acodec: 'mp4a', width: 540, height: 960, ext: 'mp4' }
      ]
    });
    expect(preview).toBe('https://cdn.example/muxed-720.mp4');
  });

  it('estimates file sizes for video and audio-only modes', () => {
    const audioBytes = estimateInstagramFileSizeBytes(60, 'audio', '320 kbps (High)');
    expect(audioBytes).toBe(2_400_000);

    const exactVideo = estimateInstagramFileSizeBytes(30, 'video', '720p', { '720p': 5_000_000 });
    expect(exactVideo).toBe(5_500_000);

    const fallbackVideo = estimateInstagramFileSizeBytes(20, 'video', 'Best available · 1080p');
    expect(fallbackVideo).toBeGreaterThan(5_000_000);
  });
});

describe('Instagram error classification & format arguments', () => {
  it('classifies Instagram login/empty media response as actionable login error', () => {
    const err = classifyErrorFromStderr('ERROR: [Instagram] ABC123: Requested content is not available, rate-limit reached or login required.');
    expect(err.type).toBe('login');
    expect(err.message).toContain('Instagram');
    expect(err.isRateLimit).toBe(false);
  });

  it('builds orientation-aware format args for Reels and MP3 extraction', () => {
    const vidArgs = buildFormatArgs('720p', 'mp4', false);
    expect(vidArgs[vidArgs.indexOf('-S') + 1]).toBe('res:720,proto:https,ext:mp4:m4a,vcodec:h264');

    const audioArgs = buildFormatArgs('320 kbps (High)', 'mp3', true);
    expect(audioArgs[audioArgs.indexOf('--audio-format') + 1]).toBe('mp3');
    expect(audioArgs[audioArgs.indexOf('--audio-quality') + 1]).toBe('320K');
  });
});
