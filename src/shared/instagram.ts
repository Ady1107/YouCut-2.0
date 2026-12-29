export interface InstagramFormatSizeMap {
  [resolutionLabel: string]: number;
}

export function isInstagramUrl(rawUrl: string): boolean {
  const value = (rawUrl || '').trim().toLowerCase();
  if (!value) return false;
  return /^(?:https?:\/\/)?(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\//i.test(value);
}

export function isInstagramReelUrl(rawUrl: string): boolean {
  const value = (rawUrl || '').trim().toLowerCase();
  if (!isInstagramUrl(value)) return false;
  return /\/(?:reels?|share\/reel)\//i.test(value);
}

export function extractInstagramShortcode(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  const match = trimmed.match(/\/(?:reels?|p|tv|share\/reel)\/([A-Za-z0-9_-]+)/i);
  return match ? match[1] : null;
}

export function normalizeInstagramTitle(
  rawTitle?: string,
  description?: string,
  uploader?: string,
  shortcode?: string
): string {
  const candidate = (rawTitle || description || '').replace(/\s+/g, ' ').trim();
  // yt-dlp sometimes produces generic "Video by username" titles
  if (candidate && !/^video by /i.test(candidate)) {
    return candidate.length > 110 ? `${candidate.slice(0, 107).trim()}...` : candidate;
  }
  const cleanDesc = (description || '').replace(/\s+/g, ' ').trim();
  if (cleanDesc) {
    return cleanDesc.length > 110 ? `${cleanDesc.slice(0, 107).trim()}...` : cleanDesc;
  }
  if (uploader) {
    return shortcode ? `Reel by ${uploader} (${shortcode})` : `Reel by ${uploader}`;
  }
  return shortcode ? `Instagram Reel (${shortcode})` : 'Instagram Reel';
}

export function extractShortSideResolutions(
  formats: any[] | undefined,
  fallbackWidth?: number,
  fallbackHeight?: number
): { resolutions: string[]; sizeByResolution: InstagramFormatSizeMap } {
  const sizeByResolution: InstagramFormatSizeMap = {};
  const heights = new Set<number>();

  for (const f of formats || []) {
    if (!f || f.vcodec === 'none') continue;
    const w = typeof f.width === 'number' && f.width > 0 ? f.width : 0;
    const h = typeof f.height === 'number' && f.height > 0 ? f.height : 0;
    if (!w && !h) continue;
    const shortSide = w > 0 && h > 0 ? Math.min(w, h) : h || w;
    if (shortSide < 144) continue;
    heights.add(shortSide);

    const key = `${shortSide}p`;
    const bytes =
      typeof f.filesize === 'number' && f.filesize > 0
        ? f.filesize
        : typeof f.filesize_approx === 'number' && f.filesize_approx > 0
          ? f.filesize_approx
          : 0;
    if (bytes > 0 && (!sizeByResolution[key] || bytes > sizeByResolution[key])) {
      sizeByResolution[key] = bytes;
    }
  }

  if (heights.size === 0 && (fallbackWidth || fallbackHeight)) {
    const shortSide =
      fallbackWidth && fallbackHeight
        ? Math.min(fallbackWidth, fallbackHeight)
        : fallbackHeight || fallbackWidth || 0;
    if (shortSide >= 144) heights.add(shortSide);
  }

  const sorted = Array.from(heights).sort((a, b) => b - a);
  const resolutions =
    sorted.length > 0 ? sorted.map((h) => `${h}p`) : ['1080p', '720p', '540p', '360p'];

  return { resolutions, sizeByResolution };
}

export function pickInstagramPreviewUrl(data: any): string | undefined {
  const formats: any[] = Array.isArray(data?.formats) ? data.formats : [];
  // Prefer a progressive HTTPS MP4 with both video and audio for instant <video> playback
  const muxed = formats
    .filter(
      (f) =>
        f &&
        typeof f.url === 'string' &&
        f.url.startsWith('http') &&
        f.vcodec &&
        f.vcodec !== 'none' &&
        f.acodec &&
        f.acodec !== 'none' &&
        (f.ext === 'mp4' || !f.ext) &&
        !(typeof f.protocol === 'string' && f.protocol.includes('m3u8'))
    )
    .sort((a, b) => {
      const aShort = a.width && a.height ? Math.min(a.width, a.height) : a.height || 0;
      const bShort = b.width && b.height ? Math.min(b.width, b.height) : b.height || 0;
      return bShort - aShort;
    });

  if (muxed.length > 0) return muxed[0].url;

  if (
    typeof data?.url === 'string' &&
    data.url.startsWith('http') &&
    !data.url.includes('.m3u8')
  ) {
    return data.url;
  }

  return undefined;
}

export function estimateInstagramFileSizeBytes(
  durationSec: number,
  mode: 'video' | 'audio',
  quality: string,
  sizeByResolution?: InstagramFormatSizeMap
): number {
  const dur = Math.max(0, durationSec || 0);
  if (dur === 0) return 0;

  if (mode === 'audio') {
    const kbpsMatch = (quality || '').match(/(\d+)\s*kbps/i);
    const kbps = kbpsMatch ? parseInt(kbpsMatch[1], 10) : 192;
    return Math.round((kbps * 1000 * dur) / 8);
  }

  const resMatch = (quality || '').match(/(\d+p)/i);
  const resKey = resMatch ? resMatch[1].toLowerCase() : '';
  if (resKey && sizeByResolution && sizeByResolution[resKey] > 0) {
    // Include rough ~10% headroom for muxed audio when format size was video-only
    return Math.round(sizeByResolution[resKey] * 1.1);
  }

  const height = resKey ? parseInt(resKey, 10) : 1080;
  // Conservative Mbps estimates for vertical H.264 Reels
  const mbps =
    height >= 1080 ? 3.5 : height >= 720 ? 2.0 : height >= 540 ? 1.2 : height >= 480 ? 1.0 : 0.6;
  return Math.round((mbps * 1_000_000 * dur) / 8);
}
