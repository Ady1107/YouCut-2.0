import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { spawn, spawnSync, execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const outShots = path.join(projectRoot, 'docs', 'screenshots', 'gate2-followups');
fs.mkdirSync(outShots, { recursive: true });

const electronPath = path.join(projectRoot, 'node_modules', 'electron', 'dist', 'electron.exe');
const ffprobePath = path.join(projectRoot, 'resources', 'bin', 'ffprobe.exe');

function listProcesses() {
  const out = spawnSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf-8' }).stdout || '';
  const targets = ['electron.exe', 'node.exe', 'yt-dlp.exe', 'ffmpeg.exe', 'deno.exe'];
  const counts = {};
  for (const t of targets) counts[t] = 0;
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^"([^"]+)"/);
    if (!m) continue;
    const name = m[1].toLowerCase();
    if (name in counts) counts[name]++;
  }
  return counts;
}

function getDownloadsSnapshot(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort();
}

function findPartFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.part'))
    .map((f) => {
      const full = path.join(dir, f);
      return { name: f, size: fs.statSync(full).size };
    });
}

function runFFprobe(filePath) {
  const stdout = execFileSync(
    ffprobePath,
    ['-v', 'error', '-show_entries', 'format=duration,size:stream=codec_type,codec_name,width,height', '-of', 'json', filePath],
    { encoding: 'utf-8', timeout: 15000 }
  );
  const data = JSON.parse(stdout);
  return {
    duration: parseFloat(data.format?.duration || '0'),
    sizeBytes: parseInt(data.format?.size || '0', 10),
    streams: (data.streams || []).map((s) => `${s.codec_type}:${s.codec_name}${s.width ? `(${s.width}x${s.height})` : ''}`)
  };
}

async function run() {
  const realUserDownloads = path.join(os.homedir(), 'Downloads', 'YouCut', 'YouTube');
  const realBefore = getDownloadsSnapshot(realUserDownloads);

  const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'youcut-g2f-home-'));
  const tempDownloads = fs.mkdtempSync(path.join(os.tmpdir(), 'youcut-g2f-dl-'));
  console.log('Temp YOUCUT_HOME:', tempHome);
  console.log('Temp Downloads:', tempDownloads);

  // Clean env and launch Electron with debug logging for FFmpeg raw lines
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  env.YOUCUT_HOME = tempHome;
  env.YOUCUT_DOWNLOADS_DIR = tempDownloads;
  env.YOUCUT_DEBUG_FFMPEG = '1';
  env.NODE_ENV = 'test';
  env.PLAYWRIGHT_TEST = '1';

  const mainLogs = [];
  const child = spawn(electronPath, ['--remote-debugging-port=9225', '--no-sandbox', '.'], {
    cwd: projectRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', (d) => {
    const t = d.toString('utf-8');
    mainLogs.push(t);
  });
  child.stderr.on('data', (d) => {
    const t = d.toString('utf-8');
    mainLogs.push(t);
  });

  // Wait for CDP endpoint
  let connected = false;
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 400));
    try {
      const res = await fetch('http://127.0.0.1:9225/json/version');
      if (res.ok) {
        connected = true;
        break;
      }
    } catch {}
  }
  if (!connected) throw new Error('Failed to connect to Electron CDP on 9225');

  const browser = await chromium.connectOverCDP('http://127.0.0.1:9225');
  const page = browser.contexts()[0].pages()[0];
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(1200);

  // =========================================================================
  // ITEM #8: Settings > About JS Runtime + Copy Diagnostics
  // =========================================================================
  console.log('\n=== ITEM #8: SETTINGS > ABOUT & DIAGNOSTICS ===');
  await page.click('button[data-route="settings"]');
  await page.waitForTimeout(800);
  await page.locator('text=About').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const aboutRuntime = await page.locator('text=JS Runtime').locator('..').innerText();
  console.log('Settings > About JS Runtime row:', aboutRuntime.replace(/\s+/g, ' '));
  await page.screenshot({ path: path.join(outShots, '01-settings-about-js-runtime.png') });
  const diagRaw = await page.evaluate(async () => await window.api.getDiagnostics());
  console.log('Diagnostics JSON (excerpt):', JSON.stringify(JSON.parse(diagRaw).jsRuntime), 'binaries.deno:', JSON.parse(diagRaw).binaries.deno);

  // =========================================================================
  // ITEM #5: Zero-length UI screenshot + Direct IPC rejection proof
  // =========================================================================
  console.log('\n=== ITEM #5: ZERO-LENGTH RANGE VALIDATION (UI + DIRECT IPC) ===');
  await page.click('button[data-route="youtube"]');
  await page.waitForTimeout(500);
  await page.locator('[data-testid="url-input"]').fill('https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('button:has-text("Fetch info")');
  await page.waitForSelector('text=Me at the zoo', { timeout: 30000 });
  const fullBtn = page.locator('button:has-text("Full video")');
  if (await fullBtn.isVisible()) {
    const isChecked = await fullBtn.evaluate((el) => el.getAttribute('aria-checked') === 'true');
    if (isChecked) await fullBtn.click();
  }
  await page.locator('[data-testid="start-time-input"]').fill('00:00:05');
  await page.locator('[data-testid="start-time-input"]').blur();
  await page.locator('[data-testid="end-time-input"]').fill('00:00:05');
  await page.locator('[data-testid="end-time-input"]').blur();
  await page.waitForTimeout(500);
  const addDisabled = await page.locator('button:has-text("Add to queue")').isDisabled();
  console.log('UI Zero-length Add to queue disabled:', addDisabled);
  await page.screenshot({ path: path.join(outShots, '02-zero-length-validation.png') });

  // Direct IPC rejection proof
  const ipcResult = await page.evaluate(async () => {
    try {
      await window.api.addToQueue({
        url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
        title: 'Invalid Zero Clip IPC Test',
        platform: 'youtube',
        format: 'mp4',
        quality: '480p',
        mode: 'video',
        clip: { startSec: 21, endSec: 21 },
        durationSec: 19,
        outputDir: 'C:\\Temp\\should-never-exist'
      });
      return { rejected: false };
    } catch (e) {
      return { rejected: true, message: e?.message || String(e) };
    }
  });
  const qAfterIpc = await page.evaluate(async () => (await window.api.getQueue()).items.length);
  console.log('Direct IPC zero-length rejected:', ipcResult.rejected, '| Error:', ipcResult.message, '| Queue items after IPC:', qAfterIpc);

  // =========================================================================
  // ITEM #1 & #7: Sintel 2:00-4:00 Exact clip progress (~25/50/75%) + raw FFmpeg lines
  // =========================================================================
  console.log('\n=== ITEM #1 & #7: SINTEL 2:00-4:00 EXACT CLIP PROGRESS ===');
  await page.evaluate(async (dlDir) => {
    await window.api.addToQueue({
      url: 'https://www.youtube.com/watch?v=eRsGyueVLvQ',
      title: 'Sintel Clip 2m-4m Exact Test',
      platform: 'youtube',
      format: 'mp4',
      quality: '480p',
      mode: 'video',
      clip: { startSec: 120, endSec: 240 },
      frameAccurate: true,
      durationSec: 888,
      thumbnailUrl: 'https://i.ytimg.com/vi/eRsGyueVLvQ/mqdefault.jpg',
      outputDir: dlDir
    });
  }, tempDownloads);

  await page.click('button[data-route="queue"]');
  const captured = { 25: false, 50: false, 75: false, pausedClip: false };
  const clipStart = Date.now();
  while (Date.now() - clipStart < 150000) {
    const state = await page.evaluate(async () => await window.api.getQueue());
    const item = state.items.find((i) => i.title.includes('Sintel Clip 2m-4m'));
    if (!item) break;
    const pct = item.progress?.percent || 0;

    if (!captured[25] && pct >= 15 && item.status === 'downloading') {
      captured[25] = true;
      console.log(`[Clip ~25%] pct=${pct}% | card=${item.progress.speed} eta=${item.progress.eta} | strip=${state.overallSpeedFormatted} eta=${state.overallEtaFormatted}`);
      await page.screenshot({ path: path.join(outShots, '03-clip-progress-25.png') });
    }
    if (!captured[50] && pct >= 45 && item.status === 'downloading') {
      captured[50] = true;
      console.log(`[Clip ~50%] pct=${pct}% | card=${item.progress.speed} eta=${item.progress.eta} | strip=${state.overallSpeedFormatted} eta=${state.overallEtaFormatted}`);
      await page.screenshot({ path: path.join(outShots, '04-clip-progress-50.png') });

      // Check ffmpeg clip pause/resume tooltip briefly
      await page.evaluate(async (id) => await window.api.pauseQueueItem(id), item.id);
      await page.waitForTimeout(600);
      const resumeTitle = await page.locator('button[aria-label="Resume download"]').getAttribute('title');
      console.log('FFmpeg clip Resume button tooltip:', resumeTitle);
      captured.pausedClip = true;
      await page.screenshot({ path: path.join(outShots, '04b-clip-paused-tooltip.png') });
      // Resume it -> resets from 0%
      await page.evaluate(async (id) => await window.api.resumeQueueItem(id), item.id);
      await page.waitForTimeout(600);
      const afterResume = await page.evaluate(async (id) => (await window.api.getQueue()).items.find((x) => x.id === id), item.id);
      console.log('Clip percent right after Resume (should restart at 0%):', afterResume?.progress?.percent);
      break;
    }
    if (item.status === 'done' || item.status === 'warning' || item.status === 'failed') {
      console.log(`[Clip ended early] status=${item.status} pct=${pct}% err=${item.error || item.warning || ''}`);
      break;
    }
    await page.waitForTimeout(1000);
  }

  // Wait for restarted clip to hit ~75% or finish
  const clipStart2 = Date.now();
  while (Date.now() - clipStart2 < 120000) {
    const state = await page.evaluate(async () => await window.api.getQueue());
    const item = state.items.find((i) => i.title.includes('Sintel Clip 2m-4m'));
    if (!item) break;
    const pct = item.progress?.percent || 0;
    if (!captured[75] && pct >= 70 && item.status === 'downloading') {
      captured[75] = true;
      console.log(`[Clip ~75%] pct=${pct}% | card=${item.progress.speed} eta=${item.progress.eta} | strip=${state.overallSpeedFormatted} eta=${state.overallEtaFormatted}`);
      await page.screenshot({ path: path.join(outShots, '05-clip-progress-75.png') });
    }
    if (item.status === 'done' || item.status === 'warning' || item.status === 'failed') {
      console.log(`[Clip Finished] status=${item.status} size=${item.sizeBytes} file=${item.filePath}`);
      if (item.filePath && fs.existsSync(item.filePath)) {
        console.log('Clip ffprobe:', JSON.stringify(runFFprobe(item.filePath)));
      }
      await page.screenshot({ path: path.join(outShots, '05b-clip-done.png') });
      break;
    }
    await page.waitForTimeout(1000);
  }

  // Print raw FFmpeg stats lines captured
  const ffmpegRawLines = mainLogs
    .join('')
    .split(/\r?\n/)
    .filter((l) => l.includes('[FFmpegStats]'));
  console.log(`\nCaptured ${ffmpegRawLines.length} raw [FFmpegStats] lines. Samples:`);
  for (const s of ffmpegRawLines.slice(0, 3)) console.log(' ', s);
  if (ffmpegRawLines.length > 3) console.log(' ', ffmpegRawLines[ffmpegRawLines.length - 1]);

  // =========================================================================
  // ITEM #2 & #3 & #6: Sintel Full Video Pause at ~40%, .part unchanged, Resume from ~40%, Process check
  // =========================================================================
  console.log('\n=== ITEM #2 & #3: SINTEL FULL VIDEO PAUSE/RESUME (.part INTEGRITY) ===');
  await page.evaluate(async (dlDir) => {
    await window.api.addToQueue({
      url: 'https://www.youtube.com/watch?v=eRsGyueVLvQ',
      title: 'Sintel Full Video Resume Test',
      platform: 'youtube',
      format: 'mp4',
      quality: '480p',
      mode: 'video',
      clip: null,
      durationSec: 888,
      thumbnailUrl: 'https://i.ytimg.com/vi/eRsGyueVLvQ/mqdefault.jpg',
      outputDir: dlDir
    });
  }, tempDownloads);

  let fullId = null;
  let pausedAtPct = 0;
  let partSizeAtPause = 0;
  const fullStart = Date.now();
  while (Date.now() - fullStart < 120000) {
    const state = await page.evaluate(async () => await window.api.getQueue());
    const item = state.items.find((i) => i.title.includes('Sintel Full Video Resume Test'));
    if (!item) break;
    fullId = item.id;
    const pct = item.progress?.percent || 0;

    if (item.status === 'downloading' && pct >= 35 && !pausedAtPct) {
      pausedAtPct = pct;
      console.log(`[Full ~${pct}%] card=${item.progress.speed} eta=${item.progress.eta} | strip=${state.overallSpeedFormatted} eta=${state.overallEtaFormatted}`);
      console.log('Processes BEFORE close/pause (while active):', JSON.stringify(listProcesses()));
      await page.screenshot({ path: path.join(outShots, '06-full-active-before-pause.png') });

      await page.evaluate(async (id) => await window.api.pauseQueueItem(id), item.id);
      await page.waitForTimeout(1500);
      const parts1 = findPartFiles(tempDownloads);
      partSizeAtPause = parts1.reduce((a, b) => a + b.size, 0);
      console.log('Paused .part files (t=0):', JSON.stringify(parts1), 'total=', partSizeAtPause);

      await page.waitForTimeout(3000);
      const parts2 = findPartFiles(tempDownloads);
      const partSizeAfterWait = parts2.reduce((a, b) => a + b.size, 0);
      console.log('Paused .part files (t+3s):', JSON.stringify(parts2), 'total=', partSizeAfterWait, 'UNCHANGED=', partSizeAtPause === partSizeAfterWait);
      await page.screenshot({ path: path.join(outShots, '07-full-paused.png') });

      // Resume and verify it continues near pausedAtPct!
      await page.evaluate(async (id) => await window.api.resumeQueueItem(id), item.id);
      break;
    }
    await page.waitForTimeout(500);
  }

  let resumedSeenPct = null;
  const resumeStart = Date.now();
  while (Date.now() - resumeStart < 180000) {
    const state = await page.evaluate(async () => await window.api.getQueue());
    const item = state.items.find((i) => i.id === fullId);
    if (!item) break;
    const pct = item.progress?.percent || 0;
    if (resumedSeenPct === null && item.status === 'downloading' && pct >= pausedAtPct - 5 && pct > 10) {
      resumedSeenPct = pct;
      console.log(`[Resumed Full Video] pct=${pct}% (paused at ${pausedAtPct}%) | card=${item.progress.speed} eta=${item.progress.eta} | strip=${state.overallSpeedFormatted} eta=${state.overallEtaFormatted}`);
      await page.screenshot({ path: path.join(outShots, '08-full-resumed.png') });
    }
    if (item.status === 'done' || item.status === 'warning' || item.status === 'failed') {
      console.log(`[Full Finished] status=${item.status} size=${item.sizeBytes} file=${item.filePath}`);
      if (item.filePath && fs.existsSync(item.filePath)) {
        console.log('Full ffprobe:', JSON.stringify(runFFprobe(item.filePath)));
      }
      await page.screenshot({ path: path.join(outShots, '09-full-done.png') });
      break;
    }
    await page.waitForTimeout(1000);
  }

  // =========================================================================
  // ITEM #6: Close window mid-download and verify zero lingering child processes
  // =========================================================================
  console.log('\n=== ITEM #6: PROCESS CHECK BEFORE & AFTER WINDOW CLOSE ===');
  await page.evaluate(async (dlDir) => {
    await window.api.addToQueue({
      url: 'https://www.youtube.com/watch?v=eRsGyueVLvQ',
      title: 'Sintel Close Test',
      platform: 'youtube',
      format: 'mp4',
      quality: '1080p',
      mode: 'video',
      clip: null,
      durationSec: 888,
      outputDir: dlDir
    });
  }, tempDownloads);
  await page.waitForTimeout(4000);
  console.log('Processes BEFORE window close (mid-download):', JSON.stringify(listProcesses()));

  await browser.close();
  try { child.kill(); } catch {}
  await new Promise((r) => setTimeout(r, 2500));
  console.log('Processes AFTER window close:', JSON.stringify(listProcesses()));

  // Verify real Downloads folder untouched!
  const realAfter = getDownloadsSnapshot(realUserDownloads);
  console.log('\nReal Downloads\\YouCut\\YouTube untouched:', JSON.stringify(realBefore) === JSON.stringify(realAfter));

  // Clean temp directories
  try { fs.rmSync(tempHome, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(tempDownloads, { recursive: true, force: true }); } catch {}

  console.log('\n=== GATE 2 FOLLOW-UP SUITE COMPLETE ===');
}

run().catch((err) => {
  console.error('GATE 2 FOLLOW-UPS FAILED:', err);
  process.exit(1);
});
