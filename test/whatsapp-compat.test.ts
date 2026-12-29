import { describe, it, expect } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  assessWhatsAppMp4Compatibility,
  buildWhatsAppCompatArgs,
  hasMoovBeforeMdat,
  ensureWhatsAppCompatibleMp4
} from '../src/main/download/whatsappCompat';

function makeFakeMp4(boxes: Array<{ type: string; payloadSize: number }>): Buffer {
  const parts = boxes.map((b) => {
    const buf = Buffer.alloc(8 + b.payloadSize);
    buf.writeUInt32BE(8 + b.payloadSize, 0);
    buf.write(b.type, 4, 4, 'ascii');
    return buf;
  });
  return Buffer.concat(parts);
}

describe('WhatsApp MP4 compatibility assessment', () => {
  it('passes already-compatible H.264 + AAC-LC + faststart MP4 with zero changes', () => {
    const res = assessWhatsAppMp4Compatibility(
      [
        { codec_type: 'video', codec_name: 'h264', codec_tag_string: 'avc1', profile: 'High', level: 40, pix_fmt: 'yuv420p' },
        { codec_type: 'audio', codec_name: 'aac', profile: 'LC', sample_rate: '44100', channels: 2 }
      ],
      true
    );
    expect(res.compatible).toBe(true);
    expect(res.needsVideoTranscode).toBe(false);
    expect(res.needsAudioTranscode).toBe(false);
    expect(res.needsRemux).toBe(false);
  });

  it('flags HE-AAC audio (real Instagram Reel issue) while stream-copying H.264 video', () => {
    const res = assessWhatsAppMp4Compatibility(
      [
        { codec_type: 'video', codec_name: 'h264', codec_tag_string: 'avc1', profile: 'High', level: 31, pix_fmt: 'yuv420p' },
        { codec_type: 'audio', codec_name: 'aac', profile: 'HE-AAC', sample_rate: '44100', channels: 2 }
      ],
      true
    );
    expect(res.compatible).toBe(false);
    expect(res.needsVideoTranscode).toBe(false);
    expect(res.needsAudioTranscode).toBe(true);

    const args = buildWhatsAppCompatArgs('in.mp4', 'out.mp4', res);
    expect(args[args.indexOf('-c:v') + 1]).toBe('copy');
    expect(args[args.indexOf('-c:a') + 1]).toBe('aac');
    expect(args[args.indexOf('-profile:a') + 1]).toBe('aac_low');
    expect(args[args.indexOf('-movflags') + 1]).toBe('+faststart');
  });

  it('flags VP9/AV1 video and Opus audio for full H.264 + AAC-LC transcode', () => {
    const res = assessWhatsAppMp4Compatibility(
      [
        { codec_type: 'video', codec_name: 'vp9', pix_fmt: 'yuv420p' },
        { codec_type: 'audio', codec_name: 'opus', sample_rate: '48000', channels: 2 }
      ],
      true
    );
    expect(res.needsVideoTranscode).toBe(true);
    expect(res.needsAudioTranscode).toBe(true);

    const args = buildWhatsAppCompatArgs('in.mp4', 'out.mp4', res);
    expect(args[args.indexOf('-c:v') + 1]).toBe('libx264');
    expect(args[args.indexOf('-profile:v') + 1]).toBe('main');
    expect(args[args.indexOf('-pix_fmt') + 1]).toBe('yuv420p');
    expect(args[args.indexOf('-c:a') + 1]).toBe('aac');
    expect(args[args.indexOf('-profile:a') + 1]).toBe('aac_low');
  });

  it('flags 10-bit H.264 and extra streams properly', () => {
    const res = assessWhatsAppMp4Compatibility(
      [
        { codec_type: 'video', codec_name: 'h264', codec_tag_string: 'avc1', profile: 'High 10', level: 40, pix_fmt: 'yuv420p10le' },
        { codec_type: 'audio', codec_name: 'aac', profile: 'LC', sample_rate: '44100', channels: 2 },
        { codec_type: 'subtitle', codec_name: 'mov_text' }
      ],
      false
    );
    expect(res.needsVideoTranscode).toBe(true);
    expect(res.needsAudioTranscode).toBe(false);
    expect(res.needsRemux).toBe(true);
  });

  it('allows silent H.264 video with moov first', () => {
    const res = assessWhatsAppMp4Compatibility(
      [{ codec_type: 'video', codec_name: 'h264', codec_tag_string: 'avc1', profile: 'Main', level: 31, pix_fmt: 'yuv420p' }],
      true
    );
    expect(res.compatible).toBe(true);
  });

  it('detects moov atom order accurately', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'youcut-moov-'));
    try {
      const fastPath = path.join(tmpDir, 'fast.mp4');
      const slowPath = path.join(tmpDir, 'slow.mp4');
      fs.writeFileSync(fastPath, makeFakeMp4([{ type: 'ftyp', payloadSize: 24 }, { type: 'moov', payloadSize: 64 }, { type: 'mdat', payloadSize: 128 }]));
      fs.writeFileSync(slowPath, makeFakeMp4([{ type: 'ftyp', payloadSize: 24 }, { type: 'mdat', payloadSize: 128 }, { type: 'moov', payloadSize: 64 }]));
      expect(hasMoovBeforeMdat(fastPath)).toBe(true);
      expect(hasMoovBeforeMdat(slowPath)).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('normalizes a non-faststart non-H.264/Opus MP4 end-to-end with bundled ffmpeg', async () => {
    const ffmpeg = path.resolve(process.cwd(), 'resources', 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    const ffprobe = path.resolve(process.cwd(), 'resources', 'bin', process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
    if (!fs.existsSync(ffmpeg) || !fs.existsSync(ffprobe)) return;

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'youcut-wa-e2e-'));
    try {
      const samplePath = path.join(tmpDir, 'sample.mp4');
      // Generate a 1s synthetic MP4 with non-faststart layout and MP3 audio
      execFileSync(ffmpeg, [
        '-y', '-v', 'error',
        '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:d=1',
        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
        '-c:a', 'libmp3lame', '-ar', '44100',
        samplePath
      ]);

      const firstPass = await ensureWhatsAppCompatibleMp4(samplePath);
      expect(firstPass.changed).toBe(true);
      expect(firstPass.error).toBeUndefined();
      expect(hasMoovBeforeMdat(samplePath)).toBe(true);

      const probeJson = JSON.parse(
        execFileSync(ffprobe, [
          '-v', 'error',
          '-show_entries', 'stream=codec_type,codec_name,profile,pix_fmt,sample_rate,channels',
          '-of', 'json',
          samplePath
        ]).toString('utf-8')
      );
      const video = probeJson.streams.find((s: any) => s.codec_type === 'video');
      const audio = probeJson.streams.find((s: any) => s.codec_type === 'audio');
      expect(video.codec_name).toBe('h264');
      expect(video.pix_fmt).toBe('yuv420p');
      expect(audio.codec_name).toBe('aac');
      expect(audio.profile).toBe('LC');
      expect(audio.sample_rate).toBe('44100');
      expect(audio.channels).toBe(2);

      // Second pass must be a no-op (fast path)
      const secondPass = await ensureWhatsAppCompatibleMp4(samplePath);
      expect(secondPass.changed).toBe(false);
      expect(secondPass.error).toBeUndefined();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
