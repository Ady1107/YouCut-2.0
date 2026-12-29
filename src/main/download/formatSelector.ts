/**
 * Builds fast, reliable, orientation-aware yt-dlp format selection arguments.
 *
 * Key guarantees:
 * 1. Prefers direct HTTPS DASH streams over slow m3u8/HLS fragment streams
 *    (avoids YouTube 1080p Premium f616 ~293 MB HLS downloads and 403 stalls).
 * 2. Uses yt-dlp's `-S res:<N>` sorting (where `res` is min(width, height))
 *    so vertical Shorts (e.g. 480x854) and landscape videos (854x480) both
 *    resolve to the exact requested quality instead of falling back to 240p or 4K.
 * 3. Prefers MP4/M4A and H.264 (avc1) at equal resolution for fast downloads,
 *    smaller sizes, and universal playback — while still keeping higher resolutions
 *    (e.g. 1440p/4K or cinema 2048x872) when "Best available" is selected.
 */
export function buildFormatArgs(
  quality: string | undefined,
  ext: string,
  isAudioOnly: boolean
): string[] {
  const cleanExt = (ext || 'mp4').toLowerCase();

  if (isAudioOnly) {
    const audioFmt = cleanExt === 'm4a' ? 'm4a' : cleanExt === 'wav' ? 'wav' : 'mp3';
    const args = [
      '-f',
      'ba[protocol=https][ext=m4a]/ba[protocol=https]/ba/b',
      '-x',
      '--audio-format',
      audioFmt
    ];
    const kbpsMatch = (quality || '').match(/(\d+)\s*kbps/i);
    if (kbpsMatch) {
      args.push('--audio-quality', `${kbpsMatch[1]}K`);
    } else {
      args.push('--audio-quality', '0');
    }
    return args;
  }

  const cleanQuality = (quality || '').trim();
  const heightMatch = cleanQuality.match(/(\d+)p/i);
  const isSpecificHeight = Boolean(
    heightMatch && !cleanQuality.toLowerCase().startsWith('best available')
  );

  const sortSpec = isSpecificHeight
    ? `res:${parseInt(heightMatch![1], 10)},proto:https,ext:mp4:m4a,vcodec:h264`
    : 'res,proto:https,ext:mp4:m4a,vcodec:h264';

  return [
    '-f',
    'bv*[protocol=https][ext=mp4]+ba[protocol=https][ext=m4a]/bv*[protocol=https]+ba[protocol=https]/bv*+ba/b',
    '-S',
    sortSpec,
    '--merge-output-format',
    cleanExt === 'mov' ? 'mov' : 'mp4'
  ];
}
