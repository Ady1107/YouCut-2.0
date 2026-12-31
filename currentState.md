# YouCut v2.0 — Current Project State (`currentState.md`)

> **Note**: This file is maintained locally and updated with every update, feature, and architectural change in the project.

---

## 📌 Executive Summary
- **Project**: YouCut v2.0 — Windows desktop video & audio clipper (YouTube, Instagram, Facebook).
- **Core Principle**: Zero Python/Qt in the UI. Pure Electron 33 + TypeScript + React 18 frontend orchestrating standalone native Windows binaries (`yt-dlp.exe`, `ffmpeg.exe`, `ffprobe.exe`).
- **Current Branch**: `dev` (feature branch `feat/queue-v2-playlist` merged into `dev`).
- **Current State**: **Queue Redesign, YouTube Playlist, Rate-Limit IP Protection, History Grouping & Native Binary Updaters Completed & Verified**.
  - All mockups from design images (`media_1794726208336_ebcfad2e.png` for Queue board and `media_1794726208335_fe5e20f6.png` for YouTube Playlist board) strictly matched.
  - Multi-concurrency (1–3), rolling 3s speed measurement, 21-sample sparkline history buffer, auto-retry with exponential backoff (2s, 8s, 30s), drag-and-drop queue reordering (`@dnd-kit`), atomic debounced JSON persistence to `%APPDATA%\YouCut2\queue.json`.
  - YouTube Playlist downloader: `yt-dlp --flat-playlist -J`, virtualized list for 500+ items (`@tanstack/react-virtual`), range selection inputs with shift-click support, zero-padded numbering `<NN> - <title>`, playlist folder creation, archive file deduplication (`%APPDATA%\YouCut2\archives\<playlistId>.txt`), size estimation.
  - **YouTube Rate-Limit & IP Ban Protection**: Passes browser cookies (`--cookies-from-browser` / `--cookies <file>`), desktop User-Agent, and gentle playlist batch pacing (`--sleep-requests 2`, `--sleep-interval 2 --max-sleep-interval 5`) to prevent 429 triggers. Tuned safety cooldown backoff (30s -> 60s -> 180s) with `!` info tooltip explaining IP ban prevention and an instant "Resume now" action.
  - **History Tab Playlist & Shorts System (Image 4 format)**: Extended `HistoryRecord` with `groupId`, `groupTitle`, `indexInGroup`, `totalInGroup`. Renders collapsible `HistoryGroupCard` with header badges, total size, 100% progress line, item index, checkmarks, file sizes, Show in Folder, and Play File actions. Fixed History tab auto-refresh on route switch (`currentRoute === 'history'`), real-time IPC notification (`history:updated`), window focus listeners, and manual refresh buttons.
  - **Resolution & Format Selector Fix**: Dynamically matches user quality selection (e.g. `480p`, `720p`, `360p`) in `src/main/download/queue.ts` via `-f bestvideo[height<=${height}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${height}]+bestaudio/best[height<=${height}]/best` and `--audio-quality <kbps>K` for audio-only downloads, ensuring requested resolutions are strictly respected instead of defaulting to 1080p.
  - **Real Native Binary Updaters (FFmpeg & yt-dlp)**: Replaced prototype UI and dummy handlers with real streaming HTTP downloaders for `yt-dlp` and `ffmpeg` (Gyan.dev/GitHub releases), real-time byte progress & speed calculation, atomic installation in `YOUCUT_HOME/bin/`, and version verification. Implemented the SPEC 14-day threshold rule in `checkFfmpegUpdate` comparing remote build dates against local installed timestamps to prevent infinite update loops.
  - **Windows x64 NSIS Installer & Custom App Icon (`feat/windows-installer`)**:
    - Added `scripts/prepare-icons.ps1` generating `build/icon.ico` (9 frames from `icon/YouCut.ico`: `16..256 px`), `build/icon-{16..1024}.png`, `src/renderer/public/favicon.ico` + `icon.png`, and `src/renderer/src/assets/youcut-icon.png` directly from `icon/YouCut.png` (`2048×2048`).
    - Wired `APP_ID` (`com.ady1107.youcut`), `app.setAppUserModelId`, `BrowserWindow` `icon` (`nativeImage.createFromPath`), `mainWindow.setIcon(...)`, `mainWindow.setAppDetails({ appId, appIconPath, appIconIndex: 0 })`, `Notification` `icon`, Sidebar/Settings/About logos, favicon, and `shell:open-notices` (`THIRD_PARTY_NOTICES.md`); removed redundant online Google Fonts links from `src/renderer/index.html`.
    - Added `ensureBundledBinariesInUserHome()` in `src/main/config/paths.ts` to seed `yt-dlp.exe`, `ffmpeg.exe`, `ffprobe.exe`, and `deno.exe` from `process.resourcesPath/bin` into `YOUCUT_HOME/bin` on first run without overwriting user-updated binaries.
    - Fixed YouTube preview Error 153 and IFrame API `postMessage` controls in packaged builds by serving `out/renderer` over a loopback HTTP server (`http://127.0.0.1:47821` with ephemeral fallback, preserving `settings.json` + `localStorage`) plus `onLoad` `listening` handshake and `Referer` fallback (verified inside installed `YouCut.exe`: 44 live events, play `1`, seek `122.36s`, speed `1.5×`, volume `40`, pause `2`, theme persisted across reload).
    - Added single `process.resourcesPath/bin` layout and version-aware upgrade seeding (`parseBinaryVersion`, `compareBinaryVersions`, `shouldReplaceUserBinary`) with `.bak` rollback in `paths.ts`; added `swapBinarySafely` rollback in `updates.ts` for Smart App Control/policy-blocked unsigned updates; added GPLv3 corresponding source URLs in `THIRD_PARTY_NOTICES.md` and `resources/licenses/FFMPEG-LICENSE.txt`.
    - Configured `electron-builder.yml` with `signExts` exclusions so built-in signing covers app/installer/uninstaller while `scripts/sign-binaries.mjs` signs only unsigned `resources/bin` binaries and verifies `--version`/`-version` afterward; committed `icon/` and `build/icon*` on `feat/windows-installer`.
    - Built `dist/YouCut-Setup-2.0.0.exe` (`198,366,715` B / `189.18 MB`, SHA-256 `8DC9708D82A8EDC59F24835CE6A283563838D7D0D4DE4F9D4F4186ECEB2BD57A`, unsigned), `30/30` unit tests passing, verified install/uninstall (`%APPDATA%\YouCut2` `22` top-level / `612` recursive items preserved, matching backup).
  - **Release `v2.1.0` (`feat/windows-installer`)**:
    - **Instagram Reels Downloader**: Added `src/shared/instagram.ts`, `instagram:fetch-info` IPC (`yt-dlp` + bundled `deno` + `PYTHONIOENCODING=utf-8`), vertical short-side resolution labels (`1080×1920` → `1080p`), progressive MP4 `<video>` preview with thumbnail fallback and auto-pause on tab switch, `Video | Audio only` toggle + `MP4`/`MOV` & `MP3`/`M4A`/`WAV` formats + quick `Download audio only (MP3)` button, platform-specific default folder (`Downloads\YouCut\Instagram`), and Home card marked `Available`.
    - **Removed Age-restriction & Cookies Feature**: Removed the `"Age-restricted and private videos"` Settings card, browser/file cookies IPC handlers & preload bridge methods, `--cookies`/`--cookies-from-browser` flags across `index.ts`, `playlist.ts`, and `queue.ts`, and `cookies` schema from `settings.ts`; rebalanced Settings layout (`Appearance | About` top row + full-width `Downloads` card) and fixed active Appearance card contrast in Light mode (`bg-accent-tint`).
    - **Queue & History Platform Colors & Filters**: Added shared `src/renderer/src/utils/platform.ts` and `src/renderer/src/components/PlatformFilterTabs.tsx` (`All | YouTube | Instagram | Facebook`, active tab tinted in platform color); updated all 5 Queue cards (`DoneCard`, `ActiveItemCard`, `WaitingCard`, `FailedCard`, `PlaylistGroupCard`) and `History.tsx` badges/filters with platform colors and icons; added `localStorage`-persisted platform filtering in `Queue.tsx` with scoped status counts.
    - Built `dist/YouCut-Setup-2.1.0.exe` (`198,370,148` B / `189.18 MB`, SHA-256 `E869868B94FC71921B8DFA30CFBAAB57A5DB58DDE51EDD5CA95CDDE36E7B70A5`, unsigned), `40/40` Vitest tests passing, `typecheck:node`/`typecheck:web`/`electron-vite build` exit `0`.
  - **Release `v2.2.0` (`feat/windows-installer`) — Internal Self-Updater & Sidebar Red Dot**:
    - Replaced `shell.openExternal` for `youcut` updates in `src/main/config/updates.ts` with full internal streaming download (with backpressure handling) into `%TEMP%\YouCut-Update`, PE `MZ` header + exact byte size + streaming SHA-256 digest verification (from GitHub API `asset.digest`), active-download `waitingForIdle` guard, and detached silent NSIS installer (`/S`) with automatic relaunch + log (`%APPDATA%\YouCut2\update.log`).
    - Upgraded the YouCut update card in `src/renderer/src/routes/Settings.tsx` with live `downloading` progress bar (`%` + `MB/s`), `Cancel update`, `waitingForIdle`, `installing`, and `error` (with fallback `"Open release page"` link) states.
    - Updated `Sidebar.tsx` Settings indicator to a crisp red dot (`bg-status-danger ring-2 ring-sidebar`) when a YouCut update is `available`, `downloading`, `waitingForIdle`, or `installing`.
    - Built `dist/YouCut-Setup-2.2.0.exe` (`198,372,165` B / `189.18 MB`, SHA-256 `A6F4BED0E07FD439F5F8411AB4D9266ECA230FE5116721114088F246A5809DE0`, unsigned), `43/43` Vitest tests passing.
  - **Release `v2.3.0` (`feat/windows-installer`) — Facebook Downloader & WhatsApp MP4 Compatibility**:
    - **Facebook Downloader Tab**: Added `src/shared/facebook.ts`, `FacebookMediaInfo` in `src/shared/types.ts`, `facebook:fetch-info` IPC handler in `src/main/index.ts` (using `yt-dlp` + bundled `deno` + `PYTHONIOENCODING=utf-8`, no cookies), Facebook login error classification in `src/main/download/errors.ts`, `fetchFacebookInfo` in `src/preload/index.ts`, full `src/renderer/src/routes/Facebook.tsx` (landscape Watch `16:9` & vertical Reel `9:16`, `Video | Audio only` toggle, `MP4`/`MOV` & `MP3`/`M4A`/`WAV`, quick `Download audio only (MP3)`, Dark + Light themes, compact above-fold spacing), and updated `Home.tsx` Facebook card to `Available` / `Open Downloader`.
    - **WhatsApp-Compatible MP4 Normalization (Instagram & Facebook)**: Diagnosed real Instagram Reel (`HE-AAC` audio profile `extradata_size: 4` rejected by WhatsApp as unsupported/dangerous). Added `src/main/download/whatsappCompat.ts` (`hasMoovBeforeMdat`, `assessWhatsAppMp4Compatibility`, `buildWhatsAppCompatArgs`, `ensureWhatsAppCompatibleMp4`) and hooked it into `src/main/download/queue.ts` before `validateOutputWithFFprobe` for fresh Instagram/Facebook `.mp4` downloads — fast `-c:v copy` + `AAC-LC` (`aac_low`, 44.1 kHz stereo) + `+faststart` for `HE-AAC`, full `libx264` Main@L4.1 `yuv420p` transcode for `VP9`/`AV1`/`10-bit`, zero-touch no-op when already compliant.
    - Added `test/facebook.test.ts` (10 tests) and `test/whatsapp-compat.test.ts` (7 tests including real FFmpeg end-to-end test); built `dist/YouCut-Setup-2.3.0.exe` (`198,361,974` B / `189.17 MB`, SHA-256 `E64B19E38D292560826666A50A318555E726F12216CA7B152DA54441A8A13480`, unsigned), `60/60` Vitest tests passing.
  - **Release `v2.4.0` (`feat/windows-installer`) — Queue/History Filter Redesign, Copy Video Link & Dev-Mode Updater Fix**:
    - Redesigned Queue & History filter bars with shared `src/renderer/src/components/SortDropdown.tsx` (`Newest first`, `Oldest first`, `Title A–Z`, `Title Z–A`, `Largest first`, `Smallest first`, persisted in `localStorage`), segmented coral active pill `FilterTabs.tsx` (`All | Active | Done | Failed`), rounded-full platform pills `PlatformFilterTabs.tsx` (`All platforms | YouTube | Instagram | Facebook`), live search (`Search by title...`), dynamic Queue header subtitle (`All done · N files · nothing waiting`), `X of Y shown` counter, and `960px` search-bar height fix (`shrink-0 w-full lg:w-auto lg:flex-1`).
    - Added **Copy video link** icon button (`LinkIcon` → green `CheckIcon` + toast via `writeClipboardText`) to both standalone History video cards and playlist/shorts child video rows.
    - Fixed `src/main/config/updates.ts` so clicking `Update now` in dev mode runs the full internal streaming download + PE `MZ` + byte-size + SHA-256 verification and silently installs (`/S`) into `%LOCALAPPDATA%\Programs\YouCut\YouCut.exe` with `exit $exitCode` propagation instead of showing a dead-end dev-mode error loop; packaged mode continues wait-for-PID + silent install + relaunch.
    - Built `dist/YouCut-Setup-2.4.0.exe` (`198,364,786` B / `189.18 MB`, SHA-256 `9D4DC58C6EBE6B12D141AE71DD4E9A72E2CEDE67EB0328C6E3E8CA7C24F94AB5`, unsigned), `60/60` Vitest tests passing.
  - **Release `v2.4.1` (`feat/windows-installer`) — Settings Signature Footer**:
    - Added subtle, theme-aware `"Made with ❤️ by SHUBH"` footer pill at the bottom of `src/renderer/src/routes/Settings.tsx` (fading hairline divider, Space Grotesk tracked `SHUBH`, reduced-motion-safe hover heart pulse).
    - Built `dist/YouCut-Setup-2.4.1.exe` (`198,365,698` B / `189.18 MB`, SHA-256 `0EA4ABA578FE7D014743D41570161DE9BEF165E81BD654CD3B25D045405E2CCC`, unsigned), `60/60` Vitest tests passing.
  - **Release `v2.4.2` (`feat/windows-installer`) — Packaged In-App Self-Updater Launcher Fix**:
    - Diagnosed real `v2.4.0 → v2.4.1` failure: `YouCut-Setup-v2.4.1.exe` (`198,365,698` B) and `apply-update.ps1` were written cleanly, but `update.log` was never created because Node/Electron's `spawn('powershell.exe', ..., { detached: true, stdio: 'ignore', windowsHide: true })` silently exits `0` on Windows without executing the script.
    - Added `buildDetachedPsLaunchCommand` using a short-lived non-detached launcher running `Start-Process -FilePath 'powershell.exe' -ArgumentList (... -File "...") -WindowStyle Hidden` (verified to survive immediate `process.exit(0)` even with spaces and apostrophes in paths); added `logDir` creation and sibling `YouCut.exe` exit polling before NSIS `/S` runs; guarded `app.quit()` so the app never quits if the launcher errors.
    - Built `dist/YouCut-Setup-2.4.2.exe` (`198,366,388` B / `189.18 MB`, SHA-256 `13AB7D789F657BF87937C2BE30A58A5EE19E45E1F7AA7E767E2D1D1A2AA9ECE5`, unsigned), `60/60` Vitest tests passing.
  - **Release `v2.4.3` (`feat/windows-installer`) — Real-Time Missing-File Detection & Settings Polish**:
    - Added live `fileExists` computation (`getAllWithExistence`), debounced `fs.watch` directory watching (`startWatching`/`stopWatching`), and `removeMissing()` to `src/main/download/history.ts`; wired `history:remove-missing` IPC and immediate refresh broadcast on missing `shell:open-folder`/`open-file` in `src/main/index.ts` and `src/preload/index.ts`.
    - Updated `src/renderer/src/routes/History.tsx` with live `N missing` badge, one-click `Remove missing (N)` button, `Missing on disk` / `Missing` row pills, strikethrough path, disabled `Show in folder`/`Play file`, and preserved `Copy link` action.
    - Renamed `"Update automatically on startup"` → `"Check for updates on startup"` on all 3 Settings update cards and migrated `yt-dlp`/`FFmpeg` `Update available` badges and card controls to semantic CSS tokens (Light theme contrast fix).
    - Built `dist/YouCut-Setup-2.4.3.exe` (`198,367,901` B / `189.18 MB`, SHA-256 `FF154F11B8BB9AB63A5E7CD84742D7462005D948369B5E40BF49234AD0EFF525`, unsigned), `61/61` Vitest tests passing.
  - **Release `v2.5.0` (`feat/windows-installer`) — History & Home Thumbnails, YouTube WhatsApp Toggle, Completion Sound & Low Disk Warning**:
    - **History & Home Thumbnails**: Added `src/shared/thumbnail.ts`, cached 320px local frame extraction (`getOrCreateVideoThumbnail`, max 2 concurrent `ffmpeg` jobs, cleanup on delete/clear/removeMissing) in `src/main/download/history.ts`, `history:get-thumbnail` IPC, and shared `src/renderer/src/components/MediaThumbnail.tsx` used by both standalone History cards (playlists untouched) and Home `Recent Downloads` (`size="sm"`, duration badge, missing-file dim, platform icon fallback); removed duplicate local `PLATFORM_STYLES` in `Home.tsx`.
    - **YouTube WhatsApp-Compatible MP4 Toggle**: Added `downloads.whatsappCompatYouTube` (default `false`) in `src/main/config/settings.ts`, hooked into `src/main/download/queue.ts` (Instagram & Facebook remain always enabled), and added a switch inside Settings → Downloads.
    - **Completion Sound Toggle**: Added `downloads.completionSound` (default `true`), Web Audio API chime helper (`src/renderer/src/utils/sound.ts`), and status-transition trigger in `src/renderer/src/context/QueueContext.tsx` (never plays on initial load).
    - **Low Disk Space Warning**: Added `src/main/download/diskSpace.ts` (`fs.statfsSync`, `1 GB` floor / `estimated + 250 MB` buffer) and `system:check-disk-space` IPC; surfaced live amber banner + confirm prompt in `PlaylistView.tsx` and toast warnings from `queue.ts` bridged via `onQueueToast` in `AppShell.tsx`.
    - Fixed duplicate toggle block in `Settings.tsx` so each switch renders exactly once inside Downloads.
    - Added `test/disk-space.test.ts` (6 tests); `68/68` Vitest tests passing; verified via Playwright Dark/Light screenshots (`CONSOLE_ERRORS: []`).
    - Built `dist/YouCut-Setup-2.5.0.exe` (`198,371,687` B / `189.18 MB`, SHA-256 `10FC890843736D69C6048AD2AF9E03521E949A21E0F9136DA10F8F27EEDABE62`, unsigned).
  - **YouTube Player Auto-Pause on Tab Switch**:
    - Added a `useEffect` in `src/renderer/src/routes/YouTube.tsx` that immediately clears `isSelectionPlayingRef`, sets `isPlaying(false)`, and sends `pauseVideo` via `postMessage` to the embedded YouTube iframe whenever `currentRoute !== 'youtube'` or `activeSubTab !== 'video'`.
  - **Home Tab Live Recent Downloads & Token Overhaul**:
    - Replaced the hardcoded empty-state placeholder in `src/renderer/src/routes/Home.tsx` with live `window.api.getHistory()` loading (auto-refreshing on `history:updated`, window focus, and navigating back to `home`).
    - Displays the 5 newest downloads with platform-tinted icon tiles, playlist badge, format/quality, clip range or full video label, decimal SI file size, relative timestamps, `Folder`/`Play` quick actions, and a `View all (N) →` link to History.
    - Converted hardcoded dark-only colors to semantic tokens and made the quick-paste bar, platform cards, and scroll layout responsive across `1440×900` (dark/light) and `960×640` (dark) with zero overflow and zero console errors.
  - **Queue Newest-First Insertion Ordering**:
    - Changed `src/main/download/queue.ts` (`addItem`, `addGroup`, `initFromStorage` missing-ID recovery) and `src/renderer/src/routes/Queue.tsx` fallback assembly from `push` to `unshift` so every newly added video, clip, or playlist card appears at the very top of Download Queue while preserving playlist child order and drag-and-drop reordering.
    - Added unit test verifying `[newestGroup, secondItem, firstItem]` ordering in `test/queue-playlist.test.ts`.
  - **Download History UI Polish & Interactive Overhaul**:
    - Redesigned `src/renderer/src/routes/History.tsx` using 100% semantic CSS-variable tokens (Dark + Light themes) with zero feature changes.
    - Added full-edge scroll wrapper, 4-stat overview KPI strip (`Downloads`, `Playlists`, `Total size` via decimal SI `formatBytes`, `Latest`), search clear (`×`) button, smart `"No matching downloads"` filter state, and segmented platform filter tabs with live counts and sliding `framer-motion` active pill (`layoutId`).
    - Replaced standalone flat slabs with platform-tinted icon tiles and inset path/action bars; fixed curved row border artifacts inside playlist cards using flat hairline dividers (`border-b border-divider`), sorted playlist children ascending by `indexInGroup`, and added smooth clickable collapse/expand animations honoring `useReducedMotion()`.
    - Verified via `27/27` Vitest tests, `typecheck` + `electron-vite build`, and Playwright screenshots across `1440×900` (dark/light/collapsed) and `960×640` (dark) with zero overflow and zero console errors.
  - **YouCut GitHub App Update Flow & Test Release**:
    - Added `isNewerSemver` & `evaluateYouCutRelease` helpers in `src/main/config/updates.ts` with proper `404` (`No release published`), HTTP error, and timeout (`AbortSignal.timeout(10000)`) handling so fake updates are never shown.
    - Wired real startup update check in `src/main/index.ts` (3.5s delay after launch, respecting `checkOnStartup` / `autoUpdate` toggles and skipped during tests).
    - Updated `Settings.tsx` `YouCut` card to use semantic warning tokens, show `New version`, release date, expandable `What's new` release notes, and toast feedback when opening the GitHub release page; added an update indicator dot on `Settings` in `Sidebar.tsx`.
    - Added unit tests for `isNewerSemver` and `evaluateYouCutRelease` in `test/history-updates.test.ts`.
  - **Queue & YouTube Clipper Responsive UI & Token Overhaul**:
    - Lowered window minimum dimensions in `src/main/index.ts` from `1040×720` to `960×620` and made `Sidebar.tsx` responsive (`w-[195px] xl:w-[216px]`).
    - Replaced hardcoded dark-only hex colors across `Sidebar.tsx`, `Badge.tsx`, `Queue.tsx`, `PlaylistGroupCard.tsx`, and `YouTube.tsx` with semantic CSS-variable tokens from `src/renderer/src/styles/tokens.css`, added `color-scheme: dark`/`light` for native form controls, and replaced `FullVideoCheckbox`'s broken `border-border-gray` class with `border-border-muted`.
    - Fixed `Queue.tsx` `Waiting · #N` rank numbering (using a dedicated `waitingRank` counter instead of global card index), prevented `FilterTabs` and overview strip vertical squishing via `flex-none shrink-0`, made `PlaylistGroupCard` header stack cleanly below `xl` (`1280px`) with crisp theme-aware checkboxes (`role="checkbox"`), and added responsive wrapping on `UrlBar.tsx`, `ActiveItemCard.tsx`, `WaitingCard.tsx`, `DoneCard.tsx`, and `FailedCard.tsx`.
    - Switched `YouTube.tsx` main layout to a responsive CSS Grid (`grid-cols-1 lg:grid-cols-[minmax(0,1fr)_296px] xl:grid-cols-[minmax(0,1fr)_316px]`), converted `Frame-accurate · slower` to an accessible `role="switch"` toggle pill with wrapping controls, added `fullWidth` `Video | Audio only` toggle, `Browse` text button, and side-by-side `Add to queue` + primary `Download clip` buttons matching the reference design.
    - Verified `12/12` Playwright overflow checks (`scrollWidth <= clientWidth`) across `1440×900`, `1040×720`, and `960×640` in both Dark and Light themes, `26/26` Vitest tests, strict TypeScript typecheck, and `electron-vite build`.
  - **Playlist UI Redesign & Fake-Update Prevention**:
    - Redesigned `SegmentedToggle.tsx` (`role="tablist"`/`tab`, generous padding & spacing, `fullWidth` option, semantic tokens) fixing the squished `Video | Playlist` button in both dark and light themes.
    - Redesigned `PlaylistView.tsx`, `PlaylistList.tsx`, `SwitchRow.tsx`, `UrlBar.tsx`, and `Button.tsx` to match the Playlist reference design (layered stacked playlist tile, accessible `Select all`, pill `Range` inputs, clean hairline 52px virtualized rows with `Ctrl+A`/keyboard nav, custom styled dropdown, side-by-side `Add to queue` + `Download N videos`, quality-aware decimal SI size estimates, 8-row shimmer loading skeleton, clean `—` for missing Shorts durations, and `key={playlistInfo.id}` reset on new playlist fetch).
    - Fixed `src/main/config/updates.ts`: awaited real binary version reads (`--version` / `-version`) before comparing against GitHub, added semver comparison (`shouldFlagFfmpegUpdate`) for FFmpeg release builds (`9.1` vs `9.1` -> `upToDate`), persisted `ffmpegInstalledBuildDate`/`ffmpegLastUpdated`/`ytdlpLastUpdated`, cleared stale `targetVersion`/`newBuildDate` when `upToDate`, and synced `Settings.tsx` badges (`whitespace-nowrap shrink-0`), `YouCut` card, `About` versions, and `diagnostics:get` to real detected versions.
  - **Download Speed, Hang & Playlist Smoothness Fixes**:
    - Forced IPv4 (`-4`) by default in `queue.ts`, `playlist.ts`, and `index.ts` (with automatic retry fallback without `-4` on IPv6-only networks) to eliminate Indian/dual-stack IPv6 `googlevideo.com` connection timeouts that hung downloads at 0% for >120s.
    - Added `src/main/download/formatSelector.ts` preferring direct HTTPS DASH streams (`proto:https`) and orientation-aware `-S res:<H>,proto:https,ext:mp4:m4a,vcodec:h264` — fixing vertical Shorts matching wrong resolutions (`240p` or `4K 62 MB`) and preventing slow `m3u8` Premium HLS `f616` (~293 MB, HTTP 403) selections.
    - Fixed `Settings.tsx` miswiring `concurrentFragments` (1–32) to `setQueueConcurrency` (max simultaneous downloads = 3); added `queue:set-concurrent-fragments` IPC and initialized `concurrentFragments` from persisted settings so playlists stay strictly sequential (1 active at a time).
    - Removed hardcoded `--sleep-requests 2` (which stalled every playlist video for 16–25s in `Preparing`) and replaced with a smooth 1.5s inter-video delay inside `queue.ts`; removed stale hardcoded Chrome/131 `--user-agent`; added `--socket-timeout 15` and exponential retry flags; switched playlist archives to stable `playlistId` and treated archive skips as clean `Done` (`Skipped (already downloaded)`).
    - Fixed `HTTP 403` triggering global queue cooldowns (retries once with `player_client=tv,android_vr,web`), fixed immediate zero-delay retry bug (`retryNotBefore`), added line-buffered stdout/stderr parsing, guarded `close` handlers against paused/replaced process races, and respected `trimMode` + source `durationSec` for clips.
  - **Gate 2 Follow-ups & Queue Accuracy Fixes**:
    - Fixed orphaned playlist child items left by `cancelItem(groupId)` and added startup orphan pruning in `queue.ts` (pruned 3 dangling items from `%APPDATA%\YouCut2\queue.json`).
    - Unified all sizes/speeds to **decimal SI (base 1000)** via `src/shared/format.ts` with a single per-item smoothed EMA speed source (`itemSpeedTrackers`) so overview strip and active cards always match; fixed idle/paused ETA showing `—` instead of `calculating...` and removed fake 40 MB default remaining bytes.
    - Fixed `PlaylistGroupCard` counters to explicitly display `paused`, `DoneCard` relative timestamps (`44d ago`/`1mo ago` instead of `1059h ago`), single percent display and clip-length thumbnail badge on `ActiveItemCard`/`WaitingCard`/`DoneCard`, ffmpeg clip Resume tooltip (`Resume (FFmpeg clips restart from 0%)`), and stderr details accordion + copy on `FailedCard`.
    - Added dynamic JS runtime detection (`detectJsRuntime`) with missing-runtime warning logs in `src/main/index.ts` and `Settings.tsx` (`Deno 2.9.8 (bundled)`), plus `YOUCUT_DOWNLOADS_DIR` env override for isolated temp-folder test hygiene.
  - **Graphics & Startup Crash Fix**: Replaced conflicting `--disable-gpu` and `--disable-software-rasterizer` CLI switches with safe `app.disableHardwareAcceleration()` in `src/main/index.ts`, eliminating the Chromium `ContextResult::kFatalFailure: Failed to create shared context for virtualization` fatal error during app launch while preserving software rasterization fallback.
  - Dark and Light themes with ≥4.5:1 text contrast and semantic CSS tokens in `tokens.css`.
  - 195px sidebar preserved; offline bundled typography (`@fontsource/inter`, `@fontsource/space-grotesk`).

---

## 🛠 Tech Stack Involved

| Category | Technology | Version | Purpose |
| :--- | :--- | :--- | :--- |
| **Desktop Runtime** | Electron | `33.4.11` | Cross-process desktop shell (`contextIsolation: true`, isolated preload bridge) |
| **Frontend Framework** | React | `18.3.1` | Reactive UI component tree, hooks, and context |
| **Language** | TypeScript | `5.7.2` | Strict end-to-end type safety across Node main, preload, and React web |
| **Bundler & Build Tool**| `electron-vite` + Vite | `2.3.0` / `5.4.21` | Fast HMR in dev, optimized SSR main/preload & web production bundles |
| **Styling & Design System**| Tailwind CSS | `3.4.15` | Semantic CSS tokens (`tokens.css`) bound to CSS custom properties |
| **List Virtualization** | `@tanstack/react-virtual` | `3.14.26` | High-performance virtualized 52px rows for 500+ playlist entries |
| **Drag and Drop Reordering**| `@dnd-kit/core` + `sortable` + `utilities` | `6.3.1` / `10.0.0` | Accessible pointer & keyboard drag-to-reorder for queue cards |
| **Layout Animations** | `framer-motion` | `14.14.0` | Smooth layout transitions and list item insertion/removal |
| **Bundled Offline Fonts** | `@fontsource/inter` + `@fontsource/space-grotesk` | `5.3.0` | Bundled web fonts for zero-network offline typography |
| **Media Downloader** | `yt-dlp` | `2026.10.26` | Streaming extraction, flat-playlist JSON, format selection, section clipping |
| **Media Codecs & Validator**| `ffmpeg` + `ffprobe` | `7.1-essentials` | Transcoding, keyframe generation, duration and stream validation |
| **Unit Testing** | Vitest | `2.1.8` | Blazing-fast unit tests for queue data structures, errors, and playlist parsing |
| **E2E & Screenshot Verification**| Playwright | `1.49.0` | Automated headless verification screenshots across dark and light themes |

---

## 📁 Project Architecture & Directory Structure

```
YouCut v2.0/
├── currentState.md                     # [THIS FILE] Local single source of truth for project state & installation
├── README.md                           # Project introduction & GitHub repository overview
├── electron.vite.config.ts             # electron-vite configuration (main, preload, renderer targets)
├── package.json                        # Project dependencies, scripts, and engine metadata
├── tailwind.config.js                  # Tailwind CSS token bindings to var(--bg-*), var(--accent-*)
├── tsconfig.json                       # TypeScript root configuration
├── tsconfig.node.json                  # TypeScript config for main and preload
├── tsconfig.web.json                   # TypeScript config for React renderer
│
├── docs/                               # Documentation, specifications, and visual verification artifacts
│   ├── design-inventory/               # Reference design audit screenshots
│   ├── screenshots/                    # Verified feature screenshots by phase
│   │   ├── p0-styleguide-...png        # Phase 0 style guide captures
│   │   ├── p2/                         # Phase 2 metadata & error state captures
│   │   ├── p3/                         # Phase 3 engine, queue, speed/volume, light/dark theme captures
│   │   └── p4-queue-playlist/          # Phase 4 Queue v2 & YouTube Playlist verification captures
│   │       ├── 01-queue-board-dark.png
│   │       ├── 02-queue-board-light.png
│   │       ├── 03-playlist-view-dark.png
│   │       ├── 04-playlist-view-light.png
│   │       └── 05-playlist-selection-range.png
│   ├── DESIGN-INVENTORY.md             # Visual design tokens extracted from original HTML templates
│   ├── PROGRESS.md                     # Real-time task progress matrix
│   ├── SPEC.md                         # Comprehensive engineering specification
│   └── SPIKE.md                        # YouTube preview spike evaluation and architectural decisions
│
├── resources/                          # Bundled application resources
│   └── bin/                            # Standalone native binaries for Windows
│       ├── yt-dlp.exe                  # Latest yt-dlp executable
│       ├── ffmpeg.exe                  # FFmpeg 7.1 essentials build
│       └── ffprobe.exe                 # FFprobe 7.1 essentials build
│
├── scripts/                            # Automation, verification & maintenance scripts
│   ├── capture-p2-gate-screenshots.mjs # Automated screenshot suite for Phase 2
│   ├── capture-p3-gate-screenshots.mjs # Automated screenshot suite for Phase 3
│   ├── capture-queue-playlist-screenshots.mjs # Automated screenshot suite for Queue v2 & Playlist
│   ├── fetch-binaries.mjs              # Automated downloader for yt-dlp and ffmpeg/ffprobe
│   ├── inventory-design.mjs            # Design inventory automation
│   └── verify-p3-engine.mjs            # Direct CLI test runner for download engine & validator
│
├── test/                               # Unit test suites (Vitest)
│   └── queue-playlist.test.ts          # 11 unit tests for queue models, retry, playlist parsing & size estimation
│
└── src/
    ├── shared/                         # Types shared across Main, Preload, and Renderer
    │   └── types.ts                    # QueueItem, QueueGroup, PlaylistInfo, QueueProgress, IPC payloads
    │
    ├── main/                           # Electron Main Process (Node.js runtime)
    │   ├── config/
    │   │   ├── paths.ts                # Native binary paths (resources/bin) & YOUCUT_HOME resolution
    │   │   ├── settings.ts             # User settings manager (%APPDATA%\YouCut2\settings.json)
    │   │   └── updates.ts              # Native binary update checker & auto-updater
    │   ├── download/
    │   │   ├── errors.ts               # Raw yt-dlp error mapper (network, private, rate-limit, disk full)
    │   │   ├── history.ts              # Persistent history storage (%APPDATA%\YouCut2\history.json)
    │   │   ├── persist.ts              # Atomic debounced queue persistence (%APPDATA%\YouCut2\queue.json)
    │   │   ├── playlist.ts             # yt-dlp flat playlist extraction & archive file management
    │   │   ├── queue.ts                # Queue v2 manager (concurrency 1-3, rolling speed, retry backoff, sparkline)
    │   │   └── validator.ts            # validateOutputWithFFprobe (stream presence, duration tolerance)
    │   ├── ipc/
    │   │   └── index.ts                # IPC handlers: queue, playlist, clipboard, dialogs, shell
    │   └── index.ts                    # Main Electron app entry, single-instance lock, child PID tracking
    │
    ├── preload/                        # Electron Preload Bridge (Isolated & secure)
    │   └── index.ts                    # contextBridge exposing typed window.api to renderer
    │
    └── renderer/                       # Electron Renderer Process (React 18 + Tailwind)
        └── src/
            ├── components/             # Design System & UI Components
            │   ├── playlist/           # YouTube Playlist components
            │   │   ├── PlaylistList.tsx# Virtualized 52px entry rows with checkbox & keyboard selection
            │   │   ├── PlaylistView.tsx# Two-column playlist inspector matching design image
            │   │   └── SwitchRow.tsx   # Custom switch row toggle
            │   ├── queue/              # Redesigned Queue components
            │   │   ├── ActiveItemCard.tsx # Active downloading card with live speed, ETA, pause/cancel
            │   │   ├── DoneCard.tsx    # Completed card with Open Folder and Play actions
            │   │   ├── FailedCard.tsx  # Failed card with retry count, readable error & Retry button
            │   │   ├── FilterTabs.tsx  # All / Downloading / Waiting / Done / Failed filter tabs with counts
            │   │   ├── PlaylistGroupCard.tsx # Collapsible group card with nested progress & items list
            │   │   ├── ProgressBar.tsx # 6px gradient progress bar with sweep & shimmer animation
            │   │   ├── Sparkline.tsx   # Smooth SVG sparkline chart with gradient fill
            │   │   └── WaitingCard.tsx # Reorderable waiting card with drag handle & Start Now action
            │   ├── AppShell.tsx        # Multi-tab layout (preserves React state across tab switches)
            │   ├── Badge.tsx           # Status badges & FullVideoCheckbox pill
            │   ├── Button.tsx          # Styled buttons (primary, secondary, ghost)
            │   ├── Card.tsx            # Themed surface cards
            │   ├── ChaptersPopover.tsx # YouTube chapters popover & "Add all chapters" batch action
            │   ├── Chip.tsx            # Format chips (MP4/MOV/GIF/MP3/M4A/WAV) & platform pills
            │   ├── Field.tsx           # Inputs and custom dropdown selectors
            │   ├── Icons.tsx           # Lucide SVG icon wrappers
            │   ├── SegmentedToggle.tsx # Video / Playlist mode toggle
            │   ├── Sidebar.tsx         # 195px sidebar navigation with active indicator & queue count
            │   ├── Toast.tsx           # Non-intrusive toast notifications (capped to max 2)
            │   ├── UrlBar.tsx          # URL input bar with paste & platform auto-detection
            │   └── WrongPlatformBanner.tsx # Warnings for wrong platform or playlist URLs
            ├── context/
            │   ├── NavigationContext.tsx # Central router, toast manager, dynamic status pill
            │   ├── QueueContext.tsx    # Central reactive queue store with selectors & speed history
            │   └── ThemeContext.tsx    # Dark/Light theme provider with localStorage persistence
            ├── hooks/
            │   └── useQueue.ts         # Hook exposing queue state, actions, and selectors
            ├── routes/                 # Top-level view controllers
            │   ├── Home.tsx            # Landing view with quick platform selection
            │   ├── YouTube.tsx         # YouTube clipper & playlist manager
            │   ├── Instagram.tsx       # Instagram Reels clipper
            │   ├── Facebook.tsx        # Facebook video clipper
            │   ├── Queue.tsx           # Redesigned Queue v2 view matching design mockup
            │   ├── History.tsx         # Download history table
            │   └── Settings.tsx        # System settings, concurrency slider, theme toggle, binary updates
            └── styles/
                ├── index.css           # Typography imports (@fontsource/inter, @fontsource/space-grotesk)
                └── tokens.css          # Semantic design tokens for Dark (#0B0C10) and Light (#F5F6F9) themes
```

---

## 🚀 Installation & Local Development Guide

### 1. Prerequisites
- **OS**: Windows 10/11 (64-bit)
- **Node.js**: `v20.x` or higher (LTS recommended)
- **npm**: `v10.x` or higher
- **PowerShell**: Windows PowerShell 5.1 or PowerShell 7+

### 2. Clone & Branch Setup
```powershell
git checkout dev
```

### 3. Install Dependencies
```powershell
npm install
```

### 4. Fetch Native Binaries (`yt-dlp`, `ffmpeg`, `ffprobe`)
Binaries are automatically downloaded into `resources/bin/` if not present:
```powershell
npm.cmd run fetch-binaries
```

### 5. Running the Application in Development Mode
Starts electron-vite dev server with hot module replacement:
```powershell
npm.cmd run dev
```

### 6. Running Unit & Integration Tests
```powershell
# Run Vitest unit tests (queue, playlist, retry, size estimation)
npm.cmd test

# Run TypeScript typechecks across node and web
npm.cmd run typecheck

# Full production build
npm.cmd run build
```

### 7. Capturing Feature Verification Screenshots
```powershell
node scripts/capture-queue-playlist-screenshots.mjs
```

---

## 🎨 Design System & Token Specifications

### Dark Theme (`.dark` / default)
- **App Background**: `#0B0C10`
- **Sidebar**: `#0F1116` (width: `195px`)
- **Card**: `#14161D`
- **Inset / Field**: `#0F1116`
- **Divider**: `#1E212B`
- **Border**: `#232733` | **Border Strong**: `#2A2E3B`
- **Progress Track**: `#2A2E3B`
- **Text**: `#F3F4F7` | **Muted**: `#9BA1B0` | **Subtle**: `#6B7285`
- **Accent**: `#FF5B4A` | **Accent Tint**: `#2A1B19` | **Accent Text**: `#FF8C7E` | **On-Accent**: `#1A0805`
- **Status**: Success `#3DDC97` (`#12261D` tint) | Danger `#FF6B6B` (`#2A1517` tint)

### Light Theme (`.light`)
- **App Background**: `#F5F6F9`
- **Sidebar**: `#FFFFFF`
- **Card**: `#FFFFFF`
- **Inset / Field**: `#F0F2F6`
- **Divider**: `#E8EAF0`
- **Border**: `#E3E6EE` | **Border Strong**: `#CDD2DE`
- **Progress Track**: `#E3E6EE`
- **Text**: `#14161D` | **Muted**: `#5B6272` | **Subtle**: `#8A91A3`
- **Accent**: `#FF5B4A` | **Accent Tint**: `#FFEFEC` | **Accent Text**: `#C2331F` | **On-Accent**: `#1A0805`
- **Status**: Success `#12A369` (`#E5F7EE` tint) | Danger `#D83A3A` (`#FDECEC` tint)

---

## 📊 Verification Evidence

- **Unit Tests**: 15/15 passing across `test/queue-playlist.test.ts` and `test/history-updates.test.ts`.
- **Type Checking**: Node and Web TypeScript compilation passed with zero errors (`tsc --noEmit`).
- **Production Build**: `electron-vite build` passed with zero errors.
- **Gate 3 Verification Suite**: 8/8 automated Playwright CDP steps passed with exit code 0 (`scripts/verify-gate3.mjs`).
- **Visual Artifacts**:
  1. `docs/screenshots/p4-queue-playlist/01-queue-board-dark.png`
  2. `docs/screenshots/p4-queue-playlist/02-queue-board-light.png`
  3. `docs/screenshots/p4-queue-playlist/03-playlist-view-dark.png`
  4. `docs/screenshots/p4-queue-playlist/04-playlist-view-light.png`
  5. `docs/screenshots/p4-queue-playlist/05-playlist-selection-range.png`
  6. `docs/screenshots/gate3/gate3-playlist-initial.png`
  7. `docs/screenshots/gate3/gate3-cooldown-banner.png`
  8. `docs/screenshots/gate3/gate3-playlist-final.png`
