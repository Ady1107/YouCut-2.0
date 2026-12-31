import { spawn, ChildProcess } from 'child_process';
import path from 'path';
import fs from 'fs';
import { BrowserWindow, Notification } from 'electron';
import { getBinaryPath, getYouCutHome, getAppIconPath } from '../config/paths';
import { settingsManager } from '../config/settings';
import { validateOutputWithFFprobe } from './validator';
import { historyStore } from './history';
import { killProcessTree, registerChildPid, unregisterChildPid } from '../index';
import {
  QueueItem,
  QueueGroup,
  QueueItemStatus,
  QueueStatePayload,
  QueueProgress
} from '../../shared/types';
import { queuePersistence } from './persist';
import { classifyErrorFromStderr } from './errors';
import { detectPlaylistUrl, getPlaylistArchiveFilePath } from './playlist';
import { resolveUniqueOutputPath } from './filename';
import { buildFormatArgs } from './formatSelector';
import { parseFfmpegStatsLine } from './progressParser';
import { ensureWhatsAppCompatibleMp4 } from './whatsappCompat';
import { checkDiskSpaceForTarget } from './diskSpace';
import { formatSpeed, formatEta } from '../../shared/format';

interface ItemSpeedState {
  lastBytes: number;
  lastTimeMs: number;
  emaBps: number;
  startedAtMs: number;
}

class QueueManager {
  private items: QueueItem[] = [];
  private groups: QueueGroup[] = [];
  private order: string[] = []; // IDs of groups and standalone items in display order

  private activeProcesses = new Map<string, { process: ChildProcess; watchdog: NodeJS.Timeout | null }>();
  private maxConcurrency = 1;
  private concurrentFragments = 8;
  private notificationsEnabled = true;

  // Per-item smoothed speed tracker (single source of truth for card & overview strip)
  private itemSpeedTrackers = new Map<string, ItemSpeedState>();
  private speedHistory: number[] = new Array(21).fill(0); // 21 samples, every 500ms
  private sparklineInterval: NodeJS.Timeout | null = null;
  private wasActiveLastTick = false;

  // Throttled progress broadcasts (max 5 per second per item)
  private lastProgressEmit = new Map<string, number>();

  // D2: Rate limiting cooldown state
  private cooldownUntil: number | null = null;
  private cooldownReason: string | null = null;
  private cooldownTimer: NodeJS.Timeout | null = null;
  private cooldownAttempt = 0;

  // Retry backoff & fallback state (prevents immediate retry hammering & handles IPv6/403 fallbacks)
  private retryNotBefore = new Map<string, number>();
  private itemDisableIpv4Fallback = new Set<string>();
  private itemClientFallback = new Set<string>();
  private lastPlaylistFinishAtMs = 0;
  private playlistDelayTimer: NodeJS.Timeout | null = null;

  constructor() {
    if (!process.env.VITEST) {
      const settings = settingsManager.getSettings();
      this.concurrentFragments = Math.max(1, Math.min(32, settings.downloads?.concurrentFragments || 8));
      this.initFromStorage();
      this.startSparklineSampler();
      this.triggerNext();
    }
  }

  private initFromStorage() {
    const loaded = queuePersistence.load();
    this.groups = loaded.groups || [];
    const validGroupIds = new Set(this.groups.map((g) => g.id));

    // Prune orphaned child items whose parent group no longer exists
    const rawItems = loaded.items || [];
    const prunedCount = rawItems.filter((i) => i.groupId && !validGroupIds.has(i.groupId)).length;
    this.items = rawItems.filter((i) => !i.groupId || validGroupIds.has(i.groupId));
    if (prunedCount > 0) {
      console.log(`[Queue] Pruned ${prunedCount} orphaned child item(s) whose group was deleted.`);
    }

    // Keep each group's childIds in sync with existing items
    const existingItemIds = new Set(this.items.map((i) => i.id));
    for (const group of this.groups) {
      group.childIds = (group.childIds || []).filter((cid) => existingItemIds.has(cid));
    }

    // Interrupted 'downloading' items return as 'paused' on startup so user can resume cleanly
    for (const item of this.items) {
      if (item.status === 'downloading') {
        item.status = 'paused';
        item.phase = 'Paused';
        item.progress.speedBps = 0;
        item.progress.speed = '—';
        item.progress.etaSec = 0;
        item.progress.eta = '—';
      }
    }

    // Rebuild clean order array containing only valid group IDs and standalone item IDs
    const validTopLevelIds = new Set([
      ...this.groups.map((g) => g.id),
      ...this.items.filter((i) => !i.groupId).map((i) => i.id)
    ]);
    this.order = (loaded.order || []).filter((id) => validTopLevelIds.has(id));

    // Ensure all groups and standalone items are in order array
    for (const group of this.groups) {
      if (!this.order.includes(group.id)) {
        this.order.unshift(group.id);
      }
    }
    for (const item of this.items) {
      if (!item.groupId && !this.order.includes(item.id)) {
        this.order.unshift(item.id);
      }
    }

    if (prunedCount > 0) {
      this.persistQueue();
    }
  }

  private startSparklineSampler() {
    this.sparklineInterval = setInterval(() => {
      const currentSpeed = this.calculateOverallSpeedBps();
      this.speedHistory.shift();
      this.speedHistory.push(currentSpeed);
      const isActive = this.activeProcesses.size > 0;
      if (isActive || this.wasActiveLastTick || this.cooldownUntil) {
        this.broadcastState();
      }
      this.wasActiveLastTick = isActive;
    }, 500);
  }

  public setMaxConcurrency(n: number) {
    this.maxConcurrency = Math.max(1, Math.min(3, n));
    this.triggerNext();
  }

  public setConcurrentFragments(n: number) {
    this.concurrentFragments = Math.max(1, Math.min(32, n));
  }

  public setNotificationsEnabled(enabled: boolean) {
    this.notificationsEnabled = enabled;
  }

  public getItems(): QueueItem[] {
    return this.items;
  }

  public getGroups(): QueueGroup[] {
    return this.groups;
  }

  public getOrder(): string[] {
    return this.order;
  }

  public addItem(rawItem: Partial<QueueItem> & { url: string; title: string; outputDir: string }): QueueItem {
    const isFull = Boolean((rawItem as any).isFullVideo || rawItem.clip === null);
    let clip = rawItem.clip !== undefined
      ? rawItem.clip
      : isFull
        ? null
        : { startSec: (rawItem as any).startSec || 0, endSec: (rawItem as any).endSec || 0 };

    // Range validation (A3 & Correction 3): out - in >= 1s, in >= 0, out <= duration
    const durationSec = Number(rawItem.durationSec || (rawItem as any).duration || 0);
    if (!isFull && clip) {
      if (
        !isFinite(clip.startSec) ||
        !isFinite(clip.endSec) ||
        clip.startSec < 0 ||
        clip.endSec - clip.startSec < 1
      ) {
        throw new Error(
          `Clip range invalid: duration must be at least 1 second (start: ${clip.startSec}s, end: ${clip.endSec}s)`
        );
      }
      if (durationSec > 0 && clip.endSec > durationSec) {
        throw new Error(
          `Clip range invalid: end (${clip.endSec}s) exceeds video duration (${durationSec}s)`
        );
      }
    }

    const fullItem: QueueItem = {
      id: rawItem.id || Math.random().toString(36).substring(2, 9),
      platform: rawItem.platform || 'youtube',
      url: rawItem.url,
      title: rawItem.title,
      thumbnailUrl: rawItem.thumbnailUrl || (rawItem as any).thumbnail || '',
      durationSec: rawItem.durationSec || (rawItem as any).duration || 0,
      format: (rawItem.format || 'mp4').toLowerCase() as any,
      quality: rawItem.quality || '1080p',
      mode: rawItem.mode || (['mp3', 'm4a', 'wav'].includes((rawItem.format || '').toLowerCase()) ? 'audio' : 'video'),
      clip: isFull ? null : clip,
      outputDir: rawItem.outputDir || (rawItem as any).saveFolder || getYouCutHome(),
      filePath: rawItem.filePath || (rawItem as any).finalPath,
      fileName: rawItem.fileName,
      status: (rawItem.status as any) === 'queued' ? 'waiting' : (rawItem.status || 'waiting'),
      phase: 'Waiting',
      progress: {
        percent: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        speedBps: 0,
        speed: '—',
        etaSec: 0,
        eta: '—'
      },
      error: rawItem.error,
      attempts: 0,
      addedAt: rawItem.addedAt || Date.now(),
      frameAccurate: rawItem.frameAccurate
    };

    this.items.push(fullItem);
    if (!this.order.includes(fullItem.id)) {
      this.order.unshift(fullItem.id);
    }

    this.persistQueue();
    this.broadcastState();
    this.triggerNext();
    return fullItem;
  }

  public addGroup(group: QueueGroup, children: QueueItem[]): void {
    this.groups.push(group);
    for (const child of children) {
      child.groupId = group.id;
      child.status = child.status || 'waiting';
      child.phase = 'Waiting';
      this.items.push(child);
    }
    if (!this.order.includes(group.id)) {
      this.order.unshift(group.id);
    }

    this.persistQueue();
    this.broadcastState();
    this.triggerNext();
  }

  public reorder(newOrder: string[]): void {
    this.order = newOrder;
    this.persistQueue();
    this.broadcastState();
  }

  public startNow(targetId: string): void {
    const item = this.items.find((i) => i.id === targetId);
    if (item && (item.status === 'paused' || item.status === 'failed')) {
      item.status = 'waiting';
      item.phase = 'Waiting';
      item.attempts = 0;
      item.error = undefined;
    }

    const idx = this.order.indexOf(targetId);
    if (idx > -1) {
      this.order.splice(idx, 1);
      this.order.unshift(targetId);
    }

    // If target is child of a group, promote it
    if (item && item.groupId) {
      const group = this.groups.find((g) => g.id === item.groupId);
      if (group) {
        const cIdx = group.childIds.indexOf(targetId);
        if (cIdx > -1) {
          group.childIds.splice(cIdx, 1);
          group.childIds.unshift(targetId);
        }
      }
    }

    this.persistQueue();
    this.broadcastState();
    this.triggerNext();
  }

  public pauseItem(id: string): void {
    const group = this.groups.find((g) => g.id === id);
    if (group) {
      for (const cid of group.childIds) {
        this.pauseSingleItem(cid);
      }
    } else {
      this.pauseSingleItem(id);
    }

    this.persistQueue();
    this.broadcastState();
    this.triggerNext();
  }

  private pauseSingleItem(id: string): void {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;

    if (this.activeProcesses.has(id)) {
      const active = this.activeProcesses.get(id)!;
      if (active.watchdog) clearTimeout(active.watchdog);
      if (active.process.pid) {
        killProcessTree(active.process.pid);
      }
      this.activeProcesses.delete(id);
    }

    this.itemSpeedTrackers.delete(id);
    this.retryNotBefore.delete(id);
    this.itemDisableIpv4Fallback.delete(id);
    this.itemClientFallback.delete(id);
    if (item.status === 'downloading' || item.status === 'waiting') {
      item.status = 'paused';
      item.phase = 'Paused';
      item.progress.speedBps = 0;
      item.progress.speed = '—';
      item.progress.etaSec = 0;
      item.progress.eta = '—';
    }
  }

  private resetClipProgressIfNeeded(item: QueueItem) {
    const isClip = Boolean(item.clip && (item.clip.endSec > item.clip.startSec || item.clip.startSec > 0));
    if (isClip) {
      item.progress = {
        percent: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        speedBps: 0,
        speed: '—',
        etaSec: 0,
        eta: '—'
      };
    }
  }

  public resumeItem(id: string): void {
    const group = this.groups.find((g) => g.id === id);
    if (group) {
      for (const cid of group.childIds) {
        const child = this.items.find((i) => i.id === cid);
        if (child && (child.status === 'paused' || child.status === 'failed')) {
          this.resetClipProgressIfNeeded(child);
          child.status = 'waiting';
          child.phase = 'Waiting';
          child.error = undefined;
        }
      }
    } else {
      const item = this.items.find((i) => i.id === id);
      if (item && (item.status === 'paused' || item.status === 'failed')) {
        this.resetClipProgressIfNeeded(item);
        item.status = 'waiting';
        item.phase = 'Waiting';
        item.error = undefined;
      }
    }

    this.persistQueue();
    this.broadcastState();
    this.triggerNext();
  }

  public cancelItem(id: string): void {
    const group = this.groups.find((g) => g.id === id);
    if (group) {
      const childIdSet = new Set(group.childIds);
      for (const item of this.items) {
        if (item.groupId === id || childIdSet.has(item.id)) {
          this.cancelSingleItem(item.id);
        }
      }
      // Remove ALL children belonging to this group so no orphans remain in queue.json
      this.items = this.items.filter((i) => i.groupId !== id && !childIdSet.has(i.id));
      this.groups = this.groups.filter((g) => g.id !== id);
      this.order = this.order.filter((o) => o !== id);
    } else {
      const item = this.items.find((i) => i.id === id);
      this.cancelSingleItem(id);
      if (item?.groupId) {
        const parent = this.groups.find((g) => g.id === item.groupId);
        if (parent) {
          parent.childIds = parent.childIds.filter((cid) => cid !== id);
        }
      }
      this.items = this.items.filter((i) => i.id !== id);
      this.order = this.order.filter((o) => o !== id);
    }

    this.persistQueue();
    this.broadcastState();
    this.triggerNext();
  }

  public retryFailedInGroup(groupId: string): void {
    const group = this.groups.find((g) => g.id === groupId);
    if (!group) return;
    for (const cid of group.childIds) {
      const child = this.items.find((i) => i.id === cid);
      if (child && child.status === 'failed') {
        child.status = 'waiting';
        child.phase = 'Waiting';
        child.attempts = 0;
        child.error = undefined;
      }
    }
    this.persistQueue();
    this.broadcastState();
    this.triggerNext();
  }

  public cancelRemainingInGroup(groupId: string): void {
    const group = this.groups.find((g) => g.id === groupId);
    if (!group) return;
    for (const cid of group.childIds) {
      const child = this.items.find((i) => i.id === cid);
      if (child && (child.status === 'downloading' || child.status === 'waiting' || child.status === 'paused')) {
        this.cancelSingleItem(cid);
        this.items = this.items.filter((i) => i.id !== cid);
        group.childIds = group.childIds.filter((id) => id !== cid);
      }
    }
    this.persistQueue();
    this.broadcastState();
    this.triggerNext();
  }

  private cancelSingleItem(id: string): void {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;

    if (this.activeProcesses.has(id)) {
      const active = this.activeProcesses.get(id)!;
      if (active.watchdog) clearTimeout(active.watchdog);
      if (active.process.pid) {
        killProcessTree(active.process.pid);
      }
      this.activeProcesses.delete(id);
    }

    this.itemSpeedTrackers.delete(id);
    this.retryNotBefore.delete(id);
    this.itemDisableIpv4Fallback.delete(id);
    this.itemClientFallback.delete(id);
    // Explicit cancel: delete partial .part files per Lesson 3
    this.cleanupPartFiles(item);
  }

  public pauseAll(): void {
    for (const [id, active] of this.activeProcesses.entries()) {
      if (active.watchdog) clearTimeout(active.watchdog);
      if (active.process.pid) killProcessTree(active.process.pid);
      this.itemSpeedTrackers.delete(id);
      const item = this.items.find((i) => i.id === id);
      if (item) {
        item.status = 'paused';
        item.phase = 'Paused';
        item.progress.speedBps = 0;
        item.progress.speed = '—';
        item.progress.etaSec = 0;
        item.progress.eta = '—';
      }
    }
    this.activeProcesses.clear();

    for (const item of this.items) {
      if (item.status === 'waiting' || item.status === 'downloading') {
        item.status = 'paused';
        item.phase = 'Paused';
        item.progress.speedBps = 0;
        item.progress.speed = '—';
        item.progress.etaSec = 0;
        item.progress.eta = '—';
      }
    }

    this.persistQueue();
    this.broadcastState();
  }

  public resumeAll(): void {
    for (const item of this.items) {
      if (item.status === 'paused') {
        this.resetClipProgressIfNeeded(item);
        item.status = 'waiting';
        item.phase = 'Waiting';
      }
    }

    this.persistQueue();
    this.broadcastState();
    this.triggerNext();
  }

  public clearCompleted(): void {
    const completedItemIds = new Set(this.items.filter((i) => i.status === 'done').map((i) => i.id));

    this.items = this.items.filter((i) => i.status !== 'done');

    this.groups = this.groups.filter((g) => {
      const remainingChildren = g.childIds.filter((cid) => !completedItemIds.has(cid));
      g.childIds = remainingChildren;
      return remainingChildren.length > 0;
    });

    const validIds = new Set([...this.items.filter((i) => !i.groupId).map((i) => i.id), ...this.groups.map((g) => g.id)]);
    this.order = this.order.filter((id) => validIds.has(id));

    this.persistQueue();
    this.broadcastState();
  }

  public remove(id: string): void {
    this.cancelItem(id);
  }

  public retry(id: string): void {
    const item = this.items.find((i) => i.id === id);
    if (item) {
      this.retryNotBefore.delete(id);
      this.itemDisableIpv4Fallback.delete(id);
      this.itemClientFallback.delete(id);
      item.status = 'waiting';
      item.phase = 'Waiting';
      item.attempts = 0;
      item.error = undefined;
      item.warning = undefined;
      item.progress.percent = 0;
      item.progress.downloadedBytes = 0;
      item.progress.speedBps = 0;
      item.progress.speed = '—';
      item.progress.etaSec = 0;
      item.progress.eta = '—';
      this.persistQueue();
      this.broadcastState();
      this.triggerNext();
    }
  }

  public triggerCooldown(reason: string) {
    this.cooldownAttempt++;
    if (this.cooldownAttempt > 3) {
      this.cooldownUntil = null;
      this.cooldownReason = null;
      return;
    }

    // Graduated gentle backoffs (30s -> 60s -> 3m) to prevent IP throttling without frustrating users
    const backoffs = [30 * 1000, 60 * 1000, 180 * 1000];
    const duration = backoffs[this.cooldownAttempt - 1] || 30 * 1000;
    this.cooldownUntil = Date.now() + duration;
    this.cooldownReason = reason || 'Rate limited by platform';

    if (this.cooldownTimer) clearTimeout(this.cooldownTimer);
    this.cooldownTimer = setTimeout(() => {
      this.resumeCooldown();
    }, duration);

    this.broadcastState();
  }

  public resumeCooldown() {
    if (this.cooldownTimer) clearTimeout(this.cooldownTimer);
    this.cooldownTimer = null;
    this.cooldownUntil = null;
    this.cooldownReason = null;
    this.cooldownAttempt = 0;
    this.broadcastState();
    this.triggerNext();
  }

  private persistQueue() {
    queuePersistence.saveDebounced({
      items: this.items,
      groups: this.groups,
      order: this.order
    });
  }

  private triggerNext() {
    // If cooling down, wait
    if (this.cooldownUntil && this.cooldownUntil > Date.now()) {
      return;
    }

    if (this.activeProcesses.size >= this.maxConcurrency) return;

    let nextItem: QueueItem | null = null;
    const now = Date.now();
    const isEligible = (candidate?: QueueItem) => {
      if (!candidate || candidate.status !== 'waiting') return false;
      if (this.activeProcesses.has(candidate.id)) return false;
      const waitUntil = this.retryNotBefore.get(candidate.id) || 0;
      if (waitUntil > now) return false;
      return true;
    };

    for (const entryId of this.order) {
      const group = this.groups.find((g) => g.id === entryId);
      if (group) {
        for (const childId of group.childIds) {
          const child = this.items.find((i) => i.id === childId);
          if (isEligible(child)) {
            nextItem = child!;
            break;
          }
        }
        if (nextItem) break;
      } else {
        const item = this.items.find((i) => i.id === entryId);
        if (isEligible(item)) {
          nextItem = item!;
          break;
        }
      }
    }

    if (!nextItem) {
      nextItem = this.items.find((i) => isEligible(i)) || null;
    }

    if (!nextItem) return;

    // Gentle 1.5s spacing between consecutive playlist videos (zero delay on the first video,
    // no --sleep-requests 2 freezing every internal API call inside yt-dlp!).
    const minPlaylistGapMs = 1500;
    if (nextItem.groupId && this.lastPlaylistFinishAtMs > 0) {
      const elapsed = now - this.lastPlaylistFinishAtMs;
      if (elapsed < minPlaylistGapMs) {
        if (!this.playlistDelayTimer) {
          const waitMs = minPlaylistGapMs - elapsed;
          this.playlistDelayTimer = setTimeout(() => {
            this.playlistDelayTimer = null;
            this.triggerNext();
          }, waitMs);
        }
        return;
      }
    }

    this.retryNotBefore.delete(nextItem.id);
    this.processItem(nextItem);

    if (this.activeProcesses.size < this.maxConcurrency) {
      this.triggerNext();
    }
  }

  private cleanupPartFiles(item: QueueItem) {
    try {
      if (!fs.existsSync(item.outputDir)) return;
      const files = fs.readdirSync(item.outputDir);
      const prefix = item.fileName || path.basename(item.filePath || item.title);
      for (const f of files) {
        if (f.startsWith(prefix) && (f.endsWith('.part') || f.endsWith('.ytdl'))) {
          try {
            fs.unlinkSync(path.join(item.outputDir, f));
            console.log(`[Queue] Deleted partial file: ${f}`);
          } catch {}
        }
      }
    } catch (e) {
      console.warn('[Queue] cleanupPartFiles error:', e);
    }
  }

  private resetWatchdog(item: QueueItem, pid: number) {
    const active = this.activeProcesses.get(item.id);
    if (!active) return;
    if (active.watchdog) clearTimeout(active.watchdog);

    active.watchdog = setTimeout(() => {
      console.warn(`[Watchdog] Stalled download detected for PID ${pid} (no progress for 90s). Terminating.`);
      killProcessTree(pid);
      this.handleProcessFailure(item, 'Download stalled (90-second watchdog timeout)');
    }, 90000);
  }

  private async processItem(item: QueueItem) {
    item.status = 'downloading';
    item.phase = 'Preparing';
    item.attempts += 1;
    this.broadcastState();

    const ytdlpPath = getBinaryPath('yt-dlp');
    const denoPath = getBinaryPath('deno');
    const hasDeno = fs.existsSync(denoPath);
    if (!hasDeno) {
      console.warn(
        `[JS Runtime] WARNING: Bundled Deno runtime not found at "${denoPath}". YouTube format extraction may fail or lose high-resolution formats.`
      );
    }
    const ext = item.format.toLowerCase();
    const isAudioOnly = item.mode === 'audio' || ['mp3', 'm4a', 'wav'].includes(ext);

    // Ensure destination directory exists
    if (!fs.existsSync(item.outputDir)) {
      try {
        fs.mkdirSync(item.outputDir, { recursive: true });
      } catch {}
    }

    // Low disk space warning before spawning download
    const diskCheck = checkDiskSpaceForTarget(item.outputDir, item.sizeBytes || 0);
    if (diskCheck.low) {
      console.warn(`[Queue] ${diskCheck.message}`);
      this.emitToast(diskCheck.message, 'error');
    }

    // A1: Resolve unique final path BEFORE spawning.
    // On resume of a full video, reuse the previous target path if its final file doesn't exist yet
    // so yt-dlp --continue picks up the exact same .part file instead of appending " (2)".
    const isClip = Boolean(item.clip && (item.clip.endSec > item.clip.startSec || item.clip.startSec > 0));
    let outputFilePath: string;
    let outputTemplatePath: string;

    if (!isClip && item.filePath && !fs.existsSync(item.filePath)) {
      outputFilePath = item.filePath;
      const parsedPath = path.parse(item.filePath);
      outputTemplatePath = path.join(parsedPath.dir, parsedPath.name);
    } else {
      const unique = resolveUniqueOutputPath(
        item.outputDir,
        item.fileName || item.title,
        ext,
        item.clip
      );
      outputFilePath = unique.finalPath;
      outputTemplatePath = unique.outputTemplatePath;
    }
    item.filePath = outputFilePath;

    // Reset per-item speed tracker fresh on each process start (no stale speeds carried over!)
    this.itemSpeedTrackers.set(item.id, {
      lastBytes: 0,
      lastTimeMs: Date.now(),
      emaBps: 0,
      startedAtMs: Date.now()
    });
    if (isClip) {
      item.progress.percent = 0;
      item.progress.downloadedBytes = 0;
      item.progress.totalBytes = 0;
    }
    item.progress.speedBps = 0;
    item.progress.speed = '—';
    item.progress.etaSec = 0;
    item.progress.eta = '—';

    // Resolve live settings (ensures concurrentFragments & trimMode changes apply immediately)
    const settings = settingsManager.getSettings();
    const liveFragments = Math.max(
      1,
      Math.min(32, settings.downloads?.concurrentFragments || this.concurrentFragments || 8)
    );
    this.concurrentFragments = liveFragments;

    // Resolve FFmpeg directory
    const ffmpegPath = getBinaryPath('ffmpeg');
    const binDir = path.dirname(ffmpegPath);

    // yt-dlp arguments:
    // - Force IPv4 (-4) by default to avoid Indian/dual-stack IPv6 googlevideo.com CDN connect timeouts
    //   (automatically falls back without -4 on attempt 2 if an IPv6-only network reports unreachable).
    // - No hardcoded stale Chrome UA so yt-dlp sends matched native client headers (avoids 403s).
    // - Explicit socket timeout & resilient retries prevent silent 90s hangs.
    const args: string[] = [
      '--newline',
      '--no-playlist',
      '--no-mtime',
      '--ffmpeg-location', binDir,
      '--socket-timeout', '15',
      '--retries', '5',
      '--fragment-retries', '5',
      '--file-access-retries', '3',
      '--retry-sleep', 'http:exp=1:8',
      '--retry-sleep', 'fragment:exp=1:8'
    ];
    if (!this.itemDisableIpv4Fallback.has(item.id)) {
      args.push('-4');
    }
    if (hasDeno) {
      args.push('--js-runtimes', `deno:${denoPath}`);
    }
    if (this.itemClientFallback.has(item.id) && item.platform === 'youtube') {
      args.push('--extractor-args', 'youtube:player_client=tv,android_vr,web');
    }
    args.push(
      '--concurrent-fragments', liveFragments.toString(),
      '--continue',
      '--progress-template',
      'download:progress:{"downloaded":"%(progress.downloaded_bytes)s","total":"%(progress.total_bytes)s","totalEst":"%(progress.total_bytes_estimate)s","speed":"%(progress.speed)s","eta":"%(progress.eta)s","status":"%(progress.status)s"}'
    );

    // Playlist archive tracking using stable playlistId (not random group.id!)
    if (item.groupId) {
      const group = this.groups.find((g) => g.id === item.groupId);
      if (group && group.options.skipAlreadyDownloaded) {
        const stablePlaylistId = detectPlaylistUrl(group.sourceUrl).playlistId || group.id;
        const archiveFile = getPlaylistArchiveFilePath(stablePlaylistId);
        args.push('--download-archive', archiveFile);
      }
    }

    // Section clipping (respects settings.downloads.trimMode and checks SOURCE duration, not endSec!)
    const clipLengthSec = isClip && item.clip ? Math.max(1, item.clip.endSec - item.clip.startSec) : item.durationSec;
    if (isClip && item.clip) {
      args.push('--download-sections', `*${item.clip.startSec}-${item.clip.endSec}`);
      const trimMode = settings.downloads?.trimMode || 'auto';
      const isExact =
        trimMode === 'exact'
          ? true
          : trimMode === 'fast'
            ? Boolean(item.frameAccurate)
            : Boolean(item.frameAccurate || (item.durationSec > 0 ? item.durationSec <= 600 : clipLengthSec <= 600));
      if (isExact) {
        args.push('--force-keyframes-at-cuts');
      }
    }

    // Orientation-aware HTTPS-first format selection (fixes vertical Shorts + avoids slow m3u8/f616 403s)
    args.push(...buildFormatArgs(item.quality, ext, isAudioOnly));

    // Output template
    args.push('-o', `${outputTemplatePath}.%(ext)s`);
    args.push(item.url);

    console.log(`[Queue] Starting download for "${item.title}" -> ${outputFilePath}`);

    // Gate 3 & D2 Mock: Support YOUCUT_MOCK_YTDLP=429 and forced mock failures
    if (process.env.YOUCUT_MOCK_YTDLP === '429' || item.url.includes('mock429=1') || item.title.includes('[MOCK_429]')) {
      console.log(`[Queue Mock] Simulating HTTP 429 Rate Limit for "${item.title}"`);
      item.attempts++;
      setTimeout(() => {
        const mockStderr = 'ERROR: [youtube] HTTP Error 429: Too Many Requests. You are being rate limited by YouTube.';
        this.handleProcessFailure(item, mockStderr);
      }, 400);
      return;
    }

    if (process.env.YOUCUT_MOCK_FAIL === '1' || item.url.includes('mockfail=1') || item.title.includes('[MOCK_FAIL]')) {
      console.log(`[Queue Mock] Simulating failure for "${item.title}"`);
      item.attempts++;
      setTimeout(() => {
        const mockStderr = 'ERROR: [youtube] Video unavailable. This video is not available in your region.';
        this.handleProcessFailure(item, mockStderr);
        this.triggerNext();
      }, 400);
      return;
    }

    const jobStartedAtMs = Date.now();
    const childEnv = {
      ...process.env,
      PYTHONIOENCODING: 'utf-8'
    };

    const child = spawn(ytdlpPath, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: childEnv
    });

    this.activeProcesses.set(item.id, { process: child, watchdog: null });

    if (child.pid) {
      registerChildPid(child.pid);
      this.resetWatchdog(item, child.pid);
    }

    let stdoutAccumulator = '';
    let stderrBuffer = '';
    let stdoutRemainder = '';
    let stderrRemainder = '';
    let lastFfmpegBytes = 0;
    let lastFfmpegTimeMs = Date.now();
    let seenVideoTotalBytes = 0;

    const updateSmoothedSpeed = (itemId: string, bytes: number, fallbackBps = 0): number => {
      const now = Date.now();
      let tracker = this.itemSpeedTrackers.get(itemId);
      if (!tracker) {
        tracker = { lastBytes: bytes, lastTimeMs: now, emaBps: fallbackBps, startedAtMs: now };
        this.itemSpeedTrackers.set(itemId, tracker);
        return Math.round(tracker.emaBps);
      }

      const dtSec = (now - tracker.lastTimeMs) / 1000;
      if (dtSec >= 0.25 && bytes > tracker.lastBytes) {
        const instantBps = (bytes - tracker.lastBytes) / dtSec;
        tracker.emaBps = tracker.emaBps > 0 ? tracker.emaBps * 0.65 + instantBps * 0.35 : instantBps;
        tracker.lastBytes = bytes;
        tracker.lastTimeMs = now;
      } else if (fallbackBps > 0 && tracker.emaBps <= 0) {
        tracker.emaBps = fallbackBps;
      } else if (fallbackBps > 0 && dtSec >= 0.25 && bytes === tracker.lastBytes) {
        tracker.emaBps = tracker.emaBps * 0.65 + fallbackBps * 0.35;
        tracker.lastTimeMs = now;
      }

      return Math.round(tracker.emaBps);
    };

    const handleFfmpegLine = (line: string) => {
      if (!isClip || (!line.includes('time=') && !line.includes('size=') && !line.includes('Lsize='))) return;
      const parsed = parseFfmpegStatsLine(line, clipLengthSec, lastFfmpegBytes, lastFfmpegTimeMs, Date.now());
      if (!parsed) return;

      if (process.env.YOUCUT_DEBUG_FFMPEG === '1') {
        console.log(`[FFmpegStats] ${line}`);
      }

      lastFfmpegBytes = parsed.downloadedBytes;
      lastFfmpegTimeMs = Date.now();
      const smoothedBps = updateSmoothedSpeed(item.id, parsed.downloadedBytes, parsed.speedBps);

      item.phase = parsed.phase || 'Encoding clip';
      item.progress.percent = parsed.percent;
      item.progress.downloadedBytes = parsed.downloadedBytes;
      item.progress.totalBytes = parsed.totalBytes;
      item.progress.speedBps = smoothedBps;
      item.progress.speed = formatSpeed(smoothedBps);
      item.progress.etaSec = parsed.etaSec;
      item.progress.eta = parsed.eta;
      this.throttleBroadcast(item.id);
    };

    const consumeChunk = (rawChunk: string, isStderr: boolean): string[] => {
      const combined = (isStderr ? stderrRemainder : stdoutRemainder) + rawChunk;
      const endsWithBreak = combined.endsWith('\n') || combined.endsWith('\r');
      const parts = combined.split(/[\r\n]+/);
      const remainder = endsWithBreak ? '' : (parts.pop() || '');
      if (isStderr) stderrRemainder = remainder;
      else stdoutRemainder = remainder;
      return parts.map((l) => l.trim()).filter(Boolean);
    };

    const handleStdoutLine = (line: string) => {
      if (line.startsWith('progress:{') || line.startsWith('download:{')) {
        try {
          const jsonStr = line.startsWith('progress:')
            ? line.replace('progress:', '')
            : line.replace('download:', '');
          const parsed = JSON.parse(jsonStr);

          const downloaded = parseInt(parsed.downloaded, 10);
          const totalRaw = parseInt(parsed.total, 10);
          const totalEstRaw = parseInt(parsed.totalEst, 10);
          const rawSpeed = parseFloat(parsed.speed);
          const rawEta = parseFloat(parsed.eta);

          const safeDownloaded = isFinite(downloaded) && downloaded >= 0 ? downloaded : 0;
          const safeTotal =
            isFinite(totalRaw) && totalRaw > 0
              ? totalRaw
              : isFinite(totalEstRaw) && totalEstRaw > 0
                ? totalEstRaw
                : 0;
          const safeRawSpeed = isFinite(rawSpeed) && rawSpeed > 0 ? rawSpeed : 0;

          if (safeTotal > seenVideoTotalBytes) {
            seenVideoTotalBytes = safeTotal;
          }
          const isAudioPhase = seenVideoTotalBytes > 0 && safeTotal > 0 && safeTotal < seenVideoTotalBytes * 0.4;

          const smoothedBps = updateSmoothedSpeed(item.id, safeDownloaded, safeRawSpeed);
          const pct =
            safeTotal > 0 ? Math.min(99, Math.max(0, Math.round((safeDownloaded / safeTotal) * 100))) : item.progress.percent;

          // Compute ETA from the SAME smoothed speed so card and overview strip match
          let etaSec = 0;
          if (safeTotal > 0 && smoothedBps > 1000) {
            etaSec = Math.round(Math.max(0, safeTotal - safeDownloaded) / smoothedBps);
          } else if (isFinite(rawEta) && rawEta > 0) {
            etaSec = Math.round(rawEta);
          }

          item.phase = isAudioOnly ? 'Downloading audio' : isAudioPhase ? 'Downloading audio' : 'Downloading';
          item.progress.percent = pct;
          item.progress.downloadedBytes = safeDownloaded;
          item.progress.totalBytes = safeTotal;
          item.progress.speedBps = smoothedBps;
          item.progress.speed = formatSpeed(smoothedBps);
          item.progress.etaSec = etaSec;
          item.progress.eta = formatEta(etaSec);

          this.throttleBroadcast(item.id);
        } catch {}
      } else if (line.startsWith('[Merger]') || line.startsWith('[ExtractAudio]') || line.startsWith('[VideoConvertor]')) {
        item.phase = 'Merging';
        item.progress.speedBps = 0;
        item.progress.speed = '—';
        item.progress.etaSec = 0;
        item.progress.eta = '—';
        this.throttleBroadcast(item.id);
      } else {
        handleFfmpegLine(line);
      }
    };

    child.stdout?.on('data', (data) => {
      if (this.activeProcesses.get(item.id)?.process !== child) return;
      if (child.pid) this.resetWatchdog(item, child.pid);
      const text = data.toString('utf-8');
      stdoutAccumulator += text;

      for (const line of consumeChunk(text, false)) {
        handleStdoutLine(line);
      }
    });

    child.stderr?.on('data', (data) => {
      if (this.activeProcesses.get(item.id)?.process !== child) return;
      if (child.pid) this.resetWatchdog(item, child.pid);
      const text = data.toString('utf-8');
      stderrBuffer += text;

      // FFmpeg stats are emitted to stderr separated by \r
      for (const line of consumeChunk(text, true)) {
        handleFfmpegLine(line);
      }
    });

    child.on('close', async (exitCode) => {
      // Flush any trailing buffered lines
      if (stdoutRemainder.trim()) handleStdoutLine(stdoutRemainder.trim());
      if (stderrRemainder.trim()) handleFfmpegLine(stderrRemainder.trim());

      const active = this.activeProcesses.get(item.id);
      const isCurrentProcess = active?.process === child;
      if (active?.watchdog && isCurrentProcess) clearTimeout(active.watchdog);
      if (child.pid) unregisterChildPid(child.pid);
      if (!isCurrentProcess) {
        // Stale close event from an already paused/replaced process; never clobber the active replacement!
        return;
      }
      this.activeProcesses.delete(item.id);
      this.itemSpeedTrackers.delete(item.id);

      if (item.groupId) {
        this.lastPlaylistFinishAtMs = Date.now();
      }

      console.log(`[Queue] Process exited code ${exitCode} for "${item.title}"`);

      if (exitCode === 0) {
        item.phase = 'Validating';
        this.broadcastState();
        await this.handleProcessSuccess(item, outputFilePath, isAudioOnly, jobStartedAtMs, stdoutAccumulator);
      } else {
        if (item.status !== 'paused' && item.status !== 'canceled') {
          this.handleProcessFailure(item, stderrBuffer || `Process exited with code ${exitCode}`);
        }
      }

      this.persistQueue();
      this.broadcastState();
      this.triggerNext();
    });
  }

  private throttleBroadcast(itemId: string) {
    const now = Date.now();
    const lastEmit = this.lastProgressEmit.get(itemId) || 0;
    if (now - lastEmit >= 200) {
      this.lastProgressEmit.set(itemId, now);
      this.broadcastState();
    }
  }

  private async handleProcessSuccess(
    item: QueueItem,
    outputFilePath: string,
    isAudioOnly: boolean,
    jobStartedAtMs: number,
    stdout: string
  ) {
    const expectedDuration = item.clip ? Math.max(1, item.clip.endSec - item.clip.startSec) : item.durationSec;
    const isClip = Boolean(item.clip && (item.clip.endSec > item.clip.startSec || item.clip.startSec > 0));

    // Playlist archive skip handling: treat as clean Done rather than warning "file does not exist"
    if (item.groupId && stdout && stdout.includes('has already been recorded in the archive')) {
      item.status = 'done';
      item.phase = 'Skipped (already downloaded)';
      item.progress.percent = 100;
      item.progress.speedBps = 0;
      item.progress.speed = '—';
      item.progress.etaSec = 0;
      item.progress.eta = '—';
      item.finishedAt = Date.now();
      this.itemDisableIpv4Fallback.delete(item.id);
      this.itemClientFallback.delete(item.id);
      return;
    }

    // Ensure Instagram & Facebook MP4 downloads (and YouTube when enabled in Settings)
    // are universally playable on WhatsApp (H.264 + AAC-LC + faststart)
    const waYouTubeEnabled = Boolean(settingsManager.getSettings().downloads?.whatsappCompatYouTube);
    const shouldNormalizeForWhatsApp =
      !isAudioOnly &&
      item.format.toLowerCase() === 'mp4' &&
      (item.platform === 'instagram' ||
        item.platform === 'facebook' ||
        (item.platform === 'youtube' && waYouTubeEnabled));

    if (
      shouldNormalizeForWhatsApp &&
      !(stdout && stdout.includes('has already been downloaded')) &&
      fs.existsSync(outputFilePath)
    ) {
      const preStats = fs.statSync(outputFilePath);
      const isFreshFile = !(typeof jobStartedAtMs === 'number' && jobStartedAtMs > 0) ||
        (preStats.mtimeMs || preStats.birthtimeMs || 0) >= jobStartedAtMs - 2000;
      if (isFreshFile && preStats.size > 0) {
        item.phase = 'Optimizing for playback';
        this.broadcastState();
        const compat = await ensureWhatsAppCompatibleMp4(outputFilePath, {
          onSpawnPid: (pid) => registerChildPid(pid),
          onExitPid: (pid) => unregisterChildPid(pid)
        });
        if (compat.changed) {
          console.log(
            `[Queue] Normalized "${item.title}" for WhatsApp compatibility (${compat.reasons.join(', ')})`
          );
        } else if (compat.error) {
          console.warn(`[Queue] WhatsApp compatibility check skipped for "${item.title}": ${compat.error}`);
        }
        item.phase = 'Validating';
        this.broadcastState();
      }
    }

    // A2 & Correction 1: ffprobe and metadata validation
    const validation = await validateOutputWithFFprobe({
      filePath: outputFilePath,
      expectedDurationSec: expectedDuration,
      isAudioOnly,
      isExactCut: item.frameAccurate || expectedDuration <= 600,
      isFullVideo: !isClip,
      jobStartedAtMs,
      stdout
    });

    if (!validation.valid) {
      console.warn(`[Queue] Validation failed for "${item.title}": ${validation.warning}`);
      item.status = 'warning';
      item.phase = 'Warning';
      item.warning = validation.warning || 'Output validation failed';
      item.progress.percent = 100;
      item.finishedAt = Date.now();
      item.sizeBytes = validation.fileSizeBytes || (fs.existsSync(outputFilePath) ? fs.statSync(outputFilePath).size : 0);
      // DO NOT record as history success
      return;
    }

    item.status = 'done';
    item.phase = 'Done';
    item.progress.percent = 100;
    item.progress.speedBps = 0;
    item.progress.speed = '—';
    item.progress.etaSec = 0;
    item.progress.eta = '—';
    item.finishedAt = Date.now();
    item.sizeBytes = validation.fileSizeBytes;
    item.durationSec = validation.durationSeconds || expectedDuration;
    this.itemDisableIpv4Fallback.delete(item.id);
    this.itemClientFallback.delete(item.id);

    // Reset cooldown attempt on successful download
    this.cooldownAttempt = 0;
    const group = item.groupId ? this.groups.find((g) => g.id === item.groupId) : undefined;

    // Record in History
    historyStore.add({
      id: item.id,
      title: item.title,
      url: item.url,
      platform: item.platform,
      format: item.format.toUpperCase(),
      quality: item.quality,
      durationFormatted: `${Math.floor((validation.durationSeconds || expectedDuration) / 60)}m ${Math.floor((validation.durationSeconds || expectedDuration) % 60)}s`,
      durationSeconds: validation.durationSeconds || expectedDuration,
      filePath: outputFilePath,
      fileSizeBytes: item.sizeBytes,
      downloadedAt: Date.now(),
      isFullVideo: !item.clip,
      startSec: item.clip?.startSec,
      endSec: item.clip?.endSec,
      groupId: item.groupId,
      groupTitle: group?.title,
      indexInGroup: item.indexInGroup,
      totalInGroup: group?.childIds?.length,
      thumbnailUrl: item.thumbnailUrl || undefined
    });

    // Broadcast history update to all renderer windows
    const windows = BrowserWindow?.getAllWindows?.() || [];
    for (const win of windows) {
      if (!win.isDestroyed()) {
        win.webContents.send('history:updated');
      }
    }

    if (this.notificationsEnabled && Notification?.isSupported?.()) {
      const iconPath = getAppIconPath();
      new Notification({
        title: 'Download Completed',
        body: item.title,
        ...(fs.existsSync(iconPath) ? { icon: iconPath } : {})
      }).show();
    }
  }

  private handleProcessFailure(item: QueueItem, rawError: string) {
    const classified = classifyErrorFromStderr(rawError, item.attempts);
    item.stderrTail = classified.stderrTail;
    item.progress.speedBps = 0;
    item.progress.speed = '—';
    item.progress.etaSec = 0;
    item.progress.eta = '—';
    if (item.progress.downloadedBytes === 0) {
      item.progress.percent = 0;
    }

    if (classified.isRateLimit) {
      item.status = 'failed';
      item.phase = 'Failed';
      item.error = `${classified.message} · ${classified.suggestedAction}`;
      console.warn(`[Queue] Rate limit detected for "${item.title}": ${classified.message}`);
      this.triggerCooldown(classified.message);
      return;
    }

    const lowerErr = (rawError || '').toLowerCase();
    const shouldRetry =
      item.attempts < 2 &&
      !['private', 'age', 'unavailable', 'geo', 'disk'].includes(classified.type);

    if (shouldRetry) {
      const delayMs = classified.type === '403' ? 3000 : 5000;
      if (classified.type === '403') {
        this.itemClientFallback.add(item.id);
      }
      if (
        classified.type === 'network' &&
        (lowerErr.includes('network is unreachable') ||
          lowerErr.includes('cannot assign requested address') ||
          lowerErr.includes('getaddrinfo failed') ||
          lowerErr.includes('no route to host'))
      ) {
        this.itemDisableIpv4Fallback.add(item.id);
      }

      console.warn(
        `[Queue] Item "${item.title}" failed attempt ${item.attempts} (${classified.type}). Retrying in ${delayMs / 1000}s...`
      );
      item.status = 'waiting';
      item.phase = 'Waiting';
      item.error = `Retrying in ${delayMs / 1000}s... (${classified.message})`;
      this.retryNotBefore.set(item.id, Date.now() + delayMs);
      setTimeout(() => {
        if (item.status === 'waiting') {
          this.triggerNext();
        }
      }, delayMs);
    } else {
      this.retryNotBefore.delete(item.id);
      item.status = 'failed';
      item.phase = 'Failed';
      item.error = `${classified.message} · ${classified.suggestedAction}`;
      console.error(`[Queue] Item "${item.title}" permanently failed: ${item.error}`);
    }
  }

  private calculateOverallSpeedBps(): number {
    let totalBps = 0;
    for (const item of this.items) {
      if (item.status === 'downloading' && item.progress.speedBps > 0) {
        totalBps += item.progress.speedBps;
      }
    }
    return Math.round(totalBps);
  }

  public getQueueStatePayload(): QueueStatePayload {
    const activeItems = this.items.filter((i) => i.status === 'downloading');
    const waitingItems = this.items.filter((i) => i.status === 'waiting');
    const doneItems = this.items.filter((i) => i.status === 'done');
    const warningItems = this.items.filter((i) => i.status === 'warning');
    const failedItems = this.items.filter((i) => i.status === 'failed');

    // Single source of truth: sum of active items' smoothed speedBps (decimal SI)
    const overallSpeedBps = activeItems.length > 0 ? this.calculateOverallSpeedBps() : 0;

    // ETA computation: sum active items' own ETA (so clip ETA matches active card exactly),
    // plus remaining bytes across waiting items with known sizes / overallSpeedBps.
    let activeEtaSec = 0;
    let hasUnknownActiveEta = false;
    let anyActiveJustStarted = false;
    const now = Date.now();

    for (const item of activeItems) {
      const tracker = this.itemSpeedTrackers.get(item.id);
      if (!tracker || now - tracker.startedAtMs < 3000) {
        anyActiveJustStarted = true;
      }
      if (item.progress.etaSec > 0) {
        activeEtaSec += item.progress.etaSec;
      } else {
        hasUnknownActiveEta = true;
      }
    }

    let waitingEtaSec = 0;
    if (overallSpeedBps > 1000) {
      let waitingRemainingBytes = 0;
      for (const item of waitingItems) {
        const total = item.progress.totalBytes || item.sizeBytes || 0;
        if (total > 0) {
          waitingRemainingBytes += Math.max(0, total - (item.progress.downloadedBytes || 0));
        }
      }
      if (waitingRemainingBytes > 0) {
        waitingEtaSec = Math.round(waitingRemainingBytes / overallSpeedBps);
      }
    }

    const totalEtaSec = activeEtaSec + waitingEtaSec;
    let overallEtaFormatted = '—';
    if (activeItems.length > 0) {
      if (totalEtaSec > 0) {
        overallEtaFormatted = `≈ ${formatEta(totalEtaSec)}`;
      } else if (hasUnknownActiveEta && anyActiveJustStarted) {
        overallEtaFormatted = 'calculating...';
      } else {
        overallEtaFormatted = '—';
      }
    }

    return {
      items: this.items,
      groups: this.groups,
      order: this.order,
      overallSpeedBps,
      overallSpeedFormatted: activeItems.length > 0 && overallSpeedBps > 0 ? formatSpeed(overallSpeedBps) : '—',
      overallEtaSec: totalEtaSec,
      overallEtaFormatted,
      waitingCount: waitingItems.length,
      activeCount: activeItems.length,
      doneCount: doneItems.length,
      warningCount: warningItems.length,
      failedCount: failedItems.length,
      cooldownUntil: this.cooldownUntil || undefined,
      cooldownReason: this.cooldownReason || undefined,
      speedHistory: [...this.speedHistory]
    };
  }

  private emitToast(message: string, type: 'info' | 'success' | 'error' = 'info') {
    const windows = BrowserWindow?.getAllWindows?.() || [];
    for (const win of windows) {
      if (!win.isDestroyed()) {
        win.webContents.send('queue:toast', { message, type });
      }
    }
  }

  private broadcastState() {
    const payload = this.getQueueStatePayload();
    const windows = BrowserWindow?.getAllWindows?.() || [];
    for (const win of windows) {
      if (!win.isDestroyed()) {
        win.webContents.send('queue:update', payload);
      }
    }
  }
}

export const queueManager = new QueueManager();
