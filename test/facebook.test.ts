import { describe, it, expect } from 'vitest';
import {
  isFacebookUrl,
  isFacebookReelUrl,
  extractFacebookVideoId,
  normalizeFacebookTitle,
  extractFacebookResolutions,
  pickFacebookPreviewUrl,
  estimateFacebookFileSizeBytes
} from '../src/shared/facebook';
import { classifyErrorFromStderr } from '../src/main/download/errors';
import { buildFormatArgs } from '../src/main/download/formatSelector';

describe('Facebook URL detection helpers', () => {
  it('detects Facebook Watch, video, reel, share, and short links while rejecting spoofs', () => {
    expect(isFacebookUrl('https://www.facebook.com/watch/?v=1234567890')).toBe(true);
    expect(isFacebookUrl('https://m.facebook.com/watch?v=987654321')).toBe(true);
    expect(isFacebookUrl('https://www.facebook.com/reel/1122334455/')).toBe(true);
    expect(isFacebookUrl('https://www.facebook.com/reels/1122334455/')).toBe(true);
    expect(isFacebookUrl('https://www.facebook.com/somepage/videos/5544332211/')).toBe(true);
    expect(isFacebookUrl('https://www.facebook.com/share/v/abc123XYZ/')).toBe(true);
    expect(isFacebookUrl('https://www.facebook.com/share/r/rel456ABC/')).toBe(true);
    expect(isFacebookUrl('https://fb.watch/abc_DEF-12/')).toBe(true);
    expect(isFacebookUrl('https://fb.gg/v/game123/')).toBe(true);
    expect(isFacebookUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(false);
    expect(isFacebookUrl('https://www.instagram.com/reel/ABC123/')).toBe(false);
    expect(isFacebookUrl('https://evil-facebook.com/watch?v=123')).toBe(false);
  });

  it('distinguishes Facebook Reels from Watch and regular videos', () => {
    expect(isFacebookReelUrl('https://www.facebook.com/reel/1122334455/')).toBe(true);
    expect(isFacebookReelUrl('https://www.facebook.com/reels/1122334455/')).toBe(true);
    expect(isFacebookReelUrl('https://www.facebook.com/share/r/rel456ABC/')).toBe(true);
    expect(isFacebookReelUrl('https://www.facebook.com/watch/?v=1234567890')).toBe(false);
    expect(isFacebookReelUrl('https://www.facebook.com/share/v/abc123XYZ/')).toBe(false);
  });

  it('extracts video ID from valid Facebook URL formats', () => {
    expect(extractFacebookVideoId('https://www.facebook.com/watch/?v=1234567890&ref=sharing')).toBe('1234567890');
    expect(extractFacebookVideoId('https://www.facebook.com/reel/99887766/')).toBe('99887766');
    expect(extractFacebookVideoId('https://www.facebook.com/creator/videos/44556677/')).toBe('44556677');
    expect(extractFacebookVideoId('https://www.facebook.com/share/v/AbC_123/')).toBe('AbC_123');
    expect(extractFacebookVideoId('https://www.facebook.com/share/r/ReL_456/')).toBe('ReL_456');
    expect(extractFacebookVideoId('https://fb.watch/xYz-99/')).toBe('xYz-99');
    expect(extractFacebookVideoId('https://www.facebook.com/groups/')).toBeNull();
  });
});

describe('Facebook metadata normalization & quality extraction', () => {
  it('strips prepended view/reaction counts and preserves Hindi/Unicode', () => {
    expect(
      normalizeFacebookTitle(
        '12K views · 340 reactions | पहाड़ों की खूबसूरत सुबह',
        'Fallback caption',
        'Nature Page',
        '123'
      )
    ).toBe('पहाड़ों की खूबसूरत सुबह');
    expect(normalizeFacebookTitle('Facebook video', 'Awesome clip description', 'Creator', '123')).toBe(
      'Awesome clip description'
    );
    expect(normalizeFacebookTitle('', '', 'Creator', '123')).toBe('Video by Creator (123)');
    expect(normalizeFacebookTitle('', '', '', '123')).toBe('Facebook Video (123)');
  });

  it('uses short-side resolution for both landscape Watch and vertical Reels plus hd/sd fallback', () => {
    const landscape = extractFacebookResolutions([
      { vcodec: 'avc1', width: 1920, height: 1080, filesize: 12_000_000 },
      { vcodec: 'avc1', width: 1280, height: 720, filesize_approx: 6_500_000 },
      { vcodec: 'none', acodec: 'mp4a', filesize: 900_000 }
    ]);
    expect(landscape.resolutions).toEqual(['1080p', '720p']);
    expect(landscape.sizeByResolution['1080p']).toBe(12_000_000);
    expect(landscape.sizeByResolution['720p']).toBe(6_500_000);

    const vertical = extractFacebookResolutions([
      { vcodec: 'avc1', width: 1080, height: 1920, filesize: 9_000_000 },
      { vcodec: 'avc1', width: 720, height: 1280, filesize: 5_000_000 }
    ]);
    expect(vertical.resolutions).toEqual(['1080p', '720p']);

    const hdSd = extractFacebookResolutions([
      { vcodec: 'avc1', format_id: 'hd' },
      { vcodec: 'avc1', format_id: 'sd' }
    ]);
    expect(hdSd.resolutions).toEqual(['720p', '360p']);
  });

  it('falls back to default resolutions when format metadata is empty', () => {
    const { resolutions } = extractFacebookResolutions([]);
    expect(resolutions).toEqual(['1080p', '720p', '480p', '360p']);
  });

  it('prefers progressive HTTPS muxed MP4 and skips m3u8 streams for preview', () => {
    const preview = pickFacebookPreviewUrl({
      formats: [
        { url: 'https://cdn.fb.example/video-only.mp4', vcodec: 'avc1', acodec: 'none', width: 1920, height: 1080, ext: 'mp4' },
        { url: 'https://cdn.fb.example/stream.m3u8', vcodec: 'avc1', acodec: 'mp4a', width: 1280, height: 720, protocol: 'm3u8_native', ext: 'mp4' },
        { url: 'https://cdn.fb.example/muxed-720.mp4', vcodec: 'avc1', acodec: 'mp4a', width: 1280, height: 720, ext: 'mp4' },
        { url: 'https://cdn.fb.example/muxed-360.mp4', vcodec: 'avc1', acodec: 'mp4a', width: 640, height: 360, ext: 'mp4' }
      ]
    });
    expect(preview).toBe('https://cdn.fb.example/muxed-720.mp4');
  });

  it('estimates file sizes for video and audio-only modes', () => {
    expect(estimateFacebookFileSizeBytes(60, 'audio', '320 kbps (High)')).toBe(2_400_000);
    expect(estimateFacebookFileSizeBytes(30, 'video', '720p', { '720p': 5_000_000 })).toBe(5_500_000);
    expect(estimateFacebookFileSizeBytes(20, 'video', 'Best available · 1080p')).toBeGreaterThan(5_000_000);
    expect(estimateFacebookFileSizeBytes(0, 'video', '720p')).toBe(0);
  });
});

describe('Facebook error classification & format arguments', () => {
  it('classifies Facebook login/cannot-parse errors cleanly without referencing cookies', () => {
    const err = classifyErrorFromStderr('ERROR: [facebook] 123456: Cannot parse data; please report this issue.');
    expect(err.type).toBe('login');
    expect(err.message).toContain('Facebook');
    expect(err.message.toLowerCase()).not.toContain('cookie');
    expect(err.isRateLimit).toBe(false);

    const err2 = classifyErrorFromStderr('ERROR: [facebook] 999: You must log in to continue.');
    expect(err2.type).toBe('login');
    expect(err2.message).toContain('Facebook');
  });

  it('builds orientation-aware format args for 720p MP4 and 320 kbps MP3', () => {
    const vidArgs = buildFormatArgs('720p', 'mp4', false);
    expect(vidArgs[vidArgs.indexOf('-S') + 1]).toBe('res:720,proto:https,ext:mp4:m4a,vcodec:h264');

    const audioArgs = buildFormatArgs('320 kbps (High)', 'mp3', true);
    expect(audioArgs[audioArgs.indexOf('--audio-format') + 1]).toBe('mp3');
    expect(audioArgs[audioArgs.indexOf('--audio-quality') + 1]).toBe('320K');
  });
});
