import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { execFile, execFileSync, spawn } from 'child_process';
import { app, shell, BrowserWindow } from 'electron';
import { getYouCutHome, getBinaryPath } from './paths';
import { settingsManager } from './settings';
import { queueManager } from '../download/queue';

export type ToolId = 'youcut' | 'ytdlp' | 'ffmpeg';
export type ToolStatus =
  | 'upToDate'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'waitingForIdle'
  | 'installing'
  | 'error';

export interface ToolUpdateState {
  id: ToolId;
  name: string;
  version: string;
  status: ToolStatus;
  checkedAt: string;
  targetVersion?: string;
  progress?: number;
  speed?: string;
  newBuildDate?: string;
  newBuildSize?: string;
  releaseNotes?: string;
  downloadUrl?: string;
  releaseUrl?: string;
  expectedSha256?: string;
  expectedSizeBytes?: number;
  errorMessage?: string;
  retryable?: boolean;
  autoUpdate: boolean;
}

export interface UpdatesState {
  lastCheckedAt: string | null;
  isCheckingAll: boolean;
  tools: {
    youcut: ToolUpdateState;
    ytdlp: ToolUpdateState;
    ffmpeg: ToolUpdateState;
  };
}

class UpdatesManager {
  private state: UpdatesState;
  private abortControllers: Map<ToolId, AbortController> = new Map();
  private lastManualCheckTime: number = 0;
  private isFixture: boolean;
  private versionsLoaded = false;
  private versionsPromise: Promise<void> | null = null;

  constructor() {
    this.isFixture =
      process.env.YOUCUT_FIXTURE === 'settings-design' ||
      process.argv.includes('--fixture=settings-design');

    const settings = settingsManager.getSettings();

    this.state = {
      lastCheckedAt: this.isFixture ? 'today, 14:02' : settings.updates.lastCheckedAt,
      isCheckingAll: false,
      tools: {
        youcut: {
          id: 'youcut',
          name: 'YouCut',
          version: '2.0.0',
          status: 'upToDate',
          checkedAt: this.isFixture ? 'today, 14:02' : (settings.updates.lastCheckedAt ? `Checked ${settings.updates.lastCheckedAt}` : 'Not checked yet'),
          autoUpdate: settings.updates.app.checkOnStartup
        },
        ytdlp: {
          id: 'ytdlp',
          name: 'yt-dlp',
          version: this.isFixture ? '2026.10.26' : 'Checking...',
          status: this.isFixture ? 'downloading' : 'upToDate',
          checkedAt: this.isFixture ? 'Download engine · started just now' : 'Download engine',
          progress: this.isFixture ? 64 : 0,
          speed: this.isFixture ? '5.2 MB/s' : '',
          targetVersion: this.isFixture ? 'v2026.11.12' : '',
          autoUpdate: settings.updates.ytdlp.autoUpdate
        },
        ffmpeg: {
          id: 'ffmpeg',
          name: 'FFmpeg',
          version: this.isFixture ? 'N-127579-g5cb9fcd211-20261016' : 'Checking...',
          status: this.isFixture ? 'available' : 'upToDate',
          checkedAt: this.isFixture ? 'Video tools · checked today, 14:02' : 'Video tools',
          newBuildDate: this.isFixture ? '2026-11-12' : '',
          newBuildSize: this.isFixture ? '82 MB' : '',
          autoUpdate: settings.updates.ffmpeg.autoUpdate
        }
      }
    };

    if (!this.isFixture && !process.env.VITEST) {
      this.versionsPromise = this.initRealVersions();
    }
  }

  public getState(): UpdatesState {
    return JSON.parse(JSON.stringify(this.state));
  }

  private broadcastState(): void {
    const windows = BrowserWindow?.getAllWindows?.() || [];
    for (const win of windows) {
      if (!win.isDestroyed()) {
        win.webContents.send('updates:state', this.getState());
      }
    }
  }

  private runExecFile(cmd: string, args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(cmd, args, { timeout: 10000 }, (err, stdout) => {
        if (err) reject(err);
        else resolve(stdout || '');
      });
    });
  }

  private async ensureRealVersionsLoaded(): Promise<void> {
    if (this.isFixture) return;
    if (!this.versionsPromise) {
      this.versionsPromise = this.initRealVersions();
    }
    await this.versionsPromise;
    if (!this.versionsLoaded) {
      this.versionsPromise = this.initRealVersions();
      await this.versionsPromise;
    }
  }

  private async initRealVersions(): Promise<void> {
    try {
      this.state.tools.youcut.version = app?.getVersion ? app.getVersion() : '2.0.0';
    } catch {
      this.state.tools.youcut.version = '2.0.0';
    }

    const tasks: Promise<void>[] = [];

    const ytdlpPath = getBinaryPath('yt-dlp');
    if (fs.existsSync(ytdlpPath)) {
      tasks.push(
        this.runExecFile(ytdlpPath, ['--version'])
          .then((stdout) => {
            if (stdout.trim()) this.state.tools.ytdlp.version = stdout.trim();
          })
          .catch(() => {})
      );
    }

    const ffmpegPath = getBinaryPath('ffmpeg');
    if (fs.existsSync(ffmpegPath)) {
      tasks.push(
        this.runExecFile(ffmpegPath, ['-version'])
          .then((stdout) => {
            if (stdout.trim()) {
              const firstLine = stdout.split(/\r?\n/)[0].trim();
              const match = firstLine.match(/ffmpeg version\s+([^\s]+)/i);
              this.state.tools.ffmpeg.version = match ? match[1] : firstLine;
            }
          })
          .catch(() => {})
      );
    }

    await Promise.allSettled(tasks);
    this.versionsLoaded = true;
    this.broadcastState();
  }

  public async checkUpdates(target: 'all' | ToolId = 'all'): Promise<UpdatesState> {
    const now = Date.now();
    if (target === 'all' && now - this.lastManualCheckTime < 2500 && !this.isFixture) {
      return this.getState();
    }
    if (target === 'all') {
      this.lastManualCheckTime = now;
    }

    if (this.isFixture) {
      return this.getState();
    }

    // Always read the REAL installed versions before comparing against GitHub!
    await this.ensureRealVersionsLoaded();

    if (target === 'all') {
      this.state.isCheckingAll = true;
      this.state.tools.youcut.status = 'checking';
      this.state.tools.ytdlp.status = 'checking';
      this.state.tools.ffmpeg.status = 'checking';
      this.broadcastState();

      await Promise.allSettled([
        this.checkYouCutUpdate(),
        this.checkYtDlpUpdate(),
        this.checkFfmpegUpdate()
      ]);

      this.state.isCheckingAll = false;
      this.state.lastCheckedAt = 'today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      settingsManager.patchSettings({
        updates: { lastCheckedAt: this.state.lastCheckedAt }
      });
      this.broadcastState();
    } else if (target === 'youcut') {
      this.state.tools.youcut.status = 'checking';
      this.broadcastState();
      await this.checkYouCutUpdate();
    } else if (target === 'ytdlp') {
      this.state.tools.ytdlp.status = 'checking';
      this.broadcastState();
      await this.checkYtDlpUpdate();
    } else if (target === 'ffmpeg') {
      this.state.tools.ffmpeg.status = 'checking';
      this.broadcastState();
      await this.checkFfmpegUpdate();
    }

    return this.getState();
  }

  public evaluateYouCutRelease(
    data: any,
    currentVersion: string
  ): {
    status: 'available' | 'upToDate';
    targetVersion: string;
    downloadUrl: string;
    releaseUrl: string;
    expectedSha256: string;
    expectedSizeBytes: number;
    releaseNotes: string;
    newBuildDate: string;
    newBuildSize: string;
  } {
    const rawTag = (data?.tag_name || '').trim();
    const latestTag = rawTag.replace(/^v/i, '');
    if (latestTag && this.isNewerSemver(latestTag, currentVersion)) {
      const exeAsset = Array.isArray(data?.assets)
        ? data.assets.find((a: any) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.exe'))
        : null;
      const releaseUrl =
        data?.html_url || `https://github.com/Ady1107/YouCut-2.0/releases/tag/${rawTag}`;
      const rawDigest = typeof exeAsset?.digest === 'string' ? exeAsset.digest.trim() : '';
      const expectedSha256 = rawDigest.toLowerCase().startsWith('sha256:')
        ? rawDigest.slice(7).trim().toLowerCase()
        : '';
      return {
        status: 'available',
        targetVersion: `v${latestTag}`,
        downloadUrl: exeAsset?.browser_download_url || releaseUrl,
        releaseUrl,
        expectedSha256,
        expectedSizeBytes: typeof exeAsset?.size === 'number' && exeAsset.size > 0 ? exeAsset.size : 0,
        releaseNotes: typeof data?.body === 'string' ? data.body : '',
        newBuildDate: typeof data?.published_at === 'string' ? data.published_at.slice(0, 10) : '',
        newBuildSize: exeAsset?.size ? `${Math.round(exeAsset.size / 1_000_000)} MB` : ''
      };
    }
    return {
      status: 'upToDate',
      targetVersion: '',
      downloadUrl: '',
      releaseUrl: '',
      expectedSha256: '',
      expectedSizeBytes: 0,
      releaseNotes: '',
      newBuildDate: '',
      newBuildSize: ''
    };
  }

  public async verifyDownloadedInstaller(
    filePath: string,
    expectedSizeBytes = 0,
    expectedSha256 = ''
  ): Promise<{ ok: true; sha256: string; sizeBytes: number } | { ok: false; error: string }> {
    try {
      if (!fs.existsSync(filePath)) {
        return { ok: false, error: 'Downloaded installer file is missing' };
      }
      const stat = fs.statSync(filePath);
      if (stat.size <= 0) {
        return { ok: false, error: 'Downloaded installer is empty' };
      }
      if (expectedSizeBytes > 0 && stat.size !== expectedSizeBytes) {
        return {
          ok: false,
          error: `Incomplete download (${stat.size} of ${expectedSizeBytes} bytes)`
        };
      }

      // Check Windows PE header ('MZ')
      const fd = fs.openSync(filePath, 'r');
      const header = Buffer.alloc(2);
      try {
        fs.readSync(fd, header, 0, 2, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (header[0] !== 0x4d || header[1] !== 0x5a) {
        return { ok: false, error: 'Downloaded file is not a valid Windows installer' };
      }

      const sha256 = await new Promise<string>((resolveHash, rejectHash) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('end', () => resolveHash(hash.digest('hex').toLowerCase()));
        stream.on('error', rejectHash);
      });

      const cleanExpected = (expectedSha256 || '').trim().toLowerCase();
      if (cleanExpected && sha256 !== cleanExpected) {
        return { ok: false, error: 'Installer integrity check failed (SHA-256 mismatch)' };
      }

      return { ok: true, sha256, sizeBytes: stat.size };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Failed to verify installer' };
    }
  }

  public buildDetachedPsLaunchCommand(scriptPath: string): string {
    const esc = (p: string) => p.replace(/'/g, "''");
    return `Start-Process -FilePath 'powershell.exe' -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + '${esc(scriptPath)}' + '"') -WindowStyle Hidden`;
  }

  public buildSelfUpdateScript(
    parentPid: number,
    installerPath: string,
    relaunchExePath: string,
    logPath: string
  ): string {
    const esc = (p: string) => p.replace(/'/g, "''");
    const lines = [
      "$ErrorActionPreference = 'Continue'",
      `$parentPid = ${parentPid}`,
      `$installer = '${esc(installerPath)}'`,
      `$appExe = '${esc(relaunchExePath)}'`,
      `$log = '${esc(logPath)}'`,
      '$exitCode = 1',
      '$logDir = Split-Path -Parent $log',
      'if ($logDir -and -not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }'
    ];
    if (parentPid > 0) {
      lines.push(
        "Add-Content -Path $log -Value \"[$(Get-Date -Format o)] Waiting for PID $parentPid to exit...\" -Encoding UTF8",
        "for ($i = 0; $i -lt 40; $i++) {",
        "  if (-not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { break }",
        "  Start-Sleep -Milliseconds 500",
        "}",
        "for ($i = 0; $i -lt 30; $i++) {",
        "  $procs = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $appExe })",
        "  if ($procs.Count -eq 0) { break }",
        "  Start-Sleep -Milliseconds 500",
        "}",
        "Start-Sleep -Milliseconds 800"
      );
    } else {
      lines.push(
        "Add-Content -Path $log -Value \"[$(Get-Date -Format o)] Installing update from dev mode (no parent wait)...\" -Encoding UTF8"
      );
    }
    lines.push(
      "try {",
      "  Add-Content -Path $log -Value \"[$(Get-Date -Format o)] Launching silent installer: $installer\" -Encoding UTF8",
      "  $p = Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru",
      "  $exitCode = $p.ExitCode",
      "  Add-Content -Path $log -Value \"[$(Get-Date -Format o)] Installer exit code: $exitCode\" -Encoding UTF8",
      "  if ($exitCode -eq 0) {",
      "    Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue",
      "  }",
      "} catch {",
      "  Add-Content -Path $log -Value \"[$(Get-Date -Format o)] Installer launch error: $($_.Exception.Message)\" -Encoding UTF8",
      "} finally {",
      "  if ($exitCode -eq 0 -and (Test-Path -LiteralPath $appExe)) {",
      "    Start-Process -FilePath $appExe | Out-Null",
      "  }",
      "}",
      'exit $exitCode'
    );
    return lines.join('\r\n');
  }

  private async checkYouCutUpdate(): Promise<void> {
    const checkedLabel = 'Checked today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    try {
      const res = await fetch('https://api.github.com/repos/Ady1107/YouCut-2.0/releases/latest', {
        headers: {
          'User-Agent': 'YouCut-2.0-App',
          Accept: 'application/vnd.github+json'
        },
        signal: AbortSignal.timeout(10000)
      });
      if (res.status === 404) {
        // No published release yet: never show a fake update
        this.state.tools.youcut.status = 'upToDate';
        this.state.tools.youcut.targetVersion = '';
        this.state.tools.youcut.downloadUrl = '';
        this.state.tools.youcut.releaseNotes = '';
        this.state.tools.youcut.newBuildDate = '';
        this.state.tools.youcut.newBuildSize = '';
        this.state.tools.youcut.checkedAt = `No release published · ${checkedLabel}`;
        this.broadcastState();
        return;
      }
      if (!res.ok) {
        this.state.tools.youcut.status = 'upToDate';
        this.state.tools.youcut.targetVersion = '';
        this.state.tools.youcut.downloadUrl = '';
        this.state.tools.youcut.releaseNotes = '';
        this.state.tools.youcut.newBuildDate = '';
        this.state.tools.youcut.newBuildSize = '';
        this.state.tools.youcut.checkedAt = `GitHub HTTP ${res.status} · ${checkedLabel}`;
        this.broadcastState();
        return;
      }
      const data: any = await res.json();
      const currentVersion = app?.getVersion ? app.getVersion() : '2.0.0';
      const evaluated = this.evaluateYouCutRelease(data, currentVersion);

      this.state.tools.youcut.status = evaluated.status;
      this.state.tools.youcut.targetVersion = evaluated.targetVersion;
      this.state.tools.youcut.downloadUrl = evaluated.downloadUrl;
      this.state.tools.youcut.releaseUrl = evaluated.releaseUrl;
      this.state.tools.youcut.expectedSha256 = evaluated.expectedSha256;
      this.state.tools.youcut.expectedSizeBytes = evaluated.expectedSizeBytes;
      this.state.tools.youcut.releaseNotes = evaluated.releaseNotes;
      this.state.tools.youcut.newBuildDate = evaluated.newBuildDate;
      this.state.tools.youcut.newBuildSize = evaluated.newBuildSize;
      this.state.tools.youcut.checkedAt = checkedLabel;
    } catch {
      this.state.tools.youcut.status = 'upToDate';
      this.state.tools.youcut.targetVersion = '';
      this.state.tools.youcut.downloadUrl = '';
      this.state.tools.youcut.releaseNotes = '';
      this.state.tools.youcut.newBuildDate = '';
      this.state.tools.youcut.newBuildSize = '';
      this.state.tools.youcut.checkedAt = `Could not reach GitHub · ${checkedLabel}`;
    }
    this.broadcastState();
  }

  private async checkYtDlpUpdate(): Promise<void> {
    try {
      await this.ensureRealVersionsLoaded();
      const res = await fetch('https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest', {
        headers: { 'User-Agent': 'YouCut-2.0-App' }
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data: any = await res.json();
      const latestTag = (data.tag_name || '').replace(/^v/, '').trim();
      const currentVer = (this.state.tools.ytdlp.version || '').trim();

      const hasRealInstalled = /^\d{4}\.\d{1,2}\.\d{1,2}/.test(currentVer);
      if (hasRealInstalled && latestTag && this.compareYtDlpVersions(latestTag, currentVer) > 0) {
        this.state.tools.ytdlp.status = 'available';
        this.state.tools.ytdlp.targetVersion = `v${latestTag}`;
        this.state.tools.ytdlp.downloadUrl = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';
      } else {
        this.state.tools.ytdlp.status = 'upToDate';
        this.state.tools.ytdlp.targetVersion = '';
        this.state.tools.ytdlp.downloadUrl = '';
      }
      this.state.tools.ytdlp.checkedAt = 'Download engine · checked today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      this.state.tools.ytdlp.status = 'upToDate';
      this.state.tools.ytdlp.targetVersion = '';
      this.state.tools.ytdlp.downloadUrl = '';
      this.state.tools.ytdlp.checkedAt = 'Download engine · checked today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    this.broadcastState();
  }

  public shouldFlagFfmpegUpdate(
    installedVersion: string,
    remoteTag: string,
    publishedDate: string,
    installedMtimeMs: number,
    lastInstalledBuildDate: string,
    lastUpdatedMs: number,
    nowMs = Date.now()
  ): boolean {
    const cleanRemoteTag = (remoteTag || '').replace(/^v/i, '').trim();
    const cleanInstalled = (installedVersion || '').trim();

    // 1. Release builds (e.g. "9.1" vs "9.1-essentials_build-www.gyan.dev")
    const remoteSemver = cleanRemoteTag.match(/^(\d+(?:\.\d+)+)/)?.[1];
    const installedSemver = cleanInstalled.match(/^(\d+(?:\.\d+)+)/)?.[1];
    if (remoteSemver && installedSemver) {
      return this.compareYtDlpVersions(remoteSemver, installedSemver) > 0;
    }

    // 2. Nightly / git builds: compare build date with 14-day threshold (Spec Section 8)
    if (lastInstalledBuildDate && publishedDate && lastInstalledBuildDate === publishedDate) {
      return false;
    }
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
    if (lastUpdatedMs > 0 && nowMs - lastUpdatedMs < fourteenDaysMs) {
      return false;
    }
    const publishedTimestamp = publishedDate ? new Date(publishedDate).getTime() : 0;
    if (publishedTimestamp > 0 && installedMtimeMs > 0) {
      return publishedTimestamp - installedMtimeMs >= fourteenDaysMs;
    }
    return false;
  }

  private async checkFfmpegUpdate(): Promise<void> {
    try {
      await this.ensureRealVersionsLoaded();
      const res = await fetch('https://api.github.com/repos/GyanD/codexffmpeg/releases/latest', {
        headers: { 'User-Agent': 'YouCut-2.0-App' }
      });
      if (res.ok) {
        const data: any = await res.json();
        const remoteTag = (data.tag_name || '').trim();
        const publishedDate = data.published_at ? data.published_at.slice(0, 10) : '';
        const asset = Array.isArray(data.assets)
          ? data.assets.find((a: any) => a.name && a.name.includes('essentials_build.zip'))
          : null;

        const ffmpegPath = getBinaryPath('ffmpeg');
        let installedMtime = 0;
        if (fs.existsSync(ffmpegPath)) {
          try {
            installedMtime = fs.statSync(ffmpegPath).mtimeMs;
          } catch {}
        }

        const settings = settingsManager.getSettings();
        const lastInstalledDate = (settings.updates as any)?.ffmpegInstalledBuildDate || '';
        const lastUpdateTimestamp = (settings.updates as any)?.ffmpegLastUpdated || 0;

        const updateAvailable = this.shouldFlagFfmpegUpdate(
          this.state.tools.ffmpeg.version,
          remoteTag,
          publishedDate,
          installedMtime,
          lastInstalledDate,
          lastUpdateTimestamp
        );

        if (updateAvailable) {
          this.state.tools.ffmpeg.status = 'available';
          this.state.tools.ffmpeg.targetVersion = remoteTag ? `v${remoteTag.replace(/^v/i, '')}` : '';
          this.state.tools.ffmpeg.newBuildDate = publishedDate || 'Recent build';
          this.state.tools.ffmpeg.downloadUrl = asset?.browser_download_url || 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';
          this.state.tools.ffmpeg.newBuildSize = asset?.size
            ? `${Math.round(asset.size / 1_000_000)} MB`
            : '';
        } else {
          this.state.tools.ffmpeg.status = 'upToDate';
          this.state.tools.ffmpeg.targetVersion = '';
          this.state.tools.ffmpeg.newBuildDate = '';
          this.state.tools.ffmpeg.newBuildSize = '';
          this.state.tools.ffmpeg.downloadUrl = '';
        }

        this.state.tools.ffmpeg.checkedAt = 'Video tools · checked today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      } else {
        this.state.tools.ffmpeg.status = 'upToDate';
        this.state.tools.ffmpeg.targetVersion = '';
        this.state.tools.ffmpeg.newBuildDate = '';
        this.state.tools.ffmpeg.newBuildSize = '';
        this.state.tools.ffmpeg.downloadUrl = '';
        this.state.tools.ffmpeg.checkedAt = 'Video tools · checked today';
      }
    } catch {
      this.state.tools.ffmpeg.status = 'upToDate';
      this.state.tools.ffmpeg.targetVersion = '';
      this.state.tools.ffmpeg.newBuildDate = '';
      this.state.tools.ffmpeg.newBuildSize = '';
      this.state.tools.ffmpeg.downloadUrl = '';
      this.state.tools.ffmpeg.checkedAt = 'Video tools · checked today';
    }
    this.broadcastState();
  }

  private async streamDownloadToFile(
    url: string,
    destPath: string,
    abortSignal: AbortSignal,
    onProgress: (percent: number, speedStr: string) => void
  ): Promise<void> {
    const res = await fetch(url, {
      signal: abortSignal,
      headers: { 'User-Agent': 'YouCut-2.0-App' },
      redirect: 'follow'
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }

    const totalBytes = parseInt(res.headers.get('content-length') || '0', 10);
    let downloadedBytes = 0;
    let lastTime = Date.now();
    let lastBytes = 0;

    const fileStream = fs.createWriteStream(destPath);

    if (!res.body) {
      throw new Error('Response body is null');
    }

    const reader = res.body.getReader();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          if (!fileStream.write(Buffer.from(value))) {
            await new Promise<void>((resolveDrain) => fileStream.once('drain', resolveDrain));
          }
          downloadedBytes += value.length;

          const now = Date.now();
          if (now - lastTime >= 250) {
            const timeDiff = (now - lastTime) / 1000;
            const byteDiff = downloadedBytes - lastBytes;
            const bytesPerSec = timeDiff > 0 ? byteDiff / timeDiff : 0;
            const mbps = (bytesPerSec / (1024 * 1024)).toFixed(1);
            const speedStr = `${mbps} MB/s`;

            const pct = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 50;
            onProgress(pct, speedStr);

            lastTime = now;
            lastBytes = downloadedBytes;
          }
        }
      }
    } finally {
      await new Promise<void>((resolve, reject) => {
        fileStream.on('finish', () => resolve());
        fileStream.on('error', (e) => reject(e));
        fileStream.end();
      });
    }
  }

  /**
   * Safely swaps a downloaded binary into place with backup + pre/post execution
   * verification so Windows Smart App Control / policy blocks on unsigned updates
   * never leave the user with a broken binary.
   */
  public swapBinarySafely(
    tmpPath: string,
    finalPath: string,
    versionArgs: string[],
    verifyFn?: (exePath: string) => string
  ): { ok: true; version: string } | { ok: false; error: string } {
    const runVerify =
      verifyFn ||
      ((exePath: string) =>
        execFileSync(exePath, versionArgs, { encoding: 'utf-8', timeout: 10000, windowsHide: true }));

    const formatPolicyError = (e: any): string => {
      const msg = String(e?.message || e || '');
      const code = String(e?.code || '');
      if (
        code === 'EACCES' ||
        code === 'EPERM' ||
        /4551|application control|blocked|policy|access is denied/i.test(msg)
      ) {
        return 'Update was blocked from running (Windows Smart App Control or security policy may block unsigned binaries). Kept your previous working version.';
      }
      return `Updated binary could not run (${msg || 'verification failed'}). Kept your previous working version.`;
    };

    try {
      const preOut = runVerify(tmpPath);
      if (!preOut || !preOut.trim()) {
        throw new Error('empty version output');
      }
    } catch (e: any) {
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
      return { ok: false, error: formatPolicyError(e) };
    }

    const bakPath = `${finalPath}.bak`;
    const hadPrevious = fs.existsSync(finalPath);
    try {
      if (hadPrevious) {
        fs.copyFileSync(finalPath, bakPath);
      }
      fs.copyFileSync(tmpPath, finalPath);
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}

      const postOut = runVerify(finalPath);
      if (!postOut || !postOut.trim()) {
        throw new Error('empty post-swap version output');
      }
      return { ok: true, version: postOut.trim() };
    } catch (e: any) {
      // Restore previous working binary automatically
      if (hadPrevious && fs.existsSync(bakPath)) {
        try {
          fs.copyFileSync(bakPath, finalPath);
        } catch {}
      }
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
      return { ok: false, error: formatPolicyError(e) };
    }
  }

  public async applyUpdate(tool: ToolId): Promise<void> {
    if (this.isFixture) {
      return;
    }

    if (tool === 'youcut') {
      const releaseUrl =
        this.state.tools.youcut.releaseUrl || 'https://github.com/Ady1107/YouCut-2.0/releases/latest';
      const downloadUrl = this.state.tools.youcut.downloadUrl || '';
      const isDirectExe = downloadUrl.toLowerCase().endsWith('.exe');

      // Non-Windows platforms or releases missing a direct .exe asset fall back safely to the release page
      if (process.platform !== 'win32' || !isDirectExe) {
        shell.openExternal(releaseUrl);
        return;
      }

      const isPackaged = Boolean(app?.isPackaged);
      const installedExePath = path.join(
        process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
        'Programs',
        'YouCut',
        'YouCut.exe'
      );

      // Never terminate active downloads mid-transfer
      const queueItems = queueManager.getItems();
      if (queueItems.some((i) => i.status === 'downloading')) {
        this.state.tools.youcut.status = 'waitingForIdle';
        this.broadcastState();
        return;
      }

      const updateDir = path.join(os.tmpdir(), 'YouCut-Update');
      if (!fs.existsSync(updateDir)) {
        fs.mkdirSync(updateDir, { recursive: true });
      }
      const verTag = (this.state.tools.youcut.targetVersion || 'latest').replace(/[^a-zA-Z0-9._-]/g, '');
      const partPath = path.join(updateDir, `YouCut-Setup-${verTag}.exe.part`);
      const finalInstallerPath = path.join(updateDir, `YouCut-Setup-${verTag}.exe`);
      const scriptPath = path.join(updateDir, 'apply-update.ps1');
      const logPath = path.join(getYouCutHome(), 'update.log');

      const ac = new AbortController();
      this.abortControllers.set('youcut', ac);

      this.state.tools.youcut.status = 'downloading';
      this.state.tools.youcut.progress = 1;
      this.state.tools.youcut.speed = 'Connecting...';
      this.state.tools.youcut.errorMessage = '';
      this.broadcastState();

      try {
        await this.streamDownloadToFile(downloadUrl, partPath, ac.signal, (pct, speed) => {
          this.state.tools.youcut.progress = pct;
          this.state.tools.youcut.speed = speed;
          this.broadcastState();
        });

        if (ac.signal.aborted) {
          try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch {}
          return;
        }

        this.state.tools.youcut.status = 'installing';
        this.state.tools.youcut.progress = 100;
        this.state.tools.youcut.speed = 'Verifying...';
        this.broadcastState();

        const verification = await this.verifyDownloadedInstaller(
          partPath,
          this.state.tools.youcut.expectedSizeBytes || 0,
          this.state.tools.youcut.expectedSha256 || ''
        );
        if (!verification.ok) {
          try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch {}
          this.state.tools.youcut.status = 'error';
          this.state.tools.youcut.errorMessage = verification.error;
          this.state.tools.youcut.retryable = true;
          this.broadcastState();
          return;
        }

        try { if (fs.existsSync(finalInstallerPath)) fs.unlinkSync(finalInstallerPath); } catch {}
        fs.renameSync(partPath, finalInstallerPath);

        const script = this.buildSelfUpdateScript(
          isPackaged ? process.pid : 0,
          finalInstallerPath,
          isPackaged ? process.execPath : installedExePath,
          logPath
        );
        fs.writeFileSync(scriptPath, script, 'utf-8');

        if (isPackaged) {
          this.state.tools.youcut.speed = 'Launching installer...';
          this.broadcastState();

          // IMPORTANT: On Windows, Node's { detached: true, stdio: 'ignore' } with powershell.exe
          // exits silently without executing the script. Spawning a short-lived non-detached
          // launcher that calls Start-Process creates a truly independent hidden PowerShell
          // updater that survives app.quit() reliably, even with spaces/apostrophes in paths.
          const launchCmd = this.buildDetachedPsLaunchCommand(scriptPath);
          const launchErr = await new Promise<string | null>((resolveLaunch) => {
            let stderrText = '';
            let settled = false;
            const launcher = spawn(
              'powershell.exe',
              [
                '-NoProfile',
                '-NonInteractive',
                '-ExecutionPolicy',
                'Bypass',
                '-WindowStyle',
                'Hidden',
                '-Command',
                launchCmd
              ],
              { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }
            );
            launcher.stderr?.on('data', (chunk) => {
              if (stderrText.length < 1500) stderrText += chunk.toString('utf-8');
            });
            launcher.on('error', (err) => {
              if (!settled) {
                settled = true;
                resolveLaunch(err.message || 'Failed to launch updater helper');
              }
            });
            launcher.on('close', (code) => {
              if (!settled) {
                settled = true;
                if (code === 0) resolveLaunch(null);
                else resolveLaunch(stderrText.trim() || `Updater launcher exited with code ${code ?? 'unknown'}`);
              }
            });
          });

          if (launchErr) {
            this.state.tools.youcut.status = 'error';
            this.state.tools.youcut.errorMessage = launchErr;
            this.state.tools.youcut.retryable = true;
            this.broadcastState();
            return;
          }

          this.state.tools.youcut.speed = 'Restarting...';
          this.broadcastState();

          setTimeout(() => {
            app.quit();
          }, 600);
        } else {
          this.state.tools.youcut.speed = `Installing ${verTag}...`;
          this.broadcastState();

          const helper = spawn(
            'powershell.exe',
            ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath],
            { stdio: 'ignore', windowsHide: true }
          );
          helper.on('error', (spawnErr) => {
            this.state.tools.youcut.status = 'error';
            this.state.tools.youcut.errorMessage = spawnErr.message || 'Failed to launch installer helper';
            this.state.tools.youcut.retryable = true;
            this.broadcastState();
          });
          helper.on('close', (code) => {
            if (code === 0) {
              this.state.tools.youcut.status = 'upToDate';
              this.state.tools.youcut.progress = 100;
              this.state.tools.youcut.speed = '';
              this.state.tools.youcut.errorMessage = '';
              this.state.tools.youcut.retryable = false;
              this.state.tools.youcut.checkedAt = `Installed ${verTag} · launched desktop app`;
            } else {
              this.state.tools.youcut.status = 'error';
              this.state.tools.youcut.errorMessage = `Installer exited with code ${code ?? 'unknown'}. See update.log for details.`;
              this.state.tools.youcut.retryable = true;
            }
            this.broadcastState();
          });
        }
      } catch (err: any) {
        try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch {}
        if (err?.name === 'AbortError') return;
        this.state.tools.youcut.status = 'error';
        this.state.tools.youcut.errorMessage = err?.message || 'Update download failed';
        this.state.tools.youcut.retryable = true;
        this.broadcastState();
      } finally {
        this.abortControllers.delete('youcut');
      }
      return;
    }

    // Check if download queue is running
    const queueItems = queueManager.getItems();
    const isQueueBusy = queueItems.some((i) => i.status === 'downloading');
    if (isQueueBusy) {
      this.state.tools[tool].status = 'waitingForIdle';
      this.broadcastState();
      return;
    }

    const binDir = path.join(getYouCutHome(), 'bin');
    if (!fs.existsSync(binDir)) {
      fs.mkdirSync(binDir, { recursive: true });
    }

    const ac = new AbortController();
    this.abortControllers.set(tool, ac);

    if (tool === 'ytdlp') {
      const downloadUrl = this.state.tools.ytdlp.downloadUrl || 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';
      const tmpPath = path.join(binDir, 'yt-dlp.exe.download');
      const finalPath = path.join(binDir, 'yt-dlp.exe');

      this.state.tools.ytdlp.status = 'downloading';
      this.state.tools.ytdlp.progress = 5;
      this.state.tools.ytdlp.speed = 'Connecting...';
      this.broadcastState();

      try {
        await this.streamDownloadToFile(downloadUrl, tmpPath, ac.signal, (pct, speed) => {
          this.state.tools.ytdlp.progress = pct;
          this.state.tools.ytdlp.speed = speed;
          this.broadcastState();
        });

        this.state.tools.ytdlp.status = 'installing';
        this.state.tools.ytdlp.progress = 100;
        this.broadcastState();

        const swap = this.swapBinarySafely(tmpPath, finalPath, ['--version']);
        if (!swap.ok) {
          this.state.tools.ytdlp.status = 'error';
          this.state.tools.ytdlp.errorMessage = swap.error;
          this.state.tools.ytdlp.retryable = true;
          this.broadcastState();
          return;
        }

        this.state.tools.ytdlp.version = swap.version;
        this.state.tools.ytdlp.status = 'upToDate';
        this.state.tools.ytdlp.targetVersion = '';
        this.state.tools.ytdlp.downloadUrl = '';
        this.state.tools.ytdlp.progress = 100;
        this.state.tools.ytdlp.errorMessage = '';
        this.state.tools.ytdlp.checkedAt = 'Updated just now';
        settingsManager.patchSettings({
          updates: { ytdlpLastUpdated: Date.now() } as any
        });
        this.broadcastState();
      } catch (err: any) {
        if (err.name === 'AbortError') return;
        this.state.tools.ytdlp.status = 'error';
        this.state.tools.ytdlp.errorMessage = err.message || 'Download failed';
        this.state.tools.ytdlp.retryable = true;
        this.broadcastState();
      } finally {
        this.abortControllers.delete('ytdlp');
      }
    } else if (tool === 'ffmpeg') {
      const downloadUrl = this.state.tools.ffmpeg.downloadUrl || 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';
      const tmpZipPath = path.join(binDir, 'ffmpeg.zip.download');
      const extractDir = path.join(binDir, 'ffmpeg_extracted');

      this.state.tools.ffmpeg.status = 'downloading';
      this.state.tools.ffmpeg.progress = 5;
      this.state.tools.ffmpeg.speed = 'Connecting...';
      this.broadcastState();

      try {
        await this.streamDownloadToFile(downloadUrl, tmpZipPath, ac.signal, (pct, speed) => {
          this.state.tools.ffmpeg.progress = pct;
          this.state.tools.ffmpeg.speed = speed;
          this.broadcastState();
        });

        this.state.tools.ffmpeg.status = 'installing';
        this.state.tools.ffmpeg.progress = 100;
        this.broadcastState();

        if (fs.existsSync(extractDir)) {
          fs.rmSync(extractDir, { recursive: true, force: true });
        }
        fs.mkdirSync(extractDir, { recursive: true });

        // Extract with Windows built-in tar or PowerShell
        execFile('tar', ['-xf', tmpZipPath, '-C', extractDir], (tarErr) => {
          const finishInstallation = () => {
            const findFiles = (dir: string): { ffmpeg?: string; ffprobe?: string } => {
              let res: { ffmpeg?: string; ffprobe?: string } = {};
              if (!fs.existsSync(dir)) return res;
              const entries = fs.readdirSync(dir, { withFileTypes: true });
              for (const entry of entries) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                  const nested = findFiles(full);
                  if (nested.ffmpeg) res.ffmpeg = nested.ffmpeg;
                  if (nested.ffprobe) res.ffprobe = nested.ffprobe;
                } else {
                  if (entry.name.toLowerCase() === 'ffmpeg.exe') res.ffmpeg = full;
                  if (entry.name.toLowerCase() === 'ffprobe.exe') res.ffprobe = full;
                }
              }
              return res;
            };

            const found = findFiles(extractDir);
            if (found.ffmpeg && found.ffprobe) {
              const ffmpegDest = path.join(binDir, 'ffmpeg.exe');
              const ffprobeDest = path.join(binDir, 'ffprobe.exe');
              const ffmpegBak = `${ffmpegDest}.bak`;
              const ffprobeBak = `${ffprobeDest}.bak`;

              const ffmpegSwap = this.swapBinarySafely(found.ffmpeg, ffmpegDest, ['-version']);
              if (!ffmpegSwap.ok) {
                try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch {}
                try { if (fs.existsSync(tmpZipPath)) fs.unlinkSync(tmpZipPath); } catch {}
                this.state.tools.ffmpeg.status = 'error';
                this.state.tools.ffmpeg.errorMessage = ffmpegSwap.error;
                this.state.tools.ffmpeg.retryable = true;
                this.broadcastState();
                return;
              }

              const ffprobeSwap = this.swapBinarySafely(found.ffprobe, ffprobeDest, ['-version']);
              if (!ffprobeSwap.ok) {
                // Roll back ffmpeg too so the pair always matches
                if (fs.existsSync(ffmpegBak)) {
                  try { fs.copyFileSync(ffmpegBak, ffmpegDest); } catch {}
                }
                if (fs.existsSync(ffprobeBak)) {
                  try { fs.copyFileSync(ffprobeBak, ffprobeDest); } catch {}
                }
                try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch {}
                try { if (fs.existsSync(tmpZipPath)) fs.unlinkSync(tmpZipPath); } catch {}
                this.state.tools.ffmpeg.status = 'error';
                this.state.tools.ffmpeg.errorMessage = ffprobeSwap.error;
                this.state.tools.ffmpeg.retryable = true;
                this.broadcastState();
                return;
              }

              try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch {}
              try { if (fs.existsSync(tmpZipPath)) fs.unlinkSync(tmpZipPath); } catch {}

              const firstLine = ffmpegSwap.version.split(/\r?\n/)[0].trim();
              const match = firstLine.match(/ffmpeg version\s+([^\s]+)/i);
              const installedDate = this.state.tools.ffmpeg.newBuildDate || new Date().toISOString().slice(0, 10);
              this.state.tools.ffmpeg.version = match ? match[1] : 'Latest';
              this.state.tools.ffmpeg.status = 'upToDate';
              this.state.tools.ffmpeg.targetVersion = '';
              this.state.tools.ffmpeg.newBuildDate = '';
              this.state.tools.ffmpeg.newBuildSize = '';
              this.state.tools.ffmpeg.downloadUrl = '';
              this.state.tools.ffmpeg.errorMessage = '';
              this.state.tools.ffmpeg.checkedAt = 'Updated just now';
              settingsManager.patchSettings({
                updates: {
                  ffmpegInstalledBuildDate: installedDate,
                  ffmpegLastUpdated: Date.now()
                } as any
              });
              this.broadcastState();
            } else {
              this.state.tools.ffmpeg.status = 'error';
              this.state.tools.ffmpeg.errorMessage = 'Could not find ffmpeg.exe in extracted archive';
              this.broadcastState();
            }
          };

          if (tarErr) {
            // Fallback to PowerShell Expand-Archive
            const psCmd = `Expand-Archive -LiteralPath "${tmpZipPath}" -DestinationPath "${extractDir}" -Force`;
            execFile('powershell', ['-NoProfile', '-Command', psCmd], (psErr) => {
              if (psErr) {
                this.state.tools.ffmpeg.status = 'error';
                this.state.tools.ffmpeg.errorMessage = 'Extraction failed';
                this.broadcastState();
                return;
              }
              finishInstallation();
            });
          } else {
            finishInstallation();
          }
        });
      } catch (err: any) {
        if (err.name === 'AbortError') return;
        this.state.tools.ffmpeg.status = 'error';
        this.state.tools.ffmpeg.errorMessage = err.message || 'Download failed';
        this.state.tools.ffmpeg.retryable = true;
        this.broadcastState();
      } finally {
        this.abortControllers.delete('ffmpeg');
      }
    }
  }

  public cancelUpdate(tool: ToolId): void {
    if (this.abortControllers.has(tool)) {
      this.abortControllers.get(tool)?.abort();
      this.abortControllers.delete(tool);
    }
    this.state.tools[tool].status = 'available';
    this.state.tools[tool].progress = 0;
    this.state.tools[tool].speed = '';
    this.broadcastState();
  }

  public isNewerSemver(latest: string, current: string): boolean {
    const cleanLatest = (latest || '').replace(/^v/i, '').split('-')[0];
    const cleanCurrent = (current || '').replace(/^v/i, '').split('-')[0];
    const l = cleanLatest.split('.').map((n) => parseInt(n, 10) || 0);
    const c = cleanCurrent.split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((l[i] || 0) > (c[i] || 0)) return true;
      if ((l[i] || 0) < (c[i] || 0)) return false;
    }
    return false;
  }

  private compareYtDlpVersions(v1: string, v2: string): number {
    const p1 = v1.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
    const p2 = v2.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(p1.length, p2.length); i++) {
      const a = p1[i] || 0;
      const b = p2[i] || 0;
      if (a > b) return 1;
      if (a < b) return -1;
    }
    return 0;
  }
}

export const updatesManager = new UpdatesManager();
