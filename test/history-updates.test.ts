import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { historyStore } from '../src/main/download/history';
import { updatesManager } from '../src/main/config/updates';
import {
  extractYouTubeVideoId,
  getHistoryThumbnailUrl,
  isLocalVideoFilePath
} from '../src/shared/thumbnail';
import {
  parseBinaryVersion,
  compareBinaryVersions,
  shouldReplaceUserBinary
} from '../src/main/config/paths';

describe('History Store Playlist & Shorts Grouping', () => {
  it('records and returns playlist group metadata in HistoryStore', () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'youcut-history-test-'));
    process.env.YOUCUT_HOME = tmpHome;

    historyStore.add({
      id: 'item-1',
      title: 'Short 1 - मुख में ब्रह्मांड',
      url: 'https://youtube.com/shorts/1',
      platform: 'youtube',
      format: 'MP4',
      quality: 'Best available',
      durationFormatted: '0m 45s',
      durationSeconds: 45,
      filePath: path.join(tmpHome, 'Short 1.mp4'),
      fileSizeBytes: 59700000,
      downloadedAt: Date.now(),
      isFullVideo: true,
      groupId: 'group-archive-shorts',
      groupTitle: 'Archive Shorts',
      indexInGroup: 0,
      totalInGroup: 6
    });

    historyStore.add({
      id: 'item-2',
      title: 'Short 2 - कमाओ, आत्मनिर्भर बनो',
      url: 'https://youtube.com/shorts/2',
      platform: 'youtube',
      format: 'MP4',
      quality: 'Best available',
      durationFormatted: '0m 52s',
      durationSeconds: 52,
      filePath: path.join(tmpHome, 'Short 2.mp4'),
      fileSizeBytes: 47800000,
      downloadedAt: Date.now(),
      isFullVideo: true,
      groupId: 'group-archive-shorts',
      groupTitle: 'Archive Shorts',
      indexInGroup: 1,
      totalInGroup: 6
    });

    const records = historyStore.getAll();
    expect(records.length).toBeGreaterThanOrEqual(2);
    const short1 = records.find((r) => r.id === 'item-1');
    const short2 = records.find((r) => r.id === 'item-2');

    expect(short1).toBeDefined();
    expect(short1?.groupTitle).toBe('Archive Shorts');
    expect(short1?.groupId).toBe('group-archive-shorts');
    expect(short1?.indexInGroup).toBe(0);

    expect(short2).toBeDefined();
    expect(short2?.groupTitle).toBe('Archive Shorts');
    expect(short2?.groupId).toBe('group-archive-shorts');
    expect(short2?.indexInGroup).toBe(1);

    fs.rmSync(tmpHome, { recursive: true, force: true });
    delete process.env.YOUCUT_HOME;
  });

  it('computes fileExists live, detects disk deletion/restoration in real time, and removes missing records', () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'youcut-history-missing-'));
    process.env.YOUCUT_HOME = tmpHome;
    try {
      const existingFile = path.join(tmpHome, 'kept.mp4');
      const deletedFile = path.join(tmpHome, 'gone.mp4');
      fs.writeFileSync(existingFile, 'video-a');
      fs.writeFileSync(deletedFile, 'video-b');

      historyStore.add({
        id: 'keep-1',
        title: 'Kept Video',
        url: 'https://example.com/1',
        platform: 'youtube',
        format: 'MP4',
        quality: '1080p',
        durationFormatted: '0m 10s',
        durationSeconds: 10,
        filePath: existingFile,
        fileSizeBytes: 7,
        downloadedAt: Date.now(),
        isFullVideo: true
      });
      historyStore.add({
        id: 'gone-1',
        title: 'Deleted Video',
        url: 'https://example.com/2',
        platform: 'instagram',
        format: 'MP4',
        quality: '720p',
        durationFormatted: '0m 15s',
        durationSeconds: 15,
        filePath: deletedFile,
        fileSizeBytes: 7,
        downloadedAt: Date.now(),
        isFullVideo: true
      });

      const before = historyStore.getAllWithExistence();
      expect(before.find((r) => r.id === 'keep-1')?.fileExists).toBe(true);
      expect(before.find((r) => r.id === 'gone-1')?.fileExists).toBe(true);
      expect(historyStore.checkForExistenceChanges()).toBe(false);

      // Simulate deleting file from disk
      fs.unlinkSync(deletedFile);
      expect(historyStore.checkForExistenceChanges()).toBe(true);
      const afterDelete = historyStore.getAllWithExistence();
      expect(afterDelete.find((r) => r.id === 'gone-1')?.fileExists).toBe(false);

      // Ensure fileExists is NOT persisted to history.json
      const rawJson = JSON.parse(fs.readFileSync(path.join(tmpHome, 'history.json'), 'utf-8'));
      expect('fileExists' in rawJson[0]).toBe(false);

      // Remove missing records cleanly
      expect(historyStore.removeMissing()).toBe(1);
      const afterClean = historyStore.getAllWithExistence();
      expect(afterClean.length).toBe(1);
      expect(afterClean[0].id).toBe('keep-1');
    } finally {
      historyStore.stopWatching();
      fs.rmSync(tmpHome, { recursive: true, force: true });
      delete process.env.YOUCUT_HOME;
    }
  });

  it('resolves History thumbnail URLs and extracts cached local video frames via ffmpeg', async () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/_nj-LnZqY-0')).toBe('_nj-LnZqY-0');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/AbCdEfGh123')).toBe('AbCdEfGh123');
    expect(extractYouTubeVideoId('https://www.instagram.com/reel/XYZ123/')).toBeNull();

    expect(
      getHistoryThumbnailUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube')
    ).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg');
    expect(
      getHistoryThumbnailUrl('https://www.instagram.com/reel/XYZ/', 'instagram', 'https://cdn.example/thumb.jpg')
    ).toBe('https://cdn.example/thumb.jpg');
    expect(getHistoryThumbnailUrl('https://www.facebook.com/watch/?v=123', 'facebook')).toBeNull();
    expect(isLocalVideoFilePath('C:\\Videos\\clip.mp4')).toBe(true);
    expect(isLocalVideoFilePath('C:\\Audio\\song.mp3')).toBe(false);

    const ffmpeg = path.resolve(process.cwd(), 'resources', 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    if (!fs.existsSync(ffmpeg)) return;

    const { execFileSync } = await import('child_process');
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'youcut-hist-thumb-'));
    process.env.YOUCUT_HOME = tmpHome;
    try {
      const videoPath = path.join(tmpHome, 'sample.mp4');
      execFileSync(ffmpeg, [
        '-y', '-v', 'error',
        '-f', 'lavfi', '-i', 'color=c=red:s=320x180:d=1',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
        videoPath
      ]);
      const dataUrl = await historyStore.getOrCreateVideoThumbnail('vid-1', videoPath);
      expect(dataUrl).toMatch(/^data:image\/jpeg;base64,/);

      // Second call hits cache even cleanly
      const cached = await historyStore.getOrCreateVideoThumbnail('vid-1', videoPath);
      expect(cached).toBe(dataUrl);
    } finally {
      historyStore.stopWatching();
      fs.rmSync(tmpHome, { recursive: true, force: true });
      delete process.env.YOUCUT_HOME;
    }
  });
});

describe('Updates Manager Real State Inspection', () => {
  it('provides state for all tools with valid initial configuration', () => {
    const state = updatesManager.getState();
    expect(state).toBeDefined();
    expect(state.tools).toBeDefined();
    expect(state.tools.youcut).toBeDefined();
    expect(state.tools.ytdlp).toBeDefined();
    expect(state.tools.ffmpeg).toBeDefined();

    expect(state.tools.youcut.name).toBe('YouCut');
    expect(state.tools.ytdlp.name).toBe('yt-dlp');
    expect(state.tools.ffmpeg.name).toBe('FFmpeg');
  });

  it('never flags fake FFmpeg updates when release version matches or is <14d newer', () => {
    expect(
      updatesManager.shouldFlagFfmpegUpdate(
        '9.1-essentials_build-www.gyan.dev',
        '9.1',
        '2026-11-20',
        Date.parse('2026-11-20T05:00:00Z'),
        '',
        0,
        Date.parse('2026-12-29T00:00:00Z')
      )
    ).toBe(false);

    expect(
      updatesManager.shouldFlagFfmpegUpdate(
        '9.1-essentials_build-www.gyan.dev',
        '9.2',
        '2027-01-10',
        Date.parse('2026-11-20T05:00:00Z'),
        '',
        0,
        Date.parse('2027-01-12T00:00:00Z')
      )
    ).toBe(true);

    expect(
      updatesManager.shouldFlagFfmpegUpdate(
        'N-127579-g5cb9fcd211-20261016',
        '2026-11-20-git',
        '2026-11-20',
        Date.parse('2026-10-16T00:00:00Z'),
        '2026-11-20',
        0,
        Date.parse('2026-12-29T00:00:00Z')
      )
    ).toBe(false);

    expect(
      updatesManager.shouldFlagFfmpegUpdate(
        'N-127579-g5cb9fcd211-20261016',
        'nightly',
        '2026-12-20',
        Date.parse('2026-10-16T00:00:00Z'),
        '2026-10-16',
        Date.parse('2026-10-16T00:00:00Z'),
        Date.parse('2026-12-29T00:00:00Z')
      )
    ).toBe(true);
  });

  it('compares YouCut semver tags and evaluates GitHub release payloads accurately', () => {
    expect(updatesManager.isNewerSemver('v2.0.1', '2.0.0')).toBe(true);
    expect(updatesManager.isNewerSemver('2.1.0', '2.0.9')).toBe(true);
    expect(updatesManager.isNewerSemver('v2.0.0', '2.0.0')).toBe(false);
    expect(updatesManager.isNewerSemver('v1.9.9', '2.0.0')).toBe(false);

    const newer = updatesManager.evaluateYouCutRelease(
      {
        tag_name: 'v2.0.1',
        html_url: 'https://github.com/Ady1107/YouCut-2.0/releases/tag/v2.0.1',
        published_at: '2026-12-29T15:00:00Z',
        body: 'Test release notes',
        assets: []
      },
      '2.0.0'
    );
    expect(newer.status).toBe('available');
    expect(newer.targetVersion).toBe('v2.0.1');
    expect(newer.releaseNotes).toBe('Test release notes');
    expect(newer.newBuildDate).toBe('2026-12-29');
    expect(newer.downloadUrl).toBe('https://github.com/Ady1107/YouCut-2.0/releases/tag/v2.0.1');

    const same = updatesManager.evaluateYouCutRelease(
      { tag_name: 'v2.0.1', html_url: 'https://example.com', body: 'old' },
      '2.0.1'
    );
    expect(same.status).toBe('upToDate');
    expect(same.targetVersion).toBe('');
    expect(same.downloadUrl).toBe('');
  });

  it('compares bundled vs user binary versions accurately for upgrades', () => {
    expect(parseBinaryVersion('2026.12.12', 'yt-dlp.exe')).toBe('2026.12.12');
    expect(parseBinaryVersion('deno 2.9.8 (release, x86_64-pc-windows-msvc)', 'deno.exe')).toBe('2.9.8');
    expect(parseBinaryVersion('ffmpeg version 7.1-essentials_build-www.gyan.dev Copyright', 'ffmpeg.exe')).toBe(
      '7.1-essentials_build-www.gyan.dev'
    );

    // Bundled newer -> replace
    expect(shouldReplaceUserBinary('2026.12.12', '2026.10.26', 'yt-dlp.exe')).toBe(true);
    expect(shouldReplaceUserBinary('9.1-essentials_build-www.gyan.dev', '7.1-essentials_build-www.gyan.dev', 'ffmpeg.exe')).toBe(true);
    expect(shouldReplaceUserBinary('2.10.0', '2.9.8', 'deno.exe')).toBe(true);

    // User newer -> NEVER overwrite
    expect(shouldReplaceUserBinary('2026.10.26', '2026.12.12', 'yt-dlp.exe')).toBe(false);
    expect(shouldReplaceUserBinary('7.1-essentials_build-www.gyan.dev', '9.1-essentials_build-www.gyan.dev', 'ffmpeg.exe')).toBe(false);

    // Equal -> keep
    expect(shouldReplaceUserBinary('2026.10.26', '2026.10.26', 'yt-dlp.exe')).toBe(false);
    expect(shouldReplaceUserBinary('2.9.8', '2.9.8', 'deno.exe')).toBe(false);

    // Missing or unreadable user copy -> replace
    expect(shouldReplaceUserBinary('2026.10.26', null, 'yt-dlp.exe')).toBe(true);
    // Unreadable bundled copy -> never overwrite
    expect(shouldReplaceUserBinary(null, '2026.10.26', 'yt-dlp.exe')).toBe(false);

    // Nightly date comparison
    expect(compareBinaryVersions('N-128000-gabc-20261220', 'N-127579-gdef-20261016', 'ffmpeg.exe')).toBe(1);
    expect(compareBinaryVersions('N-127579-gdef-20261016', 'N-128000-gabc-20261220', 'ffmpeg.exe')).toBe(-1);
  });

  it('rolls back to previous binary if updated binary is blocked (Smart App Control)', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'youcut-swap-test-'));
    const finalPath = path.join(tmpDir, 'yt-dlp.exe');
    const tmpPath = path.join(tmpDir, 'yt-dlp.exe.download');
    try {
      fs.writeFileSync(finalPath, 'OLD_GOOD_BINARY', 'utf-8');
      fs.writeFileSync(tmpPath, 'NEW_BLOCKED_BINARY', 'utf-8');

      let calls = 0;
      const res = updatesManager.swapBinarySafely(tmpPath, finalPath, ['--version'], (p) => {
        calls++;
        // Pre-swap temp check passes, post-swap finalPath check simulates OS policy block (4551)
        if (p === finalPath) {
          const err: any = new Error('An Application Control policy has blocked this file (4551)');
          err.code = 'EACCES';
          throw err;
        }
        return '2026.12.12';
      });

      expect(calls).toBe(2);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain('Smart App Control');
        expect(res.error).toContain('Kept your previous working version');
      }
      expect(fs.readFileSync(finalPath, 'utf-8')).toBe('OLD_GOOD_BINARY');
      expect(fs.existsSync(tmpPath)).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('extracts direct .exe URL, SHA-256 digest, and size from GitHub releases', () => {
    const evaluated = updatesManager.evaluateYouCutRelease(
      {
        tag_name: 'v2.2.0',
        html_url: 'https://github.com/Ady1107/YouCut-2.0/releases/tag/v2.2.0',
        published_at: '2026-12-30T02:00:00Z',
        body: 'In-app updater',
        assets: [
          {
            name: 'YouCut-Setup-2.2.0.exe',
            size: 198_370_148,
            digest: 'sha256:ABCDEF1234567890',
            browser_download_url: 'https://github.com/Ady1107/YouCut-2.0/releases/download/v2.2.0/YouCut-Setup-2.2.0.exe'
          }
        ]
      },
      '2.1.0'
    );
    expect(evaluated.status).toBe('available');
    expect(evaluated.downloadUrl).toBe(
      'https://github.com/Ady1107/YouCut-2.0/releases/download/v2.2.0/YouCut-Setup-2.2.0.exe'
    );
    expect(evaluated.releaseUrl).toBe('https://github.com/Ady1107/YouCut-2.0/releases/tag/v2.2.0');
    expect(evaluated.expectedSha256).toBe('abcdef1234567890');
    expect(evaluated.expectedSizeBytes).toBe(198_370_148);
  });

  it('verifies downloaded installer PE header, byte size, and SHA-256 digest', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'youcut-inst-verify-'));
    try {
      const goodFile = path.join(tmpDir, 'good.exe');
      const payload = Buffer.from('MZ_FAKE_WINDOWS_INSTALLER_PAYLOAD_12345');
      fs.writeFileSync(goodFile, payload);
      const hash = crypto.createHash('sha256').update(payload).digest('hex');

      const ok = await updatesManager.verifyDownloadedInstaller(goodFile, payload.length, hash);
      expect(ok.ok).toBe(true);

      const badHash = await updatesManager.verifyDownloadedInstaller(goodFile, payload.length, '0'.repeat(64));
      expect(badHash.ok).toBe(false);
      if (!badHash.ok) expect(badHash.error).toContain('SHA-256');

      const badSize = await updatesManager.verifyDownloadedInstaller(goodFile, payload.length + 10, hash);
      expect(badSize.ok).toBe(false);
      if (!badSize.ok) expect(badSize.error).toContain('Incomplete');

      const badHeader = path.join(tmpDir, 'html.exe');
      fs.writeFileSync(badHeader, '<html>error</html>');
      const badMz = await updatesManager.verifyDownloadedInstaller(badHeader);
      expect(badMz.ok).toBe(false);
      if (!badMz.ok) expect(badMz.error).toContain('valid Windows installer');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('generates safe PowerShell self-update launcher escaping quotes and spaces', () => {
    const script = updatesManager.buildSelfUpdateScript(
      4321,
      "C:\\Temp\\User's Dir\\YouCut-Setup-2.2.0.exe",
      "C:\\Users\\Demo User\\AppData\\Local\\Programs\\YouCut\\YouCut.exe",
      "C:\\Users\\Demo User\\AppData\\Roaming\\YouCut2\\update.log"
    );
    expect(script).toContain('$parentPid = 4321');
    expect(script).toContain("User''s Dir");
    expect(script).toContain("ArgumentList '/S' -Wait -PassThru");
    expect(script).toContain('Start-Process -FilePath $appExe');
    expect(script).toContain('exit $exitCode');

    const devScript = updatesManager.buildSelfUpdateScript(
      0,
      'C:\\Temp\\YouCut-Setup-2.3.0.exe',
      'C:\\Users\\Demo\\AppData\\Local\\Programs\\YouCut\\YouCut.exe',
      'C:\\Users\\Demo\\AppData\\Roaming\\YouCut2\\update.log'
    );
    expect(devScript).toContain('$parentPid = 0');
    expect(devScript).not.toContain('Waiting for PID');
    expect(devScript).toContain('no parent wait');
    expect(devScript).toContain('exit $exitCode');

    expect(script).toContain('Where-Object { $_.Path -eq $appExe }');
    const launchCmd = updatesManager.buildDetachedPsLaunchCommand(
      "C:\\Users\\User's Dir\\Temp\\apply-update.ps1"
    );
    expect(launchCmd).toContain('Start-Process -FilePath');
    expect(launchCmd).toContain("User''s Dir");
    expect(launchCmd).toContain('-WindowStyle Hidden');
  });
});
