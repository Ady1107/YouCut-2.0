import path from 'path';
import fs from 'fs';
import os from 'os';
import { execFileSync } from 'child_process';
import { app } from 'electron';

export const APP_ID = 'com.ady1107.youcut';

const BUNDLED_BINARIES = ['yt-dlp.exe', 'ffmpeg.exe', 'ffprobe.exe', 'deno.exe'];

export interface BinarySeedResult {
  copied: string[];
  upgraded: string[];
  kept: string[];
}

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

/**
 * Single authoritative bundled binary layout matching electron-builder.yml:
 * - Dev:      <repo>/resources/bin
 * - Packaged: <process.resourcesPath>/bin  (from extraResources: to: bin)
 */
export function getBundledBinDir(): string {
  const isDev = !app?.isPackaged;
  if (isDev) {
    const root = app?.getAppPath ? app.getAppPath() : process.cwd();
    return path.join(root, 'resources', 'bin');
  }
  return path.join(process.resourcesPath || process.cwd(), 'bin');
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

export function getVersionArgs(binaryName: string): string[] {
  const lower = binaryName.toLowerCase();
  if (lower.includes('ffmpeg') || lower.includes('ffprobe')) return ['-version'];
  return ['--version'];
}

export function parseBinaryVersion(rawOutput: string, binaryName: string): string | null {
  const firstLine = (rawOutput || '').split(/\r?\n/)[0]?.trim() || '';
  if (!firstLine) return null;
  const lower = binaryName.toLowerCase();
  if (lower.includes('yt-dlp')) {
    const m = firstLine.match(/(\d{4}\.\d{1,2}\.\d{1,2}(?:\.\d+)?)/);
    return m ? m[1] : null;
  }
  if (lower.includes('deno')) {
    const m = firstLine.match(/deno\s+([0-9]+(?:\.[0-9]+)+)/i);
    return m ? m[1] : null;
  }
  if (lower.includes('ffmpeg') || lower.includes('ffprobe')) {
    const m = firstLine.match(/(?:ffmpeg|ffprobe)\s+version\s+([^\s]+)/i);
    return m ? m[1] : null;
  }
  return firstLine;
}

export function compareBinaryVersions(vA: string | null, vB: string | null, binaryName: string): number {
  if (!vA || !vB) return 0;
  const lower = binaryName.toLowerCase();

  // yt-dlp (YYYY.MM.DD[.rev]) or deno (X.Y.Z): compare numeric dot-parts
  if (lower.includes('yt-dlp') || lower.includes('deno')) {
    const a = vA.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const b = vB.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const diff = (a[i] || 0) - (b[i] || 0);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    }
    return 0;
  }

  // ffmpeg / ffprobe: release semver (e.g. 7.1-essentials) or nightly build date (YYYYMMDD)
  const semA = vA.match(/^v?(\d+(?:\.\d+)+)/i)?.[1];
  const semB = vB.match(/^v?(\d+(?:\.\d+)+)/i)?.[1];
  if (semA && semB) {
    const a = semA.split('.').map((n) => parseInt(n, 10) || 0);
    const b = semB.split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const diff = (a[i] || 0) - (b[i] || 0);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    }
    return 0;
  }

  const dateA = vA.match(/(\d{8})/)?.[1];
  const dateB = vB.match(/(\d{8})/)?.[1];
  if (dateA && dateB) {
    if (dateA === dateB) return 0;
    return dateA > dateB ? 1 : -1;
  }

  return 0;
}

export function shouldReplaceUserBinary(
  bundledVersion: string | null,
  userVersion: string | null,
  binaryName: string
): boolean {
  // Never replace with an unparseable/broken bundled binary
  if (!bundledVersion) return false;
  // Replace a missing or corrupted/unrunnable user copy
  if (!userVersion) return true;
  // Only replace if bundled is strictly newer than the user copy
  return compareBinaryVersions(bundledVersion, userVersion, binaryName) > 0;
}

export function readBinaryVersion(exePath: string, binaryName: string): string | null {
  try {
    if (!fs.existsSync(exePath)) return null;
    const out = execFileSync(exePath, getVersionArgs(binaryName), {
      encoding: 'utf-8',
      timeout: 6000,
      windowsHide: true
    });
    return parseBinaryVersion(out, binaryName);
  } catch {
    return null;
  }
}

/**
 * First-run and upgrade bootstrap:
 * - Copies any missing binary from process.resourcesPath/bin into YOUCUT_HOME/bin.
 * - On app upgrade, compares versions and replaces the user copy ONLY if the bundled
 *   binary is strictly newer. Never overwrites a newer user-updated binary.
 * - Uses atomic temp copy + .bak backup + post-swap version verification with rollback.
 */
export function ensureBundledBinariesInUserHome(): BinarySeedResult {
  const result: BinarySeedResult = { copied: [], upgraded: [], kept: [] };
  if (process.platform !== 'win32') return result;

  const srcDir = getBundledBinDir();
  if (!fs.existsSync(srcDir)) {
    console.warn('[Paths] Bundled binary directory not found:', srcDir);
    return result;
  }

  const targetDir = path.join(getYouCutHome(), 'bin');
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  for (const exeName of BUNDLED_BINARIES) {
    const src = path.join(srcDir, exeName);
    const dst = path.join(targetDir, exeName);
    if (!fs.existsSync(src)) continue;

    if (!fs.existsSync(dst)) {
      const tmp = `${dst}.tmp.${process.pid}`;
      try {
        fs.copyFileSync(src, tmp);
        fs.renameSync(tmp, dst);
        result.copied.push(exeName);
      } catch (err) {
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
        console.warn(`[Paths] Failed to seed ${exeName} into ${targetDir}:`, err);
      }
      continue;
    }

    const bundledVer = readBinaryVersion(src, exeName);
    const userVer = readBinaryVersion(dst, exeName);

    if (!shouldReplaceUserBinary(bundledVer, userVer, exeName)) {
      result.kept.push(exeName);
      continue;
    }

    const tmp = `${dst}.tmp.${process.pid}`;
    const bak = `${dst}.bak`;
    try {
      fs.copyFileSync(src, tmp);
      if (!readBinaryVersion(tmp, exeName)) {
        throw new Error('Bundled binary failed pre-swap version check');
      }
      fs.copyFileSync(dst, bak);
      fs.renameSync(tmp, dst);
      if (!readBinaryVersion(dst, exeName)) {
        // Roll back immediately if OS policy/Smart App Control blocks the replacement
        fs.copyFileSync(bak, dst);
        throw new Error('Replacement binary failed post-swap execution check; restored previous binary');
      }
      result.upgraded.push(`${exeName} (${userVer || 'unreadable'} -> ${bundledVer})`);
    } catch (err) {
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
      console.warn(`[Paths] Keeping existing ${exeName} after upgrade attempt failed:`, err);
      result.kept.push(exeName);
    }
  }

  if (result.copied.length > 0 || result.upgraded.length > 0) {
    console.log(
      `[Paths] Binary bootstrap (${targetDir}) copied=[${result.copied.join(', ')}] upgraded=[${result.upgraded.join(', ')}] kept=[${result.kept.join(', ')}]`
    );
  }
  return result;
}

export function getBinaryPath(binaryName: string): string {
  const exeName = process.platform === 'win32' && !binaryName.endsWith('.exe') ? `${binaryName}.exe` : binaryName;
  // Check YOUCUT_HOME/bin first (used by auto-updater and first-run/upgrade bootstrap)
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
