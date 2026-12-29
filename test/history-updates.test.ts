import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { historyStore } from '../src/main/download/history';
import { updatesManager } from '../src/main/config/updates';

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
});
