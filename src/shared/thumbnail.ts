const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.m4v', '.avi']);

/**
 * Extracts a YouTube 11-char video ID from common YouTube URL formats.
 */
export function extractYouTubeVideoId(rawUrl?: string): string | null {
  const value = (rawUrl || '').trim();
  if (!value) return null;

  const watchMatch = value.match(/[?&]v=([A-Za-z0-9_-]{11})(?:[&#?]|$)/);
  if (watchMatch) return watchMatch[1];

  const shortMatch = value.match(/youtu\.be\/([A-Za-z0-9_-]{11})(?:[&#?/]|$)/i);
  if (shortMatch) return shortMatch[1];

  const pathMatch = value.match(/youtube\.com\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:[&#?/]|$)/i);
  if (pathMatch) return pathMatch[1];

  return null;
}

/**
 * Returns the best remote/data thumbnail URL for a History record without touching disk.
 * For legacy YouTube records missing `thumbnailUrl`, derives `mqdefault.jpg` from the URL.
 */
export function getHistoryThumbnailUrl(
  url?: string,
  platform?: string,
  thumbnailUrl?: string
): string | null {
  const direct = (thumbnailUrl || '').trim();
  if (direct && (direct.startsWith('https://') || direct.startsWith('http://') || direct.startsWith('data:image/'))) {
    return direct;
  }

  const lowerPlatform = (platform || '').toLowerCase();
  if (lowerPlatform === 'youtube' || (url || '').toLowerCase().includes('youtu')) {
    const ytId = extractYouTubeVideoId(url);
    if (ytId) {
      return `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`;
    }
  }

  return null;
}

export function isLocalVideoFilePath(filePath?: string): boolean {
  if (!filePath || typeof filePath !== 'string') return false;
  const dotIdx = filePath.lastIndexOf('.');
  if (dotIdx === -1) return false;
  const ext = filePath.slice(dotIdx).toLowerCase();
  return VIDEO_EXTENSIONS.has(ext);
}
