import path from 'path';
import fs from 'fs';
import os from 'os';
import { app } from 'electron';

export const APP_ID = 'com.ady1107.youcut';

const BUNDLED_BINARIES = ['yt-dlp.exe', 'ffmpeg.exe', 'ffprobe.exe', 'deno.exe'];

export function getYouCutHome(): string {
  if (process.env.YOUCUT_HOME) {
    const custom = path.resolve(process.env.YOUCUT_HOME);
    if (!fs.existsSync(custom)) fs.mkdirSync(custom, { recursive: true });
    return custom;
  }
  const appData = app?.getPath ? app.getPath('appData') : (process.env.APPDATA || os.tmpdir());
  const defaultHome = path.join(appData, 'YouCut2');
  if (!fs.existsSync(defaultHome)) fs.mkdirSync(defaultHome, { recursive: true });
  return defaultHome;
}

export function getBundledBinDir(): string {
  const isDev = !app?.isPackaged;
  if (isDev) {
    const root = app?.getAppPath ? app.getAppPath() : process.cwd();
    return path.join(root, 'resources', 'bin');
  }
  const resourcesRoot = process.resourcesPath || process.cwd();
  const directBin = path.join(resourcesRoot, 'bin');
  if (fs.existsSync(directBin)) {
    return directBin;
  }
  return path.join(resourcesRoot, 'resources', 'bin');
}

export function getAppIconPath(): string {
  const isDev = !app?.isPackaged;
  if (isDev) {
    const root = app?.getAppPath ? app.getAppPath() : process.cwd();
    const buildIco = path.join(root, 'build', 'icon.ico');
    if (fs.existsSync(buildIco)) return buildIco;
    return path.join(root, 'icon', 'youcut-icon.ico');
  }
  return path.join(process.resourcesPath || process.cwd(), 'icon.ico');
}

export function getThirdPartyNoticesPath(): string {
  const isDev = !app?.isPackaged;
  const root = isDev
    ? (app?.getAppPath ? app.getAppPath() : process.cwd())
    : (process.resourcesPath || process.cwd());
  return path.join(root, 'THIRD_PARTY_NOTICES.md');
}

/**
 * First-run bootstrap: copy bundled binaries from extraResources into YOUCUT_HOME/bin
 * ONLY if missing, so in-app updaters can safely replace user-owned copies without
 * losing updates or mutating Program Files / install directory.
 */
export function ensureBundledBinariesInUserHome(): string[] {
  const copied: string[] = [];
  if (process.platform !== 'win32') return copied;

  const srcDir = getBundledBinDir();
  if (!fs.existsSync(srcDir)) {
    console.warn('[Paths] Bundled binary directory not found:', srcDir);
    return copied;
  }

  const targetDir = path.join(getYouCutHome(), 'bin');
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  for (const exeName of BUNDLED_BINARIES) {
    const src = path.join(srcDir, exeName);
    const dst = path.join(targetDir, exeName);
    if (!fs.existsSync(src) || fs.existsSync(dst)) {
      continue;
    }
    const tmp = `${dst}.tmp.${process.pid}`;
    try {
      fs.copyFileSync(src, tmp);
      fs.renameSync(tmp, dst);
      copied.push(exeName);
    } catch (err) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {}
      console.warn(`[Paths] Failed to seed ${exeName} into ${targetDir}:`, err);
    }
  }

  if (copied.length > 0) {
    console.log(`[Paths] Seeded bundled binaries into ${targetDir}: ${copied.join(', ')}`);
  }
  return copied;
}

export function getBinaryPath(binaryName: string): string {
  const exeName = process.platform === 'win32' && !binaryName.endsWith('.exe') ? `${binaryName}.exe` : binaryName;
  // Check YOUCUT_HOME/bin first (used by auto-updater and first-run copy)
  try {
    const userBin = path.join(getYouCutHome(), 'bin', exeName);
    if (fs.existsSync(userBin)) {
      return userBin;
    }
  } catch {}

  return path.join(getBundledBinDir(), exeName);
}

export function getDefaultDownloadsDir(platform: string = 'YouTube'): string {
  if (process.env.YOUCUT_DOWNLOADS_DIR) {
    const custom = path.resolve(process.env.YOUCUT_DOWNLOADS_DIR);
    if (!fs.existsSync(custom)) {
      try {
        fs.mkdirSync(custom, { recursive: true });
      } catch {}
    }
    return custom;
  }
  const downloadsDir = app?.getPath ? app.getPath('downloads') : path.join(os.homedir(), 'Downloads');
  const base = path.join(downloadsDir, 'YouCut', platform);
  if (!fs.existsSync(base)) {
    try {
      fs.mkdirSync(base, { recursive: true });
    } catch {
      // Fallback
    }
  }
  return base;
}
