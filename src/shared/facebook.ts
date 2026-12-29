export interface FacebookFormatSizeMap {
  [resolutionLabel: string]: number;
}

export function isFacebookUrl(rawUrl: string): boolean {
  const value = (rawUrl || '').trim().toLowerCase();
  if (!value) return false;
  return /^(?:https?:\/\/)?(?:(?:www\.|m\.|web\.|mbasic\.)?facebook\.com|fb\.watch|fb\.gg)\//i.test(value);
}

export function isFacebookReelUrl(rawUrl: string): boolean {
  const value = (rawUrl || '').trim().toLowerCase();
  if (!isFacebookUrl(value)) return false;
  return /\/(?:reel|reels|share\/r)\//i.test(value);
}

export function extractFacebookVideoId(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  const watchMatch = trimmed.match(/[?&]v=([A-Za-z0-9_-]+)/i);
  if (watchMatch) return watchMatch[1];

  const pathMatch = trimmed.match(
    /\/(?:reel|reels|videos|share\/[vr])\/([A-Za-z0-9_-]+)/i
  );
  if (pathMatch) return pathMatch[1];

  const shortMatch = trimmed.match(/fb\.watch\/([A-Za-z0-9_-]+)/i);
  if (shortMatch) return shortMatch[1];

  return null;
}

export function normalizeFacebookTitle(
  rawTitle?: string,
  description?: string,
  uploader?: string,
  videoId?: string
): string {
  const cleanedRaw = (rawTitle || '')
    .replace(/\s+/g, ' ')
    // Strip Facebook's prepended view/reaction prefix like "12K views · 340 reactions | "
    .replace(/^[\d.,kmbKMB]+\s+views(?:\s*[·•|]\s*[\d.,kmbKMB]+\s+(?:reactions|likes|comments|shares))*\s*[|·•-]\s*/i, '')
    .trim();

  if (cleanedRaw && !/^facebook video$/i.test(cleanedRaw) && !/^video$/i.test(cleanedRaw)) {
    return cleanedRaw.length > 110 ? `${cleanedRaw.slice(0, 107).trim()}...` : cleanedRaw;
  }

  const cleanDesc = (description || '').replace(/\s+/g, ' ').trim();
  if (cleanDesc) {
    return cleanDesc.length > 110 ? `${cleanDesc.slice(0, 107).trim()}...` : cleanDesc;
  }

  if (uploader) {
    return videoId ? `Video by ${uploader} (${videoId})` : `Video by ${uploader}`;
  }

  return videoId ? `Facebook Video (${videoId})` : 'Facebook Video';
}

export function extractFacebookResolutions(
  formats: any[] | undefined,
  fallbackWidth?: number,
  fallbackHeight?: number
): { resolutions: string[]; sizeByResolution: FacebookFormatSizeMap } {
  const sizeByResolution: FacebookFormatSizeMap = {};
  const heights = new Set<number>();

  for (const f of formats || []) {
    if (!f || f.vcodec === 'none') continue;
    const w = typeof f.width === 'number' && f.width > 0 ? f.width : 0;
    const h = typeof f.height === 'number' && f.height > 0 ? f.height : 0;
    let shortSide = w > 0 && h > 0 ? Math.min(w, h) : h || w;

    // Facebook sometimes omits dimensions on sd/hd formats while tagging format_id
    if (!shortSide && typeof f.format_id === 'string') {
      const fid = f.format_id.toLowerCase();
      if (fid === 'hd') shortSide = 720;
      else if (fid === 'sd') shortSide = 360;
    }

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
    sorted.length > 0 ? sorted.map((h) => `${h}p`) : ['1080p', '720p', '480p', '360p'];

  return { resolutions, sizeByResolution };
}

export function pickFacebookPreviewUrl(data: any): string | undefined {
  const formats: any[] = Array.isArray(data?.formats) ? data.formats : [];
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

export function estimateFacebookFileSizeBytes(
  durationSec: number,
  mode: 'video' | 'audio',
  quality: string,
  sizeByResolution?: FacebookFormatSizeMap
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
    return Math.round(sizeByResolution[resKey] * 1.1);
  }

  const height = resKey ? parseInt(resKey, 10) : 1080;
  const mbps =
    height >= 1080 ? 3.5 : height >= 720 ? 2.0 : height >= 480 ? 1.0 : 0.6;
  return Math.round((mbps * 1_000_000 * dur) / 8);
}
