import { app, BrowserWindow, shell, ipcMain, clipboard, session, dialog, nativeImage } from 'electron';
import { join, extname, resolve, sep } from 'path';
import http from 'http';
import fs from 'fs';
import { exec, execFile, execFileSync } from 'child_process';
import { APP_ID, getYouCutHome, getBinaryPath, getDefaultDownloadsDir, getAppIconPath, getThirdPartyNoticesPath, ensureBundledBinariesInUserHome } from './config/paths';
import { settingsManager } from './config/settings';
import { updatesManager, ToolId } from './config/updates';
import { queueManager } from './download/queue';
import { historyStore } from './download/history';
import { checkDiskSpaceForTarget } from './download/diskSpace';
import { detectPlaylistUrl, fetchPlaylistInfo } from './download/playlist';
import {
  isInstagramUrl,
  isInstagramReelUrl,
  extractInstagramShortcode,
  normalizeInstagramTitle,
  extractShortSideResolutions,
  pickInstagramPreviewUrl
} from '../shared/instagram';
import {
  isFacebookUrl,
  isFacebookReelUrl,
  extractFacebookVideoId,
  normalizeFacebookTitle,
  extractFacebookResolutions,
  pickFacebookPreviewUrl
} from '../shared/facebook';
import type { InstagramMediaInfo, FacebookMediaInfo } from '../shared/types';

const isDev = Boolean(!app?.isPackaged);

// Set userData to YOUCUT_HOME before anything else
const youcutHome = getYouCutHome();
try {
  app?.setPath?.('userData', youcutHome);
} catch (e) {
  console.warn('[Main] Failed to set userData path:', e);
}

// Set Windows AppUserModelId to match electron-builder appId for taskbar icon & notifications
try {
  app?.setAppUserModelId?.(APP_ID);
} catch (e) {
  console.warn('[Main] Failed to set AppUserModelId:', e);
}

// Seed bundled binaries into YOUCUT_HOME/bin on first run (never overwrites user-updated binaries)
if (!process.env.VITEST) {
  try {
    ensureBundledBinariesInUserHome();
  } catch (e) {
    console.warn('[Main] Failed to seed bundled binaries:', e);
  }
}

// Configure graphics rendering: disable hardware acceleration safely without breaking software rasterizer fallback
app?.commandLine?.appendSwitch('no-sandbox');
try {
  app?.disableHardwareAcceleration?.();
} catch (e) {
  console.warn('[Main] Failed to disable hardware acceleration:', e);
}

let mainWindow: BrowserWindow | null = null;
let rendererServer: http.Server | null = null;
let rendererServerUrl: string | null = null;
const activeChildPids = new Set<number>();

const RENDERER_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

const PREFERRED_RENDERER_PORT = 47821;

function startRendererServer(): Promise<string> {
  if (rendererServerUrl) return Promise.resolve(rendererServerUrl);
  const rootDir = resolve(join(__dirname, '../renderer'));

  const createServer = () =>
    http.createServer((req, res) => {
      try {
        const rawPath = decodeURIComponent((req.url || '/').split('?')[0]);
        const safeRel = rawPath === '/' ? 'index.html' : rawPath.replace(/^\/+/, '');
        let target = resolve(rootDir, safeRel);
        if (!target.startsWith(rootDir + sep) && target !== rootDir) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
          target = join(rootDir, 'index.html');
        }
        const mime = RENDERER_MIME[extname(target).toLowerCase()] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': mime });
        fs.createReadStream(target).pipe(res);
      } catch {
        res.writeHead(500);
        res.end('Internal Error');
      }
    });

  return new Promise((resolveUrl, rejectUrl) => {
    const server = createServer();
    server.once('error', (err: any) => {
      if (err?.code === 'EADDRINUSE') {
        const fallback = createServer();
        fallback.once('error', rejectUrl);
        fallback.listen(0, '127.0.0.1', () => {
          const addr = fallback.address();
          const port = typeof addr === 'object' && addr ? addr.port : 0;
          rendererServer = fallback;
          rendererServerUrl = `http://127.0.0.1:${port}/`;
          resolveUrl(rendererServerUrl);
        });
      } else {
        rejectUrl(err);
      }
    });
    server.listen(PREFERRED_RENDERER_PORT, '127.0.0.1', () => {
      rendererServer = server;
      rendererServerUrl = `http://127.0.0.1:${PREFERRED_RENDERER_PORT}/`;
      resolveUrl(rendererServerUrl);
    });
  });
}

function stopRendererServer() {
  if (rendererServer) {
    try { rendererServer.close(); } catch {}
    rendererServer = null;
    rendererServerUrl = null;
  }
}

// 1. Single-instance lock
const isTest =
  process.env.NODE_ENV === 'test' ||
  Boolean(process.env.PLAYWRIGHT_TEST) ||
  app.commandLine.hasSwitch('playwright-test') ||
  process.argv.includes('--playwright-test');

if (!isTest) {
  const gotTheLock = app.requestSingleInstanceLock();
  if (!gotTheLock) {
    console.log('[App] Another instance is already running. Focusing first window and quitting.');
    app.quit();
  } else {
    app.on('second-instance', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
      }
    });
  }
}

// Global process tree killer (Lesson 2)
export function killProcessTree(pid: number) {
  if (process.platform === 'win32') {
    exec(`taskkill /F /T /PID ${pid}`, (err) => {
      if (err) console.warn(`[ProcessTree] Kill PID ${pid} error:`, err.message);
    });
  } else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try { process.kill(pid, 'SIGKILL'); } catch { }
    }
  }
}

export function registerChildPid(pid: number) {
  activeChildPids.add(pid);
}

export function unregisterChildPid(pid: number) {
  activeChildPids.delete(pid);
}

function cleanupAllProcesses() {
  for (const pid of activeChildPids) {
    killProcessTree(pid);
  }
  activeChildPids.clear();
}

function createWindow(): void {
  const isFixture =
    process.env.YOUCUT_FIXTURE === 'settings-design' ||
    process.argv.includes('--fixture=settings-design');

  const initialTheme = (() => {
    try {
      return settingsManager.getSettings()?.appearance?.theme || 'dark';
    } catch {
      return 'dark';
    }
  })();

  const iconPath = getAppIconPath();
  const appIcon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : null;

  mainWindow = new BrowserWindow({
    width: isFixture ? 1440 : 1176,
    height: isFixture ? 1100 : 784,
    minWidth: 960,
    minHeight: 620,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: initialTheme === 'light' ? '#F5F6F9' : '#0B0C10',
    title: 'YouCut v2.0',
    icon: appIcon && !appIcon.isEmpty() ? appIcon : iconPath,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (appIcon && !appIcon.isEmpty()) {
    try {
      mainWindow.setIcon(appIcon);
    } catch {}
  }

  if (process.platform === 'win32' && typeof (mainWindow as any).setAppDetails === 'function') {
    try {
      (mainWindow as any).setAppDetails({
        appId: APP_ID,
        appIconPath: iconPath,
        appIconIndex: 0
      });
    } catch {}
  }

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show();
  });

  // Ensure a valid HTTP(S) Referer for YouTube iframe embeds (fixes Error 153)
  mainWindow.webContents.session.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*', 'https://*.youtube.com/*'] },
    (details, callback) => {
      const headers = { ...details.requestHeaders };
      const ref = headers['Referer'] || headers['referer'] || '';
      if (!ref || ref.startsWith('file://') || ref === 'null') {
        headers['Referer'] = rendererServerUrl || 'http://127.0.0.1/';
        delete headers['referer'];
      }
      callback({ requestHeaders: headers });
    }
  );

  // CSP allowing YouTube embeds, API, and video streaming
  mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self' 'unsafe-inline' 'unsafe-eval' http://localhost:* https: data: blob:; " +
          "script-src 'self' 'unsafe-inline' 'unsafe-eval' http://localhost:* https://www.youtube.com https://s.ytimg.com https://www.youtube-nocookie.com https://*.google.com https://*.gstatic.com; " +
          "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://*.youtube.com; " +
          "img-src 'self' data: https: blob: http://localhost:*; " +
          "media-src 'self' blob: data: https: http://localhost:*; " +
          "connect-src 'self' https: http://localhost:* wss://* ws://*; " +
          "font-src 'self' data: https:;"
        ]
      }
    });
  });

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url);
    return { action: 'deny' };
  });

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    startRendererServer()
      .then((url) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(url);
        }
      })
      .catch((err) => {
        console.warn('[Main] Loopback renderer server failed, falling back to loadFile:', err);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
        }
      });
  }

  mainWindow.on('closed', () => {
    cleanupAllProcesses();
    mainWindow = null;
  });
}

function broadcastHistoryUpdated() {
  const windows = BrowserWindow?.getAllWindows?.() || [];
  for (const win of windows) {
    if (!win.isDestroyed()) {
      win.webContents.send('history:updated');
    }
  }
}

// IPC Handlers - registered exactly once
if (ipcMain?.handle) {
ipcMain.handle('app:version', () => app?.getVersion ? app.getVersion() : '2.0.0');
ipcMain.handle('app:home', () => getYouCutHome());
ipcMain.handle('binaries:status', () => {
  return {
    ytdlp: fs.existsSync(getBinaryPath('yt-dlp')),
    ffmpeg: fs.existsSync(getBinaryPath('ffmpeg')),
    ffprobe: fs.existsSync(getBinaryPath('ffprobe'))
  };
});
ipcMain.handle('clipboard:read', () => {
  try {
    return clipboard.readText();
  } catch (err) {
    console.error('[Main] clipboard:read failed:', err);
    return '';
  }
});
ipcMain.handle('clipboard:write', (_event, text: string) => {
  try {
    clipboard.writeText(text || '');
    return true;
  } catch (err) {
    console.error('[Main] clipboard:write failed:', err);
    return false;
  }
});

// Queue IPC Handlers
ipcMain.handle('queue:add', (_event, item) => queueManager.addItem(item));
ipcMain.handle('queue:add-group', (_event, group, children) => queueManager.addGroup(group, children));
ipcMain.handle('queue:list', () => queueManager.getQueueStatePayload());
ipcMain.handle('queue:pause', (_event, id: string) => queueManager.pauseItem(id));
ipcMain.handle('queue:resume', (_event, id: string) => queueManager.resumeItem(id));
ipcMain.handle('queue:cancel', (_event, id: string) => queueManager.cancelItem(id));
ipcMain.handle('queue:retry-failed-group', (_event, groupId: string) => queueManager.retryFailedInGroup(groupId));
ipcMain.handle('queue:cancel-remaining-group', (_event, groupId: string) => queueManager.cancelRemainingInGroup(groupId));
ipcMain.handle('queue:retry', (_event, id: string) => queueManager.retry(id));
ipcMain.handle('queue:remove', (_event, id: string) => queueManager.remove(id));
ipcMain.handle('queue:reorder', (_event, order: string[]) => queueManager.reorder(order));
ipcMain.handle('queue:start-now', (_event, id: string) => queueManager.startNow(id));
ipcMain.handle('queue:pause-all', () => queueManager.pauseAll());
ipcMain.handle('queue:resume-all', () => queueManager.resumeAll());
ipcMain.handle('queue:resume-cooldown', () => queueManager.resumeCooldown());
ipcMain.handle('queue:clear-completed', () => queueManager.clearCompleted());
ipcMain.handle('queue:set-concurrency', (_event, n: number) => queueManager.setMaxConcurrency(n));
ipcMain.handle('queue:set-concurrent-fragments', (_event, n: number) => queueManager.setConcurrentFragments(n));

// Playlist IPC Handlers
ipcMain.handle('playlist:detect', (_event, url: string) => detectPlaylistUrl(url));
ipcMain.handle('playlist:fetch', (_event, url: string) => fetchPlaylistInfo(url));

// History IPC Handlers
ipcMain.handle('history:list', () => historyStore.getAllWithExistence());
ipcMain.handle('history:get-thumbnail', (_event, id: string, filePath: string) =>
  historyStore.getOrCreateVideoThumbnail(id, filePath)
);
ipcMain.handle('history:clear', () => historyStore.clear());
ipcMain.handle('history:remove', (_event, id: string) => historyStore.remove(id));
ipcMain.handle('history:remove-missing', () => {
  const removed = historyStore.removeMissing();
  if (removed > 0) broadcastHistoryUpdated();
  return removed;
});
ipcMain.handle('history:check-duplicate', (_event, url: string, format: string, isFullVideo: boolean, startSec?: number, endSec?: number) => {
  return historyStore.findDuplicate(url, format, isFullVideo, startSec, endSec);
});

// Shell System Handlers
ipcMain.handle('shell:open-folder', (_event, filePath: string) => {
  if (filePath && fs.existsSync(filePath)) {
    shell.showItemInFolder(filePath);
    return true;
  }
  historyStore.checkForExistenceChanges();
  broadcastHistoryUpdated();
  return false;
});
ipcMain.handle('shell:open-file', async (_event, filePath: string) => {
  if (filePath && fs.existsSync(filePath)) {
    await shell.openPath(filePath);
    return true;
  }
  historyStore.checkForExistenceChanges();
  broadcastHistoryUpdated();
  return false;
});
ipcMain.handle('shell:open-notices', async () => {
  const noticesPath = getThirdPartyNoticesPath();
  if (fs.existsSync(noticesPath)) {
    await shell.openPath(noticesPath);
    return true;
  }
  return false;
});

// Dialog and Downloads Handlers
ipcMain.handle('dialog:open-directory', async (_event, defaultPath?: string) => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: defaultPath || getDefaultDownloadsDir('YouTube')
  });
  if (!res.canceled && res.filePaths && res.filePaths.length > 0) {
    return res.filePaths[0];
  }
  return null;
});

ipcMain.handle('downloads:get-default', (_event, platform: string) => {
  const targetPlatform = platform || 'YouTube';
  if (process.env.YOUCUT_DOWNLOADS_DIR) {
    return getDefaultDownloadsDir(targetPlatform);
  }
  const settings = settingsManager.getSettings();
  if (settings.downloads?.lastFolderByPlatform?.[targetPlatform]) {
    return settings.downloads.lastFolderByPlatform[targetPlatform];
  }
  if (targetPlatform !== 'YouTube') {
    return getDefaultDownloadsDir(targetPlatform);
  }
  return settings.downloads?.defaultFolder || getDefaultDownloadsDir(targetPlatform);
});

ipcMain.handle('system:check-disk-space', (_event, targetDir: string, estimatedBytes?: number) =>
  checkDiskSpaceForTarget(targetDir || getDefaultDownloadsDir('YouTube'), estimatedBytes || 0)
);

// Settings IPC Handlers
ipcMain.handle('settings:get', () => settingsManager.getSettings());
ipcMain.handle('settings:patch', (_event, partial) => settingsManager.patchSettings(partial));

// Updates IPC Handlers
ipcMain.handle('updates:getState', () => updatesManager.getState());
ipcMain.handle('updates:check', (_event, tool: 'all' | ToolId) => updatesManager.checkUpdates(tool));
ipcMain.handle('updates:apply', (_event, tool: ToolId) => updatesManager.applyUpdate(tool));
ipcMain.handle('updates:cancel', (_event, tool: ToolId) => updatesManager.cancelUpdate(tool));

// Diagnostics Handler
function detectJsRuntime() {
  const denoPath = getBinaryPath('deno');
  if (fs.existsSync(denoPath)) {
    try {
      const out = execFileSync(denoPath, ['--version'], { encoding: 'utf-8', timeout: 4000 });
      const firstLine = (out.split(/[\r\n]+/)[0] || '').trim();
      const match = firstLine.match(/deno\s+([0-9.]+)/i);
      const version = match ? match[1] : firstLine || 'unknown';
      return { name: 'Deno', version, path: denoPath, label: `Deno ${version} (bundled)` };
    } catch {
      return { name: 'Deno', version: 'unknown', path: denoPath, label: 'Deno (bundled)' };
    }
  }
  console.warn('[JS Runtime] WARNING: No JavaScript runtime (Deno) found at:', denoPath);
  return { name: 'none', version: 'not found', path: 'not found', label: 'None (missing)' };
}

ipcMain.handle('diagnostics:get', () => {
  const settings = settingsManager.getSettings();
  const jsRuntime = detectJsRuntime();
  const updState = updatesManager.getState();
  const diagnostics = {
    app: 'YouCut v2.0',
    platform: process.platform,
    arch: process.arch,
    binaries: {
      ytdlp: updState.tools.ytdlp.version,
      ffmpeg: updState.tools.ffmpeg.version,
      ffprobe: updState.tools.ffmpeg.version,
      deno: jsRuntime.version,
      denoPath: jsRuntime.path
    },
    jsRuntime: jsRuntime.label,
    settings: {
      appearance: settings.appearance,
      downloads: {
        ...settings.downloads,
        defaultFolder: settings.downloads.defaultFolder ? '<redacted_path>' : ''
      },
      updates: settings.updates
    },
    timestamp: new Date().toISOString()
  };
  return JSON.stringify(diagnostics, null, 2);
});

function formatDuration(seconds: number): string {
  const s = Math.floor(seconds || 0);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

ipcMain.handle('youtube:fetch-info', async (_event, rawUrl: string) => {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('Please enter a valid video URL');
  }

  const cleanUrl = rawUrl.trim();
  const ytdlpPath = getBinaryPath('yt-dlp');

  if (!fs.existsSync(ytdlpPath)) {
    throw new Error('yt-dlp binary not found at ' + ytdlpPath);
  }

  return new Promise((resolve, reject) => {
    const denoPath = getBinaryPath('deno');
    const args = [
      '-4',
      '--socket-timeout',
      '15',
      '--dump-json',
      '--no-playlist',
      '--no-warnings'
    ];
    if (fs.existsSync(denoPath)) {
      args.push('--js-runtimes', `deno:${denoPath}`);
    }

    args.push(cleanUrl);

    execFile(
      ytdlpPath,
      args,
      { maxBuffer: 15 * 1024 * 1024, timeout: 60000 },
      (error, stdout, stderr) => {
        if (error) {
          console.error('[Main] fetch-info error:', error.message, stderr);
          if (error.killed || error.signal === 'SIGTERM') {
            reject(new Error('Fetching took longer than 60 seconds and timed out. Check your internet connection.'));
            return;
          }
          if (stderr.includes('Private video') || stderr.includes('Sign in')) {
            reject(new Error('This video is private or requires sign in.'));
          } else if (stderr.includes('Video unavailable') || stderr.includes('does not exist')) {
            reject(new Error('This video is unavailable or has been removed.'));
          } else if (stderr.includes('getaddrinfo') || stderr.includes('Failed to resolve')) {
            reject(new Error('Network error: Unable to connect to YouTube. Check your internet connection.'));
          } else {
            reject(new Error(stderr || error.message || 'Failed to fetch video information'));
          }
          return;
        }

        try {
          const data = JSON.parse(stdout);

          // Detect vertical format (Shorts)
          const isVertical =
            (data.width && data.height && data.height > data.width) ||
            cleanUrl.includes('/shorts/') ||
            (data.aspect_ratio && data.aspect_ratio < 1);

          // Extract available unique video heights
          const formatHeights = (data.formats || [])
            .map((f: any) => f.height)
            .filter((h: any) => typeof h === 'number' && h > 0);
          const uniqueHeights = Array.from(new Set(formatHeights)).sort((a: any, b: any) => b - a) as number[];
          const availableResolutions = uniqueHeights.map((h) => `${h}p`);

          const info = {
            id: data.id,
            title: data.title || 'Untitled Video',
            duration: data.duration || 0,
            durationFormatted: formatDuration(data.duration || 0),
            uploader: data.uploader || data.channel || 'Unknown Channel',
            thumbnail:
              data.thumbnail ||
              (data.thumbnails && data.thumbnails.length > 0
                ? data.thumbnails[data.thumbnails.length - 1].url
                : ''),
            webpageUrl: data.webpage_url || cleanUrl,
            viewCount: data.view_count || 0,
            uploadDate: data.upload_date || '',
            isVertical,
            isPlaylist: cleanUrl.includes('list='),
            availableResolutions: availableResolutions.length > 0 ? availableResolutions : ['1080p', '720p', '480p'],
            chapters: data.chapters || []
          };
          resolve(info);
        } catch (e: any) {
          reject(new Error('Failed to parse video info from yt-dlp'));
        }
      }
    );
  });
});

ipcMain.handle('instagram:fetch-info', async (_event, rawUrl: string): Promise<InstagramMediaInfo> => {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('Please enter a valid Instagram Reel or post URL');
  }

  const cleanUrl = rawUrl.trim();
  if (!isInstagramUrl(cleanUrl)) {
    throw new Error('Please enter a valid Instagram link (instagram.com/reel/... or /p/...)');
  }

  const ytdlpPath = getBinaryPath('yt-dlp');
  if (!fs.existsSync(ytdlpPath)) {
    throw new Error('yt-dlp binary not found at ' + ytdlpPath);
  }

  return new Promise((resolveInfo, rejectInfo) => {
    const denoPath = getBinaryPath('deno');
    const args = [
      '-4',
      '--socket-timeout',
      '15',
      '--dump-json',
      '--no-playlist',
      '--no-warnings'
    ];
    if (fs.existsSync(denoPath)) {
      args.push('--js-runtimes', `deno:${denoPath}`);
    }

    args.push(cleanUrl);

    execFile(
      ytdlpPath,
      args,
      {
        maxBuffer: 15 * 1024 * 1024,
        timeout: 60000,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
      },
      (error, stdout, stderr) => {
        if (error) {
          console.error('[Main] instagram:fetch-info error:', error.message, stderr);
          const lower = (stderr || error.message || '').toLowerCase();
          if (error.killed || error.signal === 'SIGTERM') {
            rejectInfo(new Error('Fetching took longer than 60 seconds and timed out. Check your internet connection.'));
            return;
          }
          if (
            lower.includes('login required') ||
            lower.includes('empty media response') ||
            lower.includes('sign in')
          ) {
            rejectInfo(
              new Error('This Instagram Reel requires login or is private. Only public Reels are supported.')
            );
          } else if (lower.includes('private')) {
            rejectInfo(new Error('This Instagram account or Reel is private.'));
          } else if (lower.includes('rate-limit') || lower.includes('429') || lower.includes('too many requests')) {
            rejectInfo(new Error('Instagram temporarily rate-limited requests (HTTP 429). Please wait a few minutes and retry.'));
          } else if (lower.includes('does not exist') || lower.includes('unavailable') || lower.includes('404')) {
            rejectInfo(new Error('This Instagram Reel is unavailable or has been removed.'));
          } else if (lower.includes('getaddrinfo') || lower.includes('failed to resolve')) {
            rejectInfo(new Error('Network error: Unable to connect to Instagram. Check your internet connection.'));
          } else {
            rejectInfo(new Error((stderr || error.message || 'Failed to fetch Instagram Reel').trim()));
          }
          return;
        }

        try {
          const jsonLine = stdout.split(/\r?\n/).find((l) => l.trim().startsWith('{')) || stdout;
          const data = JSON.parse(jsonLine);

          const shortcode = data.id || extractInstagramShortcode(cleanUrl) || 'reel';
          const rawUploader = data.uploader || data.channel || data.uploader_id || 'Instagram creator';
          const rawHandle = data.uploader_id || (typeof data.channel === 'string' && !data.channel.includes(' ') ? data.channel : '');
          const { resolutions, sizeByResolution } = extractShortSideResolutions(
            data.formats,
            data.width,
            data.height
          );
          const isVertical = Boolean(
            (data.width && data.height && data.height >= data.width) ||
            isInstagramReelUrl(cleanUrl) ||
            (data.aspect_ratio && data.aspect_ratio < 1)
          );
          const thumbnail =
            data.thumbnail ||
            (Array.isArray(data.thumbnails) && data.thumbnails.length > 0
              ? data.thumbnails[data.thumbnails.length - 1].url
              : '');

          const info: InstagramMediaInfo = {
            id: String(shortcode),
            title: normalizeInstagramTitle(data.title, data.description, rawUploader, String(shortcode)),
            caption: typeof data.description === 'string' ? data.description.trim() : undefined,
            duration: Number(data.duration || 0),
            durationFormatted: formatDuration(Number(data.duration || 0)),
            uploader: String(rawUploader),
            uploaderHandle: rawHandle ? String(rawHandle).replace(/^@/, '') : undefined,
            thumbnail: String(thumbnail || ''),
            previewUrl: pickInstagramPreviewUrl(data),
            webpageUrl: data.webpage_url || cleanUrl,
            viewCount: typeof data.view_count === 'number' ? data.view_count : undefined,
            likeCount: typeof data.like_count === 'number' ? data.like_count : undefined,
            uploadDate: data.upload_date || undefined,
            width: typeof data.width === 'number' ? data.width : undefined,
            height: typeof data.height === 'number' ? data.height : undefined,
            isVertical,
            isReel: isInstagramReelUrl(cleanUrl) || isVertical,
            availableResolutions: resolutions,
            sizeByResolution
          };
          resolveInfo(info);
        } catch {
          rejectInfo(new Error('Failed to parse Instagram Reel details from yt-dlp'));
        }
      }
    );
  });
});

ipcMain.handle('facebook:fetch-info', async (_event, rawUrl: string): Promise<FacebookMediaInfo> => {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('Please enter a valid Facebook video or Reel URL');
  }

  const cleanUrl = rawUrl.trim();
  if (!isFacebookUrl(cleanUrl)) {
    throw new Error('Please enter a valid Facebook link (facebook.com/watch, /reel/, /videos/, or fb.watch)');
  }

  const ytdlpPath = getBinaryPath('yt-dlp');
  if (!fs.existsSync(ytdlpPath)) {
    throw new Error('yt-dlp binary not found at ' + ytdlpPath);
  }

  return new Promise((resolveInfo, rejectInfo) => {
    const denoPath = getBinaryPath('deno');
    const args = [
      '-4',
      '--socket-timeout',
      '15',
      '--dump-json',
      '--no-playlist',
      '--no-warnings'
    ];
    if (fs.existsSync(denoPath)) {
      args.push('--js-runtimes', `deno:${denoPath}`);
    }

    args.push(cleanUrl);

    execFile(
      ytdlpPath,
      args,
      {
        maxBuffer: 15 * 1024 * 1024,
        timeout: 60000,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
      },
      (error, stdout, stderr) => {
        if (error) {
          console.error('[Main] facebook:fetch-info error:', error.message, stderr);
          const lower = (stderr || error.message || '').toLowerCase();
          if (error.killed || error.signal === 'SIGTERM') {
            rejectInfo(new Error('Fetching took longer than 60 seconds and timed out. Check your internet connection.'));
            return;
          }
          if (
            lower.includes('login required') ||
            lower.includes('must log in') ||
            lower.includes('registered users') ||
            lower.includes('sign in')
          ) {
            rejectInfo(
              new Error('This Facebook video requires login or is private. Only public videos and Reels are supported.')
            );
          } else if (lower.includes('private')) {
            rejectInfo(new Error('This Facebook video or Reel is private.'));
          } else if (lower.includes('rate-limit') || lower.includes('429') || lower.includes('too many requests')) {
            rejectInfo(new Error('Facebook temporarily rate-limited requests (HTTP 429). Please wait a few minutes and retry.'));
          } else if (
            lower.includes('cannot parse data') ||
            lower.includes('unsupported url')
          ) {
            rejectInfo(new Error('Could not parse this Facebook link. Make sure it points to a public video or Reel.'));
          } else if (lower.includes('does not exist') || lower.includes('unavailable') || lower.includes('404')) {
            rejectInfo(new Error('This Facebook video is unavailable or has been removed.'));
          } else if (lower.includes('getaddrinfo') || lower.includes('failed to resolve')) {
            rejectInfo(new Error('Network error: Unable to connect to Facebook. Check your internet connection.'));
          } else {
            rejectInfo(new Error((stderr || error.message || 'Failed to fetch Facebook video').trim()));
          }
          return;
        }

        try {
          const jsonLine = stdout.split(/\r?\n/).find((l) => l.trim().startsWith('{')) || stdout;
          const data = JSON.parse(jsonLine);

          const videoId = data.id || extractFacebookVideoId(cleanUrl) || 'video';
          const rawUploader = data.uploader || data.channel || 'Facebook creator';
          const { resolutions, sizeByResolution } = extractFacebookResolutions(
            data.formats,
            data.width,
            data.height
          );
          const isVertical = Boolean(
            (data.width && data.height && data.height > data.width) ||
            isFacebookReelUrl(cleanUrl) ||
            (data.aspect_ratio && data.aspect_ratio < 1)
          );
          const thumbnail =
            data.thumbnail ||
            (Array.isArray(data.thumbnails) && data.thumbnails.length > 0
              ? data.thumbnails[data.thumbnails.length - 1].url
              : '');

          const info: FacebookMediaInfo = {
            id: String(videoId),
            title: normalizeFacebookTitle(data.title, data.description, rawUploader, String(videoId)),
            caption: typeof data.description === 'string' ? data.description.trim() : undefined,
            duration: Number(data.duration || 0),
            durationFormatted: formatDuration(Number(data.duration || 0)),
            uploader: String(rawUploader),
            thumbnail: String(thumbnail || ''),
            previewUrl: pickFacebookPreviewUrl(data),
            webpageUrl: data.webpage_url || cleanUrl,
            viewCount: typeof data.view_count === 'number' ? data.view_count : undefined,
            likeCount: typeof data.like_count === 'number' ? data.like_count : undefined,
            uploadDate: data.upload_date || undefined,
            width: typeof data.width === 'number' ? data.width : undefined,
            height: typeof data.height === 'number' ? data.height : undefined,
            isVertical,
            isReel: isFacebookReelUrl(cleanUrl) || isVertical,
            availableResolutions: resolutions,
            sizeByResolution
          };
          resolveInfo(info);
        } catch {
          rejectInfo(new Error('Failed to parse Facebook video details from yt-dlp'));
        }
      }
    );
  });
});
}

if (app?.whenReady) {
app.whenReady().then(() => {
  // Grant clipboard and media permissions for the app session
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'clipboard-read' || permission === 'clipboard-sanitized-write') {
      callback(true);
      return;
    }
    callback(true);
  });

  createWindow();

  // Watch History download folders in real time for deleted/moved/restored files
  if (!process.env.VITEST) {
    historyStore.startWatching(() => {
      broadcastHistoryUpdated();
    });
  }

  // Check GitHub for updates after startup when enabled in Settings
  if (!process.env.VITEST && process.env.PLAYWRIGHT_TEST !== '1') {
    setTimeout(() => {
      const upd = settingsManager.getSettings().updates;
      if (upd?.app?.checkOnStartup) {
        updatesManager.checkUpdates('youcut').catch(() => {});
      }
      if (upd?.ytdlp?.autoUpdate) {
        updatesManager.checkUpdates('ytdlp').catch(() => {});
      }
      if (upd?.ffmpeg?.autoUpdate) {
        updatesManager.checkUpdates('ffmpeg').catch(() => {});
      }
    }, 3500);
  }

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
}

if (app?.on) {
app.on('before-quit', () => {
  historyStore.stopWatching();
  cleanupAllProcesses();
  stopRendererServer();
});

app.on('window-all-closed', () => {
  historyStore.stopWatching();
  cleanupAllProcesses();
  stopRendererServer();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
}

// Global uncaughtException handler (Lesson 10)
process.on('uncaughtException', (err) => {
  console.error('[Main] Uncaught Exception:', err);
});