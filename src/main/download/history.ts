import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { getYouCutHome, getBinaryPath } from '../config/paths';
import { isLocalVideoFilePath } from '../../shared/thumbnail';

export interface HistoryRecord {
  id: string;
  title: string;
  url: string;
  platform: 'youtube' | 'instagram' | 'facebook';
  format: string;
  quality: string;
  durationFormatted: string;
  durationSeconds: number;
  filePath: string;
  fileSizeBytes: number;
  downloadedAt: number;
  isFullVideo: boolean;
  startSec?: number;
  endSec?: number;
  groupId?: string;
  groupTitle?: string;
  indexInGroup?: number;
  totalInGroup?: number;
  thumbnailUrl?: string;
  fileExists?: boolean;
}

class HistoryStore {
  private watchers = new Map<string, fs.FSWatcher>();
  private onChangeCallback: (() => void) | null = null;
  private debounceTimer: NodeJS.Timeout | null = null;
  private lastExistenceSig = '';
  private inflightThumbs = new Map<string, Promise<string | null>>();
  private activeThumbJobs = 0;
  private thumbWaiters: Array<() => void> = [];

  private getFilePath(): string {
    const home = getYouCutHome();
    return path.join(home, 'history.json');
  }

  private getThumbsDir(): string {
    return path.join(getYouCutHome(), 'thumbs');
  }

  private getThumbCachePath(id: string): string {
    const safeKey = crypto.createHash('sha1').update(String(id || 'unknown')).digest('hex').slice(0, 20);
    return path.join(this.getThumbsDir(), `${safeKey}.jpg`);
  }

  private removeThumbCache(id: string): void {
    try {
      const p = this.getThumbCachePath(id);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {}
  }

  private async runWithThumbSlot<T>(task: () => Promise<T>): Promise<T> {
    if (this.activeThumbJobs >= 2) {
      await new Promise<void>((resolve) => this.thumbWaiters.push(resolve));
    }
    this.activeThumbJobs++;
    try {
      return await task();
    } finally {
      this.activeThumbJobs--;
      const next = this.thumbWaiters.shift();
      if (next) next();
    }
  }

  private extractFrame(ffmpegPath: string, filePath: string, outPath: string, seekSec: string): Promise<boolean> {
    return new Promise((resolve) => {
      execFile(
        ffmpegPath,
        [
          '-y',
          '-v', 'error',
          '-ss', seekSec,
          '-i', filePath,
          '-frames:v', '1',
          '-vf', 'scale=320:-2',
          '-q:v', '6',
          outPath
        ],
        { timeout: 6000, windowsHide: true },
        (err) => {
          if (!err && fs.existsSync(outPath) && fs.statSync(outPath).size > 0) {
            resolve(true);
          } else {
            resolve(false);
          }
        }
      );
    });
  }

  public async getOrCreateVideoThumbnail(id: string, filePath: string): Promise<string | null> {
    if (!id || !filePath || !isLocalVideoFilePath(filePath) || !this.checkExists(filePath)) {
      return null;
    }

    const cachePath = this.getThumbCachePath(id);
    try {
      if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 0) {
        const buf = fs.readFileSync(cachePath);
        return `data:image/jpeg;base64,${buf.toString('base64')}`;
      }
    } catch {}

    const existing = this.inflightThumbs.get(id);
    if (existing) return existing;

    const job = this.runWithThumbSlot(async () => {
      try {
        const ffmpegPath = getBinaryPath('ffmpeg');
        if (!fs.existsSync(ffmpegPath)) return null;

        const thumbsDir = this.getThumbsDir();
        if (!fs.existsSync(thumbsDir)) {
          fs.mkdirSync(thumbsDir, { recursive: true });
        }

        let ok = await this.extractFrame(ffmpegPath, filePath, cachePath, '0.5');
        if (!ok) {
          ok = await this.extractFrame(ffmpegPath, filePath, cachePath, '0');
        }
        if (!ok || !fs.existsSync(cachePath)) {
          try { if (fs.existsSync(cachePath)) fs.unlinkSync(cachePath); } catch {}
          return null;
        }
        const buf = fs.readFileSync(cachePath);
        return `data:image/jpeg;base64,${buf.toString('base64')}`;
      } catch {
        return null;
      } finally {
        this.inflightThumbs.delete(id);
      }
    });

    this.inflightThumbs.set(id, job);
    return job;
  }

  private stripComputed(record: HistoryRecord): HistoryRecord {
    const { fileExists: _ignored, ...rest } = record;
    return rest;
  }

  private checkExists(filePath?: string): boolean {
    if (!filePath || typeof filePath !== 'string') return false;
    try {
      return fs.existsSync(filePath);
    } catch {
      return false;
    }
  }

  private buildExistenceSig(records: HistoryRecord[]): string {
    return records.map((r) => `${r.id}:${r.fileExists ? 1 : 0}`).join('|');
  }

  public getAll(): HistoryRecord[] {
    try {
      const p = this.getFilePath();
      if (!fs.existsSync(p)) return [];
      const data = fs.readFileSync(p, 'utf-8');
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.warn('[HistoryStore] Failed to read history:', e);
      return [];
    }
  }

  public getAllWithExistence(): HistoryRecord[] {
    const records = this.getAll().map((r) => ({
      ...r,
      fileExists: this.checkExists(r.filePath)
    }));
    this.lastExistenceSig = this.buildExistenceSig(records);
    this.syncWatchers(records);
    return records;
  }

  public startWatching(onChange: () => void): void {
    this.onChangeCallback = onChange;
    const records = this.getAllWithExistence();
    this.lastExistenceSig = this.buildExistenceSig(records);
    this.syncWatchers(records);
  }

  public stopWatching(): void {
    this.onChangeCallback = null;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close();
      } catch {}
    }
    this.watchers.clear();
  }

  private syncWatchers(records?: HistoryRecord[]): void {
    if (!this.onChangeCallback) return;
    const list = records || this.getAll();
    const desiredDirs = new Set<string>();
    for (const r of list) {
      if (!r.filePath || typeof r.filePath !== 'string') continue;
      const dir = path.dirname(r.filePath);
      if (dir && fs.existsSync(dir)) {
        desiredDirs.add(dir);
      }
    }

    // Close watchers for directories no longer referenced or removed
    for (const [dir, watcher] of this.watchers.entries()) {
      if (!desiredDirs.has(dir)) {
        try {
          watcher.close();
        } catch {}
        this.watchers.delete(dir);
      }
    }

    // Open watchers for any new existing directories
    for (const dir of desiredDirs) {
      if (this.watchers.has(dir)) continue;
      try {
        const watcher = fs.watch(dir, { persistent: false }, () => {
          this.scheduleExistenceCheck();
        });
        watcher.on('error', () => {
          try {
            watcher.close();
          } catch {}
          this.watchers.delete(dir);
          this.scheduleExistenceCheck();
        });
        this.watchers.set(dir, watcher);
      } catch (e) {
        console.warn(`[HistoryStore] Could not watch directory "${dir}":`, e);
      }
    }
  }

  private scheduleExistenceCheck(): void {
    if (!this.onChangeCallback) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.checkForExistenceChanges();
    }, 250);
  }

  public checkForExistenceChanges(): boolean {
    const records = this.getAll().map((r) => ({
      ...r,
      fileExists: this.checkExists(r.filePath)
    }));
    const nextSig = this.buildExistenceSig(records);
    const changed = nextSig !== this.lastExistenceSig;
    this.lastExistenceSig = nextSig;
    this.syncWatchers(records);
    if (changed && this.onChangeCallback) {
      this.onChangeCallback();
    }
    return changed;
  }

  public removeMissing(): number {
    try {
      const list = this.getAll();
      const kept: HistoryRecord[] = [];
      for (const item of list) {
        if (this.checkExists(item.filePath)) kept.push(item);
        else this.removeThumbCache(item.id);
      }
      const removedCount = list.length - kept.length;
      if (removedCount > 0) {
        fs.writeFileSync(
          this.getFilePath(),
          JSON.stringify(kept.map((r) => this.stripComputed(r)), null, 2),
          'utf-8'
        );
        const withExists = kept.map((r) => ({ ...r, fileExists: true }));
        this.lastExistenceSig = this.buildExistenceSig(withExists);
        this.syncWatchers(withExists);
      }
      return removedCount;
    } catch (e) {
      console.error('[HistoryStore] Failed to remove missing history items:', e);
      return 0;
    }
  }

  public findDuplicate(url: string, format: string, isFullVideo: boolean, startSec?: number, endSec?: number): HistoryRecord | undefined {
    const records = this.getAll();
    const cleanUrl = (url || '').trim();
    const cleanFmt = (format || '').toLowerCase();
    return records.find((r) => {
      if (r.url !== cleanUrl) return false;
      if (r.format.toLowerCase() !== cleanFmt) return false;
      if (isFullVideo) return r.isFullVideo;
      if (r.isFullVideo) return false;
      const s1 = Math.round(startSec || 0);
      const e1 = Math.round(endSec || 0);
      const s2 = Math.round(r.startSec || 0);
      const e2 = Math.round(r.endSec || 0);
      return Math.abs(s1 - s2) <= 1 && Math.abs(e1 - e2) <= 1;
    });
  }

  public add(record: HistoryRecord): void {
    try {
      const list = this.getAll();
      // Prepend so newest is first (never persist computed fileExists)
      list.unshift(this.stripComputed(record));
      // Keep up to 500 history items
      const trimmed = list.slice(0, 500);
      fs.writeFileSync(this.getFilePath(), JSON.stringify(trimmed, null, 2), 'utf-8');
      this.syncWatchers(trimmed);
    } catch (e) {
      console.error('[HistoryStore] Failed to add history record:', e);
    }
  }

  public clear(): void {
    try {
      fs.writeFileSync(this.getFilePath(), '[]', 'utf-8');
      const thumbsDir = this.getThumbsDir();
      if (fs.existsSync(thumbsDir)) {
        fs.rmSync(thumbsDir, { recursive: true, force: true });
      }
      this.lastExistenceSig = '';
      this.syncWatchers([]);
    } catch (e) {
      console.error('[HistoryStore] Failed to clear history:', e);
    }
  }

  public remove(id: string): void {
    try {
      const list = this.getAll().filter((item) => item.id !== id);
      fs.writeFileSync(this.getFilePath(), JSON.stringify(list, null, 2), 'utf-8');
      this.removeThumbCache(id);
      this.syncWatchers(list);
    } catch (e) {
      console.error('[HistoryStore] Failed to remove history item:', e);
    }
  }
}

export const historyStore = new HistoryStore();
