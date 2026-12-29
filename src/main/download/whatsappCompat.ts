import { execFile, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { getBinaryPath } from '../config/paths';

export interface ProbeStream {
  index?: number;
  codec_type?: string;
  codec_name?: string;
  codec_tag_string?: string;
  profile?: string;
  level?: number;
  pix_fmt?: string;
  sample_rate?: string | number;
  channels?: number;
}

export interface WhatsAppCompatAssessment {
  compatible: boolean;
  skip: boolean;
  needsVideoTranscode: boolean;
  needsAudioTranscode: boolean;
  needsRemux: boolean;
  reasons: string[];
}

export interface WhatsAppCompatOptions {
  onSpawnPid?: (pid: number) => void;
  onExitPid?: (pid: number) => void;
  timeoutMs?: number;
}

export interface WhatsAppCompatResult {
  changed: boolean;
  reasons: string[];
  error?: string;
}

const SAFE_H264_PROFILES = /^(constrained baseline|baseline|main|high)$/i;
const SAFE_AAC_LC_PROFILE = /^(?:aac\s*)?lc$/i;
const SAFE_SAMPLE_RATES = new Set([44100, 48000]);

/**
 * Scans top-level ISO BMFF / MP4 boxes without loading the file into memory.
 * Returns true when `moov` appears before `mdat` (faststart / progressive playback).
 */
export function hasMoovBeforeMdat(filePath: string): boolean {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const fileSize = fs.fstatSync(fd).size;
    const header = Buffer.alloc(16);
    let offset = 0;

    while (offset + 8 <= fileSize) {
      const bytesRead = fs.readSync(fd, header, 0, Math.min(16, fileSize - offset), offset);
      if (bytesRead < 8) break;

      let boxSize = header.readUInt32BE(0);
      const boxType = header.toString('ascii', 4, 8);

      if (boxType === 'moov') return true;
      if (boxType === 'mdat') return false;

      if (boxSize === 1) {
        if (bytesRead < 16) break;
        const largeSize = header.readBigUInt64BE(8);
        if (largeSize < 16n) break;
        offset += Number(largeSize);
      } else if (boxSize === 0) {
        break;
      } else if (boxSize < 8) {
        break;
      } else {
        offset += boxSize;
      }
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

/**
 * Evaluates whether a downloaded MP4 satisfies WhatsApp's strict media requirements:
 * - Single H.264 (avc1) video stream, 8-bit yuv420p, Baseline/Main/High profile, level <= 4.2
 * - Optional single AAC-LC audio stream, stereo or mono, 44.1 kHz or 48 kHz
 * - No extra subtitle/data/attachment tracks
 * - Faststart (`moov` atom before `mdat`)
 */
export function assessWhatsAppMp4Compatibility(
  streams: ProbeStream[],
  moovFirst: boolean
): WhatsAppCompatAssessment {
  const safeStreams = Array.isArray(streams) ? streams : [];
  const video = safeStreams.find((s) => s?.codec_type === 'video');
  const audio = safeStreams.find((s) => s?.codec_type === 'audio');

  if (!video) {
    return {
      compatible: true,
      skip: true,
      needsVideoTranscode: false,
      needsAudioTranscode: false,
      needsRemux: false,
      reasons: []
    };
  }

  const reasons: string[] = [];
  let needsVideoTranscode = false;
  let needsAudioTranscode = false;

  const vCodec = (video.codec_name || '').toLowerCase();
  const vProfile = (video.profile || '').trim();
  const vTag = (video.codec_tag_string || '').toLowerCase();
  const vPixFmt = (video.pix_fmt || '').toLowerCase();
  const vLevel = typeof video.level === 'number' ? video.level : 0;

  if (vCodec !== 'h264') {
    needsVideoTranscode = true;
    reasons.push(`video codec ${vCodec || 'unknown'} -> h264`);
  } else if (vPixFmt && vPixFmt !== 'yuv420p') {
    needsVideoTranscode = true;
    reasons.push(`pixel format ${vPixFmt} -> yuv420p`);
  } else if (vTag && vTag !== 'avc1') {
    needsVideoTranscode = true;
    reasons.push(`video tag ${vTag} -> avc1`);
  } else if (vLevel > 42) {
    needsVideoTranscode = true;
    reasons.push(`h264 level ${vLevel} -> 4.1`);
  } else if (vProfile && !SAFE_H264_PROFILES.test(vProfile)) {
    needsVideoTranscode = true;
    reasons.push(`h264 profile ${vProfile} -> Main`);
  }

  if (audio) {
    const aCodec = (audio.codec_name || '').toLowerCase();
    const aProfile = (audio.profile || '').trim();
    const aChannels = typeof audio.channels === 'number' ? audio.channels : 0;
    const aSampleRate = Number(audio.sample_rate || 0);

    if (aCodec !== 'aac') {
      needsAudioTranscode = true;
      reasons.push(`audio codec ${aCodec || 'unknown'} -> AAC-LC`);
    } else if (!SAFE_AAC_LC_PROFILE.test(aProfile)) {
      needsAudioTranscode = true;
      reasons.push(`audio profile ${aProfile || 'unknown'} -> AAC-LC`);
    } else if (aChannels > 2) {
      needsAudioTranscode = true;
      reasons.push(`audio channels ${aChannels} -> stereo`);
    } else if (aSampleRate > 0 && !SAFE_SAMPLE_RATES.has(aSampleRate)) {
      needsAudioTranscode = true;
      reasons.push(`audio sample rate ${aSampleRate} -> 44100`);
    }
  }

  const expectedStreamCount = audio ? 2 : 1;
  const hasExtraStreams = safeStreams.length > expectedStreamCount;
  if (hasExtraStreams) {
    reasons.push(`strip extra streams (${safeStreams.length} -> ${expectedStreamCount})`);
  }
  if (!moovFirst) {
    reasons.push('move moov atom to front (+faststart)');
  }

  const needsRemux = !moovFirst || hasExtraStreams;
  const compatible = !needsVideoTranscode && !needsAudioTranscode && !needsRemux;

  return {
    compatible,
    skip: false,
    needsVideoTranscode,
    needsAudioTranscode,
    needsRemux,
    reasons
  };
}

export function buildWhatsAppCompatArgs(
  inputPath: string,
  outputPath: string,
  assessment: WhatsAppCompatAssessment
): string[] {
  const args = [
    '-y',
    '-v', 'error',
    '-i', inputPath,
    '-map', '0:v:0',
    '-map', '0:a:0?'
  ];

  if (assessment.needsVideoTranscode) {
    args.push(
      '-c:v', 'libx264',
      '-profile:v', 'main',
      '-level', '4.1',
      '-pix_fmt', 'yuv420p',
      '-preset', 'veryfast',
      '-crf', '21'
    );
  } else {
    args.push('-c:v', 'copy');
  }

  if (assessment.needsAudioTranscode) {
    args.push(
      '-c:a', 'aac',
      '-profile:a', 'aac_low',
      '-ar', '44100',
      '-ac', '2',
      '-b:a', '128k'
    );
  } else {
    args.push('-c:a', 'copy');
  }

  args.push('-movflags', '+faststart', '-f', 'mp4', outputPath);
  return args;
}

function probeStreams(ffprobePath: string, filePath: string): Promise<ProbeStream[]> {
  return new Promise((resolve, reject) => {
    execFile(
      ffprobePath,
      [
        '-v', 'error',
        '-show_entries', 'stream=index,codec_type,codec_name,codec_tag_string,profile,level,pix_fmt,sample_rate,channels',
        '-of', 'json',
        filePath
      ],
      { timeout: 15000 },
      (err, stdout) => {
        if (err) {
          reject(err);
          return;
        }
        try {
          const parsed = JSON.parse(stdout);
          resolve(Array.isArray(parsed?.streams) ? parsed.streams : []);
        } catch (parseErr) {
          reject(parseErr);
        }
      }
    );
  });
}

function replaceFileSafely(tempPath: string, targetPath: string): void {
  try {
    fs.renameSync(tempPath, targetPath);
  } catch {
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
    fs.renameSync(tempPath, targetPath);
  }
}

/**
 * Ensures an Instagram or Facebook MP4 download is WhatsApp-compatible (H.264 + AAC-LC + faststart).
 * Stream-copies whenever possible (no quality loss, ~1-3s for HE-AAC -> AAC-LC).
 * Writes atomically to a temp file and never destroys the original on failure.
 */
export async function ensureWhatsAppCompatibleMp4(
  filePath: string,
  options?: WhatsAppCompatOptions
): Promise<WhatsAppCompatResult> {
  if (!filePath || !fs.existsSync(filePath)) {
    return { changed: false, reasons: [], error: 'File not found' };
  }

  const ffprobePath = getBinaryPath('ffprobe');
  const ffmpegPath = getBinaryPath('ffmpeg');
  if (!fs.existsSync(ffprobePath) || !fs.existsSync(ffmpegPath)) {
    return { changed: false, reasons: [], error: 'ffmpeg/ffprobe binary unavailable' };
  }

  let streams: ProbeStream[];
  try {
    streams = await probeStreams(ffprobePath, filePath);
  } catch (err: any) {
    return { changed: false, reasons: [], error: err?.message || 'ffprobe failed' };
  }

  const moovFirst = hasMoovBeforeMdat(filePath);
  const assessment = assessWhatsAppMp4Compatibility(streams, moovFirst);
  if (assessment.skip || assessment.compatible) {
    return { changed: false, reasons: [] };
  }

  const parsed = path.parse(filePath);
  const tempPath = path.join(parsed.dir, `${parsed.name}.wa-compat-${Date.now()}.mp4`);
  const args = buildWhatsAppCompatArgs(filePath, tempPath, assessment);
  const timeoutMs = options?.timeoutMs ?? 180000;

  return new Promise((resolve) => {
    let stderrText = '';
    let settled = false;
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    const pid = child.pid;
    if (pid) options?.onSpawnPid?.(pid);

    const cleanupTemp = () => {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {}
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGKILL');
      } catch {}
      if (pid) options?.onExitPid?.(pid);
      cleanupTemp();
      resolve({ changed: false, reasons: assessment.reasons, error: 'FFmpeg compatibility timeout' });
    }, timeoutMs);

    child.stderr?.on('data', (chunk) => {
      if (stderrText.length < 4000) stderrText += chunk.toString('utf-8');
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (pid) options?.onExitPid?.(pid);
      cleanupTemp();
      resolve({ changed: false, reasons: assessment.reasons, error: err.message });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (pid) options?.onExitPid?.(pid);

      if (code === 0 && fs.existsSync(tempPath) && fs.statSync(tempPath).size > 0) {
        try {
          replaceFileSafely(tempPath, filePath);
          resolve({ changed: true, reasons: assessment.reasons });
        } catch (err: any) {
          cleanupTemp();
          resolve({ changed: false, reasons: assessment.reasons, error: err?.message || 'Replace failed' });
        }
      } else {
        cleanupTemp();
        resolve({
          changed: false,
          reasons: assessment.reasons,
          error: stderrText.trim() || `FFmpeg exited with code ${code}`
        });
      }
    });
  });
}
