# YouCut v2.0 Specification

You are building YouCut v2.0: a Windows desktop app with a web-technology UI. This is a brand-new project. Do not look at or reuse any old Python/Qt code.

## PROJECT AND REPO
- Project root = the opened folder "YouCut v2.0". It already contains `design/` with six sub-folders (names have spaces and em dashes: quote every path; never rename, move or delete my originals): five HTML exports, one per screen state (YouTube clip, YouTube Full video on, Instagram clip, Facebook clip, Facebook Full video on) and `YouCut — Redesign-png (1)` with PNG screenshots of the same screens.
- Repo: `https://github.com/Ady1107/YouCut-2.0.git`. Run `git ls-remote` first to see if it is empty. The first commit (docs, design, .gitignore) goes to main; all later work goes to branch dev, pushed at the end of every gate (if you lack credentials, give me the exact commands). Never create tags or releases. Do not add a LICENSE file (I will decide). `.gitignore` must exclude `node_modules`, `dist`, `out`, `resources/bin`, `*.exe`, `cookies*.txt`, `.env`, user data and test output.

## FIRST ACTIONS
1. Save this brief as `docs/SPEC.md` (a later prompt appends the Instagram, Facebook and release parts). Create `docs/PROGRESS.md`: a table of every feature with status `not started` / `built` / `verified (with evidence)` / `not tested`. Re-read `SPEC.md` at the start of every phase and update `PROGRESS.md` at the end of every phase.
2. Inventory `design/`: list every file, say which HTML is which state, open each HTML in Playwright, screenshot it at native size and compare it with the matching PNG.
3. Commit per phase. STOP at every gate and wait for my reply.

## DESIGN = SOURCE OF TRUTH (dark theme only)
Extract colors, radii, spacing, type scale and shadows from the HTML/CSS into CSS variables plus a Tailwind theme, then rebuild every component in React. If HTML and PNG disagree, the PNG wins. Never claim a visual match without a side-by-side screenshot; list the differences you could not remove. What the design shows (1176x784 logical px):
- **Sidebar (~190px)**: accent rounded-square logo with a scissors icon + "YouCut"; Home; a small uppercase "PLATFORMS" label; YouTube, Instagram, Facebook; divider; Queue (count badge when busy), History, Settings; a status pill at the bottom-left ("Ready to clip" + green dot; other states: Fetching info, Downloading n of m, Update available). Active row: darker filled rounded row, accent-colored icon, bold text.
- **URL bar across the top**: link icon, URL, a platform chip (YouTube warm tint, Instagram pink tint, Facebook blue tint) with a green check, "Paste" (secondary), "Fetch info" (accent).
- **Left column**: Preview card (pills top-left, "Live preview" + quality chips top-right, vertical media shown as a centered portrait frame, control bar: play, back 5s, forward 5s, "01:22 / 04:47" with the current time bold and total muted, "Play selection" outlined accent pill, mute, fullscreen), above the Trim card.
- **Trim card**: title "Trim your clip", subtitle "Drag the handles as you watch. Only that part is downloaded."; header right: "Full video" checkbox pill + "Clip 02:24 of 04:47" badge. Timeline: filmstrip, selection with accent border, two draggable handles with time flags above, white playhead with a knob, ruler ticks. START and END cards: small label, big timecode, "-1s", "+1s", "Use playhead". Presets (YouTube: First 30s, First 60s, Middle 50%, Last 30s, Reset). "Frame-accurate · slower" toggle at the right.
- **Full video ON**: the pill fills with accent and a check; subtitle becomes "Clipping is off. The whole video will be downloaded." in accent-red; the badge reads "Full video · 04:47"; the whole filmstrip is shown with a light border; START/END (00:00 and full duration) and presets are dimmed; the primary button reads "Download full video".
- **Right column (~290px)**: Info card ("Video found · 4m 47s" in green, title up to 2 lines, subtitle); "Quality and format" card (Video | Audio only segmented toggle; quality dropdown "Best available · 1080p"; output chips MP4 / MOV / GIF for video, MP3 / M4A / WAV for audio; selected chip = accent outline + tinted fill); "Save" card (file name with the extension shown inside the field at the right, folder field with middle ellipsis, Browse); a summary line (left "<duration> · <format>", right "≈ size"; do NOT copy the mock's wording "Fetching 02:24", use "Clip 02:24 · WAV"); then "Add to queue" (secondary) and "Download clip" (accent), pinned to the bottom of the column.
- Every name, number and path in the HTML is a placeholder (Interstellar, 4m47, `...\scratch\test_out`, 18 MB). Never hardcode any of it. Real default save folder: `Downloads\YouCut\<Platform>`, remembered per platform. Empty states show no fake data.
- **Unit System (Decimal SI, base 1000)**: Sizes (`B`, `KB`, `MB`, `GB`) and speeds (`B/s`, `KB/s`, `MB/s`, `GB/s`) use base-1000 decimal units everywhere via `src/shared/format.ts`. Overview strip speed is the sum of active items' smoothed EMA `speedBps` so the active card and overview strip always match.
- No design exists for Home, Queue, History or Settings: build them in the same visual language and show me screenshots for approval.

## SCOPE OF THIS PROMPT
Project setup, design system, shell, and the YouTube page (single video and Shorts): Video or Audio-only, real format list, trim with live preview and timeline, chapters, Full video, MP4/MOV/GIF and MP3/M4A/WAV, queue, history. Instagram and Facebook get only their sidebar entries and a "Coming next" page here. Playlist links: always pass `--no-playlist` and show a clear "playlists aren't supported yet" message. Not built: Pinterest, X, website, mobile. Everything runs on the user's PC and IP; no server.

## STACK (decided)
Electron + TypeScript + React + Vite (electron-vite) + Tailwind. The Node main process spawns yt-dlp, ffmpeg and ffprobe from `resources/bin`. No Python. Typed IPC through preload/contextBridge; contextIsolation on, nodeIntegration off; validate IPC payloads; register each listener exactly once; a strict CSP that allows only what the player needs. SQLite via better-sqlite3 (if its native build fails on this PC, fall back to node:sqlite or a JSON store and tell me); settings as JSON. Vitest for logic, Playwright for Electron for real-click tests and screenshots. Inter bundled with fallbacks Nirmala UI and Segoe UI (Hindi titles must render). Lucide icons, Simple Icons platform marks, no emoji. A PlatformAdapter interface (detect URL, fetch info, list items, build download plan) so every platform plugs into one queue, history and settings. `scripts/fetch-binaries` downloads the latest yt-dlp and ffmpeg+ffprobe; if that fails, tell me which files to place in `resources/bin` (last resort: copy ffmpeg.exe and yt-dlp.exe from my old project's assets folder, nothing else). App data lives under `YOUCUT_HOME` (default `%APPDATA%\YouCut2`); tests always use a temp dir.

## LESSONS FROM MY PREVIOUS VERSION (each was a real bug; do not repeat)
1. yt-dlp runs with `--newline` and a JSON `--progress-template`; read stdout and stderr; log at INFO the full command, exit code and final path. A 90s watchdog (any output resets it) kills a stalled process.
2. Kill process trees with `taskkill /F /T /PID` on Stop, Cancel, window close and quit. Verify with the process list that no yt-dlp, ffmpeg or app process remains. Single-instance lock: a second launch focuses the first window.
3. Stop keeps .part files; Resume uses `--continue`. Delete partials only on failure or an explicit cancel.
4. Clipping uses `--download-sections "*START-END"`. Exact = add `--force-keyframes-at-cuts` (re-encode); Fast = default stream copy (never add manual "-c copy" args). Trim mode Auto = Exact when the source is 10 minutes or shorter, otherwise Fast. The "Frame-accurate" toggle forces Exact. Show the active mode ("Cut: Exact" / "Cut: Fast (keyframes)").
5. Never mark an item DONE without validating the output with ffprobe (exists, size > 0, expected streams, duration within tolerance: 1s for Exact, one keyframe interval for Fast). Otherwise "Finished with warning: <reason>", not recorded as a success.
6. Sanitize file names; budget the length against the 260-character Windows path limit (folder + name + yt-dlp temp suffixes); de-duplicate; keep the [start-end] stamp at the end for clips.
7. Concurrent fragments is a setting (default 8, range 1 to 32). The queue is sequential. Test: adding 2 items creates exactly 2 queue items (a duplicate listener once created 4).
8. The yt-dlp binary lives in the user data folder. Compare versions numerically (2026.08.19 equals 2026.8.19). Update only when idle and no other instance runs: at launch (1h cooldown), after extractor-type errors, and via a manual "Check now". Never during a download.
9. Tests and dev must never touch real user data (see `YOUCUT_HOME`).
10. Every failure shows a human message with Retry: no internet, private/login needed, unavailable, rate limited, extractor broken (offer a yt-dlp update). No silent failures: every early return in a handler shows a toast or logs why. Add a global uncaught-exception handler that logs and shows a toast.
11. One rotating log, each line written once. Settings > "Copy diagnostics" (versions, last 200 log lines, last command; redact cookie paths and URL query strings).
12. Navigate by route id, never by numeric index.
13. A `watch?v=...&list=...` link downloads only the video.

## PHASES AND GATES
- **P0 Scaffold and spikes**: repo, tooling, fetch-binaries, YOUCUT_HOME, binaries launch OK, design tokens extracted, and the PREVIEW SPIKE. Test real videos: a short one, a 1h+ one, one with chapters, a vertical Short, one with embedding disabled. Candidates: (A) the official YouTube IFrame Player in the preview card (embeds loaded from file:// may fail with error 153 for a missing referrer: serve the UI from http://localhost or a custom protocol and set the referrer); (B) a local proxy in the main process serving a low-resolution progressive stream from `yt-dlp -g` with Range support and URL refresh. Report first-frame time, seek latency, behaviour when a URL expires, embed-blocked videos, and any ads or overlays. Choose and justify. If neither is reliable: storyboard filmstrip + "Preview unavailable" while trimming by timecode keeps working. Never download a full long video just to preview.
  *GATE*: spike report + a style-guide page rendered from the tokens (screenshot).
- **P1 Shell and design system**: sidebar, routes, component library (Button, Card, Chip, SegmentedToggle, Field, Badge, Toast, Dialog), Home (paste box with auto-routing by URL, platform cards, recent downloads), and Queue, History and Settings shells.
  *GATE*: Playwright screenshots of every route (empty) at 1176x784 and 1440x900, next to the PNG references.
- **P2 YouTube page (static + real fetch)**: all parts of the design above, plus a "Chapters" chip in the Trim header only when chapters exist (popover list; one chapter sets the range; several = "Add N clips to queue" with names "<title> - <chapter> [start-end]"). Fetch must show a loading state immediately, end in loaded or an error card with Retry, and time out after 60s. Wrong-platform links show a banner only for other platforms' links.
  *GATE*: 8 screenshots (empty, fetching, loaded video, loaded audio-only, Full video ON, error, wrong-platform banner, playlist link) next to the references, and real fetches of a normal URL, a Short and an invalid URL with logs.
- **P3 YouTube engine, queue, history**: full video, clip, audio-only, Stop/Resume, Cancel, Clear completed, Open file location, validation (lesson 5), history with search and re-download.
  *GATE (real Playwright clicks)*: paste, fetch, trim, add to queue, download; report each output's ffprobe duration; Stop then Resume; close the window mid-download with the process list showing nothing left; adding 2 items creates exactly 2.
- **P4 Preview, timeline, shortcuts (use the P0 decision)**: one TrimModel (in, out, playhead, fullVideo) is the single source of truth for timeline, cards, presets, chapters and player. Timeline: draggable handles with time flags, playhead, adaptive ruler, filmstrip from the storyboard images in the yt-dlp info (cached), chapter ticks with snapping (Alt bypasses), zoom for 5-hour videos. Player controls per the design (fullscreen only if reliable). Shortcuts (never while typing in a field): Space, I / O (set In/Out at the playhead), Shift+I / Shift+O (jump), Alt+X (reset), arrows (1s, Shift = 5s), J / L (-/+5s), M, Ctrl+Enter (add to queue), Ctrl+Shift+Enter (download), "?" opens a help overlay. A preview failure never blocks downloading.
  *GATE*: playback proof on the 5 test videos, far seeking on the 1h+ video, I/O setting the range, Play selection stopping at Out, chapter click.
- **P5 Output formats**: MOV (remux or H.264/AAC), GIF (palettegen/paletteuse, max width 720, 15 fps, warn above ~15s or ~25 MB), MP3/M4A/WAV. Validate each. Hide any chip that does not work.
  *GATE*: real files with ffprobe durations.

## EVIDENCE RULES (every gate)
Real clicks through Playwright, never by calling functions. Screenshots come from the running app. Anything you did not run is written "not tested". Report: what you built, screenshots, ffprobe/log excerpts, what is NOT working, and deviations from the design. Leave no scratch files; show `git status`. Do not start the next phase until I reply.


## SETTINGS PAGE SPECIFICATION (REPLACES P8 SETTINGS LIST)

Build the Settings page of YouCut v2.0 so it matches the design "YouCut — Settings 1x.png" (1440x1100 at 1x, dark).

### LAYOUT
- Content sits right of the shared sidebar component (~190-220px: keep ONE width token). ~32px page padding. Content max width 1280, centered on big windows. The page scrolls vertically if the window is short; at 1440x1100 nothing scrolls.
- Header: "Settings" 28px semibold, subtitle 14px muted.
- Section "Updates": title 18-20px semibold + muted subtitle; on the right, muted "Last checked today, 14:02" and a secondary button "Check all for updates" (refresh icon). Under it 3 equal cards (~372x288, gap 20, radius 20, padding 20, 1px border, surface one step lighter than the page).
- Below: two equal columns (~568px each, gap 20). Left: Appearance, then Downloads. Right: "Age-restricted and private videos", then About.
- Responsive: below ~1100px content width the update cards go 2+1; below ~860px everything is one column. Minimum window 1040x720.
- Components: icon tile 44px radius 12 (YouCut: accent fill with the scissors mark; yt-dlp and FFmpeg: dark tile with a Lucide download / film icon); status badge = 24px pill with a 6px dot (green "Up to date", orange "Updating", amber "Update available", neutral with spinner "Checking...", red "Couldn't check"); toggle role="switch" 44x26, accent when ON; secondary button (dark, 1px border, radius 12, height 44) and primary button (accent fill); progress bar 4px high with a "64% · 5.2 MB/s" row (tabular numbers); theme cards ~166x104 with a CSS-drawn mini preview (dark panel with a red and a gray bar; light panel; split half/half for System), a radio dot and a label, selected = accent border + tint + filled radio; selects and fields 44px high, radius 12; stepper "−  16  +" in one bordered control; About key/value rows with hairlines (values semibold, FFmpeg value monospace). Strings, icons and spacing exactly as in the design. All names and numbers in the PNG (2.0.0, 2026.10.26, 82 MB, 16, ...) are placeholders: show real values.

### UPDATES: BEHAVIOUR
One reusable <ToolUpdateCard> driven by a tool descriptor (youcut, ytdlp, ffmpeg), so gallery-dl can be added later. State per tool: upToDate, checking, available, downloading (percent, speed), waitingForIdle, installing, error (message, retryable). Update state lives in the main process; closing and reopening Settings never loses a running update.
- YouCut: GET https://api.github.com/repos/Ady1107/YouCut-2.0/releases/latest, numeric semver compare, notes from the release body. The app NEVER installs itself silently. The toggle means "check on startup" (DEVIATION 1: this card's label reads "Check for updates on startup"). available = badge "Update available", "v2.0.1 · ≈ NN MB" + "What's new", primary button "Download update" that opens the installer asset URL in the default browser. upToDate = "You're on the latest version."
- yt-dlp: GitHub yt-dlp/yt-dlp latest release, numeric compare (2026.08.19 equals 2026.8.19), installed version from `yt-dlp --version`. Never use `yt-dlp -U`. Download the yt-dlp.exe asset to a temp folder with real progress; verify its SHA-256 against the release's SHA2-256SUMS when present; run `--version` on the new file and require it to match the release; keep the old binary as .bak; swap in ONLY when the queue is idle (otherwise state waitingForIdle: "Will install when downloads finish"); restore the old one if anything fails. "Cancel update" aborts, deletes temp files, returns to available. The binary lives in YOUCUT_HOME/bin (first run copies the bundled one from resources/bin) with a manifest JSON next to it (tool, version, source, sha256, installedAt). Toggle ON = at startup (1h cooldown) and after extractor-type download failures, check and update in the background when idle. Toggle OFF = after such a failure show a toast with an "Update" action instead.
- FFmpeg: same source and build flavor as scripts/fetch-binaries (record the flavor in the manifest). Download the zip, extract ffmpeg.exe and ffprobe.exe to temp, run `-version` on both, swap both together when idle, keep .bak. Flag "Update available" only if the latest build is at least 14 days newer than the installed one (the source publishes daily builds; otherwise it would nag daily). "New build YYYY-MM-DD · ≈ size" comes from the real asset. "What's new" opens the release page externally if there are no notes. Default toggle: OFF. Installed version string comes from the first line of `ffmpeg -version`.
- Common: "Check all for updates" runs the checks in parallel and shows a spinner; the per-card buttons check one tool. "Last checked" = the last completed check-all, with relative formatting ("today, 14:02", "yesterday, 09:30", "12 Nov, 09:30"). Cache GitHub responses with ETag; minimum 5s between manual checks; offline and rate-limit cases show a calm message and Retry, never a raw error. Execute nothing downloaded except `--version` for verification. Render release notes as sanitized text (no raw HTML). The sidebar status pill mirrors "Updating yt-dlp..." / "Update available".

### APPEARANCE
- Radio group Dark / Light / System, persisted. System follows Windows via nativeTheme and updates live. Theme = a data-theme attribute on <html> with CSS variables, applied before first paint (set BrowserWindow backgroundColor; no flash).
- There is no light design. Derive a light token set from the dark tokens (same accent), apply it to EVERY existing page, and give me light screenshots of all pages for approval. If I don't approve, ship with Light and System disabled and labelled "Soon" (feature flag FEATURE_LIGHT_THEME).

### AGE-RESTRICTED AND PRIVATE VIDEOS (cookies)
- Applies to every platform (YouTube now; Instagram/Facebook adapters use it later).
- "Browser for cookies": None, Chrome, Edge, Firefox, Brave, Opera, Vivaldi, Chromium. Choosing a browser clears the file and vice versa (one active source). On choosing a browser run a cheap dry-run through yt-dlp's cookie loader and show a one-line status under the field ("Checking...", "Cookies can be read", or the reason, e.g. "Chrome may block access while it is open: close it or use a cookies.txt file"). Never read, show or log cookie contents.
- cookies.txt: Browse (file dialog), validate Netscape format (header line or 7 tab-separated fields), inline error when invalid, store ONLY the path (never copy or upload). "Clear" removes the stored path, never the user's file. If the file later disappears show "File not found" beside the field.
- Use: try WITHOUT cookies first; if the failure is login / age / private / members-only, retry once WITH cookies; for content that always needs login (Instagram and Facebook stories) pass cookies up front. Failure messages link to this card.
- DEVIATION 2: add one small muted line under the card text: "Used for YouTube, Instagram and Facebook. A secondary account is safer: automated access can get an account rate-limited."

### DOWNLOADS
- Default output folder: field + Browse (directory dialog); validate exists and is writable, otherwise an inline error and keep the old value. Default = the Windows Downloads folder. It is the starting folder for every platform page; each page remembers the last folder the user chose there (stored per platform).
- Concurrent download fragments: stepper 1-32 (clamp, hold-to-repeat), default 8 (the design's 16 is a mock value), passed as --concurrent-fragments. Helper: "More fragments download faster."
- Default video format: MP4 / MOV (GIF stays a per-download choice); it feeds the output chips on every page.
- Default trim mode: Auto (recommended) / Fast (keyframes) / Exact (slower). Auto = Exact when the source is 10 minutes or shorter, otherwise Fast. The page's "Frame-accurate" toggle starts ON only when the default is Exact; OFF means "use the default mode" (Auto resolves as above, Fast stays Fast); ON forces Exact.

### ABOUT
Real version rows (YouCut, yt-dlp, FFmpeg; add gallery-dl when present). FFmpeg value monospace and selectable. "Copy diagnostics" copies versions, the last 200 log lines, the last command and the settings (cookie path and URL query strings redacted), then shows a toast "Diagnostics copied". DEVIATION 3: add a small row of text links under it: "Licenses" (opens THIRD_PARTY_NOTICES), "GitHub", "Report an issue".
(If user replies "exact only", remove all three deviations.)

### PERSISTENCE AND IPC
- settings.json under YOUCUT_HOME with schemaVersion 1. Changes apply immediately (no Save button); debounced atomic writes (temp file + rename). A corrupt file is moved to settings.json.corrupt and defaults are used, with a toast. Defaults:
    appearance.theme "dark"
    downloads.defaultFolder (Windows Downloads), downloads.lastFolderByPlatform {}, 
    downloads.concurrentFragments 8, downloads.defaultVideoFormat "mp4", 
    downloads.trimMode "auto"
    cookies.browser "none", cookies.file null
    updates.app.checkOnStartup true, updates.ytdlp.autoUpdate true, 
    updates.ffmpeg.autoUpdate false, updates.lastCheckedAt null (+ per-tool timestamps)
    notifications.mode "queue", notifications.onlyWhenBackground true, 
    notifications.onFailure true (keys only, no UI yet)
- Typed IPC (contextBridge): settings:get, settings:patch, updates:getState, updates:check(tool|all), updates:apply(tool), updates:cancel(tool), event updates:state. Validate payloads; register each listener once.
- Accessibility: visible focus ring, role=switch/radiogroup/listbox, full keyboard use, respect prefers-reduced-motion.

### FIXTURE AND TESTS
- Dev-only fixture mode (env YOUCUT_FIXTURE=settings-design, unreachable in production builds) that renders exactly the design's mock state: frozen clock (2026-11-13 14:30) so "today, 14:02" shows; YouCut up to date; yt-dlp updating at 64% / 5.2 MB/s "Downloading v2026.11.12"; FFmpeg update available (2026-11-12, ≈ 82 MB); toggles ON / ON / OFF; Dark; fragments 16; the same folder and version strings. Also a mock updater (env YOUCUT_MOCK_UPDATES=<scenario>) for states that are hard to trigger.
- GATE 1 (visual): Playwright screenshot at 1440x1100, deviceScaleFactor 1, pixel-diffed against the PNG. Report the % of differing pixels, attach side-by-side and diff images, list every difference you could not remove, iterate up to 5 times. Also give screenshots at 1180x800 and 1040x720.
- GATE 2 (states): screenshots of YouCut (checking, up to date, available, error); yt-dlp (up to date, updating, waitingForIdle, error, just updated); FFmpeg (available, updating, up to date); Appearance in all three options (plus light screenshots of all pages if enabled); cookies (none, browser OK, browser error, file valid, file invalid, file missing); stepper at 1 and 32; an invalid folder; the diagnostics toast.
- GATE 3 (real behaviour, always in a temp YOUCUT_HOME, never my real data): 
  a) put an OLD yt-dlp release (downloaded from GitHub) into the data bin folder, click "Check for updates" on the yt-dlp card, and show real progress, the checksum verification, `--version` afterwards and the swap;
  b) start a download, then trigger an update: it must wait for idle and install after;
  c) "Cancel update" mid-download leaves the old binary intact and no temp files;
  d) go offline: a calm error and Retry works;
  e) set a cookies.txt and show the yt-dlp command contains --cookies (path redacted in the log);
  f) change each default and show the Download page picks it up;
  g) restart the app: everything persisted;
  h) corrupt settings.json: recovery works.
- Regression: the P3 flows still pass; closing the window mid-update leaves no yt-dlp/ffmpeg/app processes and no temp files; `git status` clean.
