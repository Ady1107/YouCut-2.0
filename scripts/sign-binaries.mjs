import path from 'path';
import fs from 'fs';
import { execFileSync } from 'child_process';

/**
 * Optional code-signing hook for electron-builder (afterPack).
 *
 * - Runs ONLY when CSC_LINK and CSC_KEY_PASSWORD are set in the environment.
 * - App, installer, and uninstaller are signed by electron-builder's built-in signer.
 * - This hook signs ONLY UNSIGNED .exe / .dll binaries in resources/bin (preserving
 *   existing valid signatures such as deno.exe signed by Deno Land Inc.) using
 *   signtool with an RFC 3161 timestamp, then verifies each signed binary runs
 *   via --version / -version.
 * - Never generates or uses self-signed certificates.
 */
function findSignTool() {
  try {
    const out = execFileSync('where.exe', ['signtool.exe'], { encoding: 'utf-8' });
    const first = out.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
    if (first && fs.existsSync(first)) return first;
  } catch {}

  const kitsRoot = 'C:\\Program Files (x86)\\Windows Kits\\10\\bin';
  if (fs.existsSync(kitsRoot)) {
    const versions = fs
      .readdirSync(kitsRoot)
      .filter((d) => /^10\./.test(d))
      .sort()
      .reverse();
    for (const v of versions) {
      const candidate = path.join(kitsRoot, v, 'x64', 'signtool.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function getSignatureStatus(filePath) {
  try {
    const escaped = filePath.replace(/'/g, "''");
    return execFileSync(
      'powershell.exe',
      ['-NoProfile', '-Command', `(Get-AuthenticodeSignature -LiteralPath '${escaped}').Status`],
      { encoding: 'utf-8' }
    ).trim();
  } catch {
    return 'Unknown';
  }
}

function verifyBinaryRuns(filePath, fileName) {
  if (!/\.exe$/i.test(fileName)) return;
  const lower = fileName.toLowerCase();
  const args = lower.includes('ffmpeg') || lower.includes('ffprobe') ? ['-version'] : ['--version'];
  const out = execFileSync(filePath, args, { encoding: 'utf-8', timeout: 10000, windowsHide: true });
  const firstLine = (out.split(/\r?\n/)[0] || '').trim();
  if (!firstLine) {
    throw new Error(`[sign-binaries] ${fileName} returned empty output for ${args.join(' ')}`);
  }
  console.log(`[sign-binaries] Verified ${fileName}: ${firstLine}`);
}

export default async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;

  const cscLink = process.env.CSC_LINK;
  const cscPass = process.env.CSC_KEY_PASSWORD;

  if (!cscLink || !cscPass) {
    console.log('[sign-binaries] CSC_LINK / CSC_KEY_PASSWORD not set — leaving bundled binaries unsigned.');
    return;
  }

  const signTool = findSignTool();
  if (!signTool) {
    throw new Error('[sign-binaries] signtool.exe not found; install Windows 10/11 SDK to sign binaries.');
  }

  const binDir = path.join(context.appOutDir, 'resources', 'bin');
  if (!fs.existsSync(binDir)) return;

  const entries = fs
    .readdirSync(binDir)
    .filter((name) => /\.(exe|dll)$/i.test(name));

  for (const name of entries) {
    const fullPath = path.join(binDir, name);
    const status = getSignatureStatus(fullPath);
    if (status === 'Valid') {
      console.log(`[sign-binaries] Skipping ${name} (existing Valid signature preserved).`);
      continue;
    }
    console.log(`[sign-binaries] Signing unsigned binary: ${name} (current status: ${status})`);
    execFileSync(
      signTool,
      [
        'sign',
        '/f', cscLink,
        '/p', cscPass,
        '/fd', 'SHA256',
        '/tr', 'http://timestamp.digicert.com',
        '/td', 'SHA256',
        fullPath
      ],
      { stdio: 'inherit' }
    );
    verifyBinaryRuns(fullPath, name);
  }
}
