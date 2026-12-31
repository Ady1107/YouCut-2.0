import React, { useState, useEffect } from 'react';
import { useNavigation } from '../context/NavigationContext';
import { useTheme } from '../context/ThemeContext';
import { writeClipboardText } from '../utils/clipboard';
import {
  DownloadIcon,
  FilmIcon,
  RefreshCwIcon,
  CheckIcon,
  CopyIcon,
  ChevronDownIcon
} from '../components/Icons';
import youcutLogo from '../assets/youcut-icon.png';

export const SettingsRoute: React.FC = () => {
  const { showToast } = useNavigation();
  const { theme, setTheme } = useTheme();

  // Check if running in fixture mode
  const isFixture =
    typeof window !== 'undefined' &&
    (window.location.search.includes('fixture=settings-design') ||
      (window as any).__YOUCUT_FIXTURE__ === 'settings-design');

  // Real updates state
  const [updatesState, setUpdatesState] = useState<any>(null);

  // Downloads state
  const [outputFolder, setOutputFolder] = useState<string>(
    'C:\\Users\\adysi\\Downloads'
  );
  const [fragments, setFragments] = useState<number>(16);
  const [defaultFormat, setDefaultFormat] = useState<string>('MP4');
  const [formatDropdownOpen, setFormatDropdownOpen] = useState<boolean>(false);
  const [trimMode, setTrimMode] = useState<string>('Auto (recommended)');
  const [trimDropdownOpen, setTrimDropdownOpen] = useState<boolean>(false);
  const [whatsappCompatYouTube, setWhatsappCompatYouTube] = useState<boolean>(false);
  const [completionSound, setCompletionSound] = useState<boolean>(true);

  // Toggles state
  const [youcutAutoUpdate, setYoucutAutoUpdate] = useState<boolean>(true);
  const [ytdlpAutoUpdate, setYtdlpAutoUpdate] = useState<boolean>(true);
  const [ffmpegAutoUpdate, setFfmpegAutoUpdate] = useState<boolean>(false);

  // Updates global state
  const [isCheckingAll, setIsCheckingAll] = useState<boolean>(false);
  const [lastCheckedText, setLastCheckedText] = useState<string>(isFixture ? 'Last checked today, 14:02' : 'Not checked yet');
  const [showYouCutNotes, setShowYouCutNotes] = useState<boolean>(false);

  // Subscribe to real updates state
  useEffect(() => {
    if (typeof window !== 'undefined' && window.api?.getUpdatesState) {
      window.api.getUpdatesState().then((st: any) => {
        if (st) {
          setUpdatesState(st);
          if (st.lastCheckedAt) setLastCheckedText('Last checked ' + st.lastCheckedAt);
        }
      }).catch(() => {});
    }

    if (typeof window !== 'undefined' && window.api?.onUpdatesState) {
      const unsub = window.api.onUpdatesState((st: any) => {
        if (st) {
          setUpdatesState(st);
          if (st.lastCheckedAt) setLastCheckedText('Last checked ' + st.lastCheckedAt);
        }
      });
      return unsub;
    }
    return undefined;
  }, []);

  // Load persisted settings on mount
  useEffect(() => {
    if (typeof window !== 'undefined' && window.api?.getSettings) {
      window.api.getSettings().then((s: any) => {
        if (s) {
          if (s.downloads?.defaultFolder && !isFixture) setOutputFolder(s.downloads.defaultFolder);
          if (s.downloads?.concurrentFragments && !isFixture) setFragments(s.downloads.concurrentFragments);
          if (s.downloads?.defaultVideoFormat) setDefaultFormat(s.downloads.defaultVideoFormat.toUpperCase());
          if (s.downloads?.trimMode) {
            const tm = s.downloads.trimMode;
            setTrimMode(tm === 'exact' ? 'Exact (slower)' : tm === 'fast' ? 'Fast (keyframes)' : 'Auto (recommended)');
          }
          if (s.downloads?.whatsappCompatYouTube !== undefined) {
            setWhatsappCompatYouTube(Boolean(s.downloads.whatsappCompatYouTube));
          }
          if (s.downloads?.completionSound !== undefined) {
            setCompletionSound(Boolean(s.downloads.completionSound));
          }
          if (s.updates?.app?.checkOnStartup !== undefined) setYoucutAutoUpdate(s.updates.app.checkOnStartup);
          if (s.updates?.ytdlp?.autoUpdate !== undefined) setYtdlpAutoUpdate(s.updates.ytdlp.autoUpdate);
          if (s.updates?.ffmpeg?.autoUpdate !== undefined) setFfmpegAutoUpdate(s.updates.ffmpeg.autoUpdate);
        }
      }).catch(() => {});
    }
  }, [isFixture]);

  const handleBrowseFolder = async () => {
    try {
      if (window.api?.openDirectoryDialog) {
        const selected = await window.api.openDirectoryDialog(outputFolder);
        if (selected) {
          setOutputFolder(selected);
          window.api.patchSettings?.({ downloads: { defaultFolder: selected } });
          showToast(`Default folder updated: ${selected}`, 'success');
        }
      }
    } catch {
      showToast('Could not open folder picker', 'error');
    }
  };

  const handleCheckAllUpdates = async () => {
    setIsCheckingAll(true);
    if (window.api?.checkUpdates) {
      try {
        const res = await window.api.checkUpdates('all');
        if (res) {
          setUpdatesState(res);
          const avail = Object.values(res.tools || {}).filter((t: any) => t?.status === 'available');
          if (avail.length > 0) {
            showToast(`Update available for ${avail.map((t: any) => t.name).join(', ')}`, 'info');
          } else {
            showToast('All tools are up to date', 'success');
          }
        }
        setLastCheckedText('Last checked today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      } catch {
        showToast('Could not check for updates', 'error');
      }
    }
    setIsCheckingAll(false);
  };

  const handleUpdateTool = async (tool: 'ytdlp' | 'ffmpeg') => {
    if (window.api?.applyUpdate) {
      try {
        await window.api.applyUpdate(tool);
        showToast(`Starting ${tool === 'ytdlp' ? 'yt-dlp' : 'FFmpeg'} download...`, 'info');
      } catch (e: any) {
        showToast(`Failed to update ${tool}: ${e.message}`, 'error');
      }
    }
  };

  const handleCancelToolUpdate = async (tool: 'ytdlp' | 'ffmpeg') => {
    if (window.api?.cancelUpdate) {
      try {
        await window.api.cancelUpdate(tool);
        showToast(`Update cancelled for ${tool === 'ytdlp' ? 'yt-dlp' : 'FFmpeg'}`, 'info');
      } catch (e: any) {
        showToast(`Failed to cancel update: ${e.message}`, 'error');
      }
    }
  };

  const handleCheckTool = async (tool: 'ytdlp' | 'ffmpeg' | 'youcut') => {
    const label = tool === 'ytdlp' ? 'yt-dlp' : tool === 'ffmpeg' ? 'FFmpeg' : 'YouCut';
    if (window.api?.checkUpdates) {
      try {
        const st = await window.api.checkUpdates(tool);
        if (st) {
          setUpdatesState(st);
          const toolState = st.tools?.[tool];
          if (toolState?.status === 'available') {
            showToast(`${label} update available`, 'info');
          } else {
            showToast(`${label} is up to date`, 'success');
          }
        }
      } catch (e: any) {
        showToast(`Check failed: ${e.message}`, 'error');
      }
    }
  };

  const [jsRuntimeLabel, setJsRuntimeLabel] = useState<string>('Checking...');

  useEffect(() => {
    if (window.api?.getDiagnostics) {
      window.api.getDiagnostics().then((raw) => {
        try {
          const d = JSON.parse(raw);
          if (d.jsRuntime) setJsRuntimeLabel(d.jsRuntime);
        } catch {}
      }).catch(() => setJsRuntimeLabel('Unknown'));
    } else {
      setJsRuntimeLabel('Deno (bundled)');
    }
  }, []);

  const handleCopyDiagnostics = async () => {
    let diagStr = '';
    if (window.api?.getDiagnostics) {
      diagStr = await window.api.getDiagnostics();
    } else {
      diagStr = JSON.stringify(
        {
          app: 'YouCut v2.0',
          platform: 'win32',
          arch: 'x64',
          binaries: {
            ytdlp: '2026.10.26',
            ffmpeg: 'N-127579-g5cb9fcd211-20261016',
            ffprobe: '7.1',
            deno: '2.9.8'
          },
          jsRuntime: 'Deno 2.9.8 (bundled)',
          settings: {
            theme,
            fragments,
            defaultFormat,
            trimMode
          },
          timestamp: new Date().toISOString()
        },
        null,
        2
      );
    }

    const ok = await writeClipboardText(diagStr);
    if (ok) {
      showToast('Diagnostics copied', 'success');
    } else {
      showToast('Failed to copy diagnostics', 'error');
    }
  };

  const handleStepFragments = (delta: number) => {
    setFragments((prev) => {
      const next = Math.max(1, Math.min(32, prev + delta));
      window.api?.patchSettings?.({ downloads: { concurrentFragments: next } });
      window.api?.setConcurrentFragments?.(next);
      return next;
    });
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[#0B0C10] text-foreground select-none">
      <div className="max-w-[1280px] mx-auto p-8 box-border">
        {/* Page Header */}
        <header className="mb-6">
          <h1 className="font-display text-[28px] font-semibold text-foreground tracking-tight leading-none">
            Settings
          </h1>
          <p className="text-[14px] text-foreground-muted mt-1.5 leading-normal">
            Make YouCut work the way you like.
          </p>
        </header>

        {/* Section: Updates */}
        <section className="mb-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-[19px] font-semibold text-foreground tracking-tight leading-none">
                Updates
              </h2>
              <p className="text-[13px] text-foreground-muted mt-1 leading-normal">
                Keep YouCut, yt-dlp and FFmpeg current so downloads keep working.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-[13px] text-foreground-muted">{lastCheckedText}</span>
              <button
                type="button"
                onClick={handleCheckAllUpdates}
                disabled={isCheckingAll}
                className="h-9 px-3.5 rounded-[10px] border border-[#2A2E3B] bg-[#1B1E27] text-foreground text-[13px] font-medium flex items-center gap-2 hover:bg-[#222632] active:scale-98 transition-all cursor-pointer"
              >
                <RefreshCwIcon size={14} className={isCheckingAll ? 'animate-spin' : ''} />
                <span>Check all for updates</span>
              </button>
            </div>
          </div>

          {/* 3 Equal Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {/* Card 1: YouCut */}
            {(() => {
              const youcut = updatesState?.tools?.youcut;
              const status = youcut?.status || 'upToDate';
              const version = youcut?.version || '2.0.0';
              const checkedAt = youcut?.checkedAt || (isFixture ? 'Checked today, 14:02' : 'Not checked yet');
              const targetVer = youcut?.targetVersion || '';
              const releaseNotes = youcut?.releaseNotes || '';
              const publishedDate = youcut?.newBuildDate || '';
              const buildSize = youcut?.newBuildSize || '';
              const progress = youcut?.progress || 0;
              const speed = youcut?.speed || '';
              const releaseUrl = youcut?.releaseUrl || '';
              const errorMessage = youcut?.errorMessage || '';

              return (
                <div id="update-card-youcut" className="w-full min-h-[288px] rounded-[20px] p-5 border border-border bg-card flex flex-col justify-between box-border shadow-sm">
                  <div>
                    {/* Header Row */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={youcutLogo}
                          alt="YouCut"
                          className="w-11 h-11 object-contain shrink-0 select-none"
                          draggable={false}
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-base text-foreground tracking-tight leading-tight">
                            YouCut
                          </div>
                          <div className="text-[13px] text-foreground-muted mt-0.5 truncate">Version {version}</div>
                        </div>
                      </div>
                      {/* Status Badge */}
                      {status === 'available' ? (
                        <div className="h-6 px-2.5 rounded-full bg-status-warningTint flex items-center gap-1.5 text-[12px] font-medium text-status-warning whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-warning" />
                          <span>Update available</span>
                        </div>
                      ) : status === 'downloading' ? (
                        <div className="h-6 px-2.5 rounded-full bg-accent-tint flex items-center gap-1.5 text-[12px] font-medium text-accent-tintText whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                          <span>Updating</span>
                        </div>
                      ) : status === 'installing' ? (
                        <div className="h-6 px-2.5 rounded-full bg-accent-tint flex items-center gap-1.5 text-[12px] font-medium text-accent-tintText whitespace-nowrap shrink-0">
                          <RefreshCwIcon size={12} className="animate-spin" />
                          <span>Installing</span>
                        </div>
                      ) : status === 'waitingForIdle' ? (
                        <div className="h-6 px-2.5 rounded-full bg-status-warningTint flex items-center gap-1.5 text-[12px] font-medium text-status-warning whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-warning" />
                          <span>Waiting</span>
                        </div>
                      ) : status === 'error' ? (
                        <div className="h-6 px-2.5 rounded-full bg-status-dangerTint flex items-center gap-1.5 text-[12px] font-medium text-status-danger whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-danger" />
                          <span>Error</span>
                        </div>
                      ) : status === 'checking' ? (
                        <div className="h-6 px-2.5 rounded-full bg-surface flex items-center gap-1.5 text-[12px] font-medium text-foreground-muted whitespace-nowrap shrink-0">
                          <RefreshCwIcon size={12} className="animate-spin" />
                          <span>Checking...</span>
                        </div>
                      ) : (
                        <div className="h-6 px-2.5 rounded-full bg-status-successTint flex items-center gap-1.5 text-[12px] font-medium text-status-success whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-success" />
                          <span>Up to date</span>
                        </div>
                      )}
                    </div>

                    <div className="text-[12.5px] text-foreground-muted mt-3 truncate" title={checkedAt}>{checkedAt}</div>

                    {/* Middle State */}
                    {status === 'downloading' ? (
                      <div className="mt-5 flex flex-col gap-2">
                        <div className="w-full h-1.5 rounded-full bg-track overflow-hidden">
                          <div
                            className="h-full bg-accent rounded-full transition-all duration-300"
                            style={{ width: `${Math.max(2, Math.min(100, progress))}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[12px] font-mono tabular-nums text-foreground-muted">
                          <span className="truncate">Downloading {targetVer || 'update'}</span>
                          <span className="shrink-0">
                            {progress}%{speed ? ` · ${speed}` : ''}
                          </span>
                        </div>
                      </div>
                    ) : status === 'installing' ? (
                      <div className="mt-5 flex items-center gap-2 text-[13px] text-foreground font-medium">
                        <RefreshCwIcon size={14} className="animate-spin text-accent shrink-0" />
                        <span>{speed === 'Restarting...' ? 'Installing & restarting YouCut...' : 'Verifying installer integrity...'}</span>
                      </div>
                    ) : status === 'waitingForIdle' ? (
                      <div className="mt-5 text-[13px] text-status-warning leading-snug">
                        Waiting for active downloads to finish before installing {targetVer}.
                      </div>
                    ) : status === 'error' ? (
                      <div className="mt-5 flex flex-col gap-1.5">
                        <div className="text-[12.5px] text-status-danger leading-snug">
                          {errorMessage || 'Could not install update.'}
                        </div>
                        {releaseUrl && (
                          <a
                            href={releaseUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[12px] text-accent-tintText font-medium hover:underline w-fit"
                          >
                            Open release page →
                          </a>
                        )}
                      </div>
                    ) : status === 'available' ? (
                      <div className="mt-5 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2 text-[13px]">
                          <span className="text-foreground font-medium truncate">
                            New version {targetVer}{buildSize ? ` · ≈ ${buildSize}` : ''}
                          </span>
                          {releaseNotes && (
                            <button
                              type="button"
                              onClick={() => setShowYouCutNotes((prev) => !prev)}
                              className="text-accent-tintText text-[12px] font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {showYouCutNotes ? 'Hide notes' : "What's new"}
                            </button>
                          )}
                        </div>
                        {publishedDate && (
                          <div className="text-[11.5px] text-foreground-muted">
                            Released {publishedDate} · downloads &amp; installs in app
                          </div>
                        )}
                        {showYouCutNotes && releaseNotes && (
                          <div className="mt-1 p-2.5 rounded-[10px] bg-inset border border-border text-[11.5px] text-foreground-muted whitespace-pre-wrap max-h-24 overflow-y-auto leading-relaxed">
                            {releaseNotes}
                          </div>
                        )}
                      </div>
                    ) : status === 'checking' ? (
                      <div className="mt-5 flex items-center gap-2 text-[13px] text-foreground-muted">
                        <RefreshCwIcon size={14} className="animate-spin text-accent" />
                        <span>Checking GitHub for updates...</span>
                      </div>
                    ) : (
                      <div className="mt-5 flex items-center gap-2 text-[13px] font-medium text-foreground">
                        <CheckIcon size={16} className="text-status-success" strokeWidth={2.4} />
                        <span>You&apos;re on the latest version.</span>
                      </div>
                    )}
                  </div>

                  <div>
                    {/* Toggle Row */}
                    <div className="flex items-center gap-3 pt-3 mb-4">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={youcutAutoUpdate}
                        onClick={() => {
                          const next = !youcutAutoUpdate;
                          setYoucutAutoUpdate(next);
                          window.api?.patchSettings?.({ updates: { app: { checkOnStartup: next } } });
                        }}
                        className={`w-11 h-[26px] rounded-full transition-colors relative cursor-pointer focus:outline-none shrink-0 ${
                          youcutAutoUpdate ? 'bg-accent' : 'bg-track'
                        }`}
                      >
                        <span
                          className={`block w-4 h-4 rounded-full bg-white transition-transform shadow-sm absolute top-[5px] ${
                            youcutAutoUpdate ? 'left-[23px]' : 'left-[5px]'
                          }`}
                        />
                      </button>
                      <div>
                        <div className="text-[13px] font-medium text-foreground leading-snug">
                          Check for updates on startup
                        </div>
                        <div className="text-[11.5px] text-foreground-muted leading-tight mt-0.5">
                          The app checks each time it starts
                        </div>
                      </div>
                    </div>

                    {/* Bottom Button */}
                    {status === 'downloading' || status === 'waitingForIdle' ? (
                      <button
                        type="button"
                        onClick={() => {
                          window.api?.cancelUpdate?.('youcut');
                          showToast('YouCut update cancelled', 'info');
                        }}
                        className="w-full h-11 rounded-[12px] border border-border-strong bg-surface text-foreground text-sm font-medium flex items-center justify-center hover:bg-surface-hover active:scale-98 transition-all cursor-pointer"
                      >
                        Cancel update
                      </button>
                    ) : status === 'installing' ? (
                      <button
                        type="button"
                        disabled
                        className="w-full h-11 rounded-[12px] border border-border-strong bg-surface text-foreground-muted text-sm font-medium flex items-center justify-center gap-2 opacity-70 cursor-not-allowed"
                      >
                        <RefreshCwIcon size={15} className="animate-spin" />
                        <span>Installing...</span>
                      </button>
                    ) : status === 'available' || status === 'error' ? (
                      <button
                        type="button"
                        onClick={() => {
                          window.api?.applyUpdate?.('youcut');
                          showToast(`Downloading YouCut ${targetVer || 'update'}...`, 'info');
                        }}
                        title={`Download and install YouCut ${targetVer || 'latest'} inside the app`}
                        className="w-full h-11 rounded-[12px] bg-accent text-onAccent text-sm font-semibold flex items-center justify-center gap-2 hover:brightness-105 active:scale-98 transition-all shadow-sm cursor-pointer"
                      >
                        <DownloadIcon size={17} strokeWidth={2.4} />
                        <span>{status === 'error' ? 'Retry update' : 'Update now'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={status === 'checking'}
                        onClick={() => handleCheckTool('youcut')}
                        className="w-full h-11 rounded-[12px] border border-border-strong bg-surface text-foreground text-sm font-medium flex items-center justify-center gap-2 hover:bg-surface-hover active:scale-98 transition-all cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCwIcon size={15} className={status === 'checking' ? 'animate-spin' : ''} />
                        <span>Check for updates</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Card 2: yt-dlp */}
            {(() => {
              const ytdlp = updatesState?.tools?.ytdlp;
              const status = ytdlp?.status || (isFixture ? 'downloading' : 'upToDate');
              const version = ytdlp?.version || (isFixture ? '2026.10.26' : 'Checking...');
              const progress = ytdlp?.progress !== undefined ? ytdlp.progress : (isFixture ? 64 : 0);
              const speed = ytdlp?.speed || (isFixture ? '5.2 MB/s' : '');
              const targetVer = ytdlp?.targetVersion || (isFixture ? 'v2026.11.12' : '');
              const checkedAt = ytdlp?.checkedAt || 'Download engine';

              return (
                <div className="w-full h-[288px] rounded-[20px] p-5 border border-border bg-card flex flex-col justify-between box-border shadow-sm">
                  <div>
                    {/* Header Row */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-[12px] bg-surface border border-border-strong flex items-center justify-center shrink-0">
                          <DownloadIcon size={20} className="text-foreground" strokeWidth={2} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-base text-foreground tracking-tight leading-tight">
                            yt-dlp
                          </div>
                          <div className="text-[13px] text-foreground-muted mt-0.5 font-mono truncate">
                            Version {version}
                          </div>
                        </div>
                      </div>
                      {/* Status Badge */}
                      {status === 'downloading' || status === 'installing' ? (
                        <div className="h-6 px-2.5 rounded-full bg-accent-tint flex items-center gap-1.5 text-[12px] font-medium text-accent-tintText whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                          <span>{status === 'installing' ? 'Installing' : 'Updating'}</span>
                        </div>
                      ) : status === 'available' ? (
                        <div className="h-6 px-2.5 rounded-full bg-status-warningTint flex items-center gap-1.5 text-[12px] font-medium text-status-warning whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-warning" />
                          <span>Update available</span>
                        </div>
                      ) : status === 'checking' ? (
                        <div className="h-6 px-2.5 rounded-full bg-surface flex items-center gap-1.5 text-[12px] font-medium text-foreground-muted whitespace-nowrap shrink-0">
                          <RefreshCwIcon size={12} className="animate-spin" />
                          <span>Checking...</span>
                        </div>
                      ) : status === 'error' ? (
                        <div className="h-6 px-2.5 rounded-full bg-status-dangerTint flex items-center gap-1.5 text-[12px] font-medium text-status-danger whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-danger" />
                          <span>Error</span>
                        </div>
                      ) : (
                        <div className="h-6 px-2.5 rounded-full bg-status-successTint flex items-center gap-1.5 text-[12px] font-medium text-status-success whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-success" />
                          <span>Up to date</span>
                        </div>
                      )}
                    </div>

                    <div className="text-[12.5px] text-foreground-muted mt-3 truncate" title={checkedAt}>
                      {checkedAt}
                    </div>

                    {/* Middle State */}
                    {status === 'downloading' || status === 'installing' ? (
                      <div className="mt-4">
                        <div className="w-full h-1 bg-track rounded-full overflow-hidden mb-2">
                          <div
                            className="h-full bg-accent rounded-full transition-all duration-300"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="text-foreground-muted truncate mr-2">
                            {status === 'installing' ? 'Verifying & installing...' : `Downloading ${targetVer || 'latest'}`}
                          </span>
                          <span className="text-foreground font-medium tabular-nums font-mono flex-none">
                            {progress}% · {speed || '—'}
                          </span>
                        </div>
                      </div>
                    ) : status === 'available' ? (
                      <div className="mt-5 flex items-center justify-between text-[13px]">
                        <span className="text-foreground font-medium">New release {targetVer} available</span>
                      </div>
                    ) : status === 'checking' ? (
                      <div className="mt-5 flex items-center gap-2 text-[13px] text-foreground-muted">
                        <RefreshCwIcon size={14} className="animate-spin text-accent" />
                        <span>Checking GitHub for updates...</span>
                      </div>
                    ) : status === 'error' ? (
                      <div className="mt-5 text-[12px] text-status-danger truncate" title={ytdlp?.errorMessage}>
                        {ytdlp?.errorMessage || 'Check or update failed'}
                      </div>
                    ) : (
                      <div className="mt-5 flex items-center gap-2 text-[13px] font-medium text-foreground">
                        <CheckIcon size={16} className="text-status-success" strokeWidth={2.4} />
                        <span>You're on the latest version.</span>
                      </div>
                    )}
                  </div>

                  <div>
                    {/* Toggle Row */}
                    <div className="flex items-center gap-3 pt-3 mb-4">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={ytdlpAutoUpdate}
                        onClick={() => {
                          const next = !ytdlpAutoUpdate;
                          setYtdlpAutoUpdate(next);
                          window.api?.patchSettings?.({ updates: { ytdlp: { autoUpdate: next } } });
                        }}
                        className={`w-11 h-[26px] rounded-full transition-colors relative cursor-pointer focus:outline-none shrink-0 ${
                          ytdlpAutoUpdate ? 'bg-accent' : 'bg-track'
                        }`}
                      >
                        <span
                          className={`block w-4 h-4 rounded-full bg-white transition-transform shadow-sm absolute top-[5px] ${
                            ytdlpAutoUpdate ? 'left-[23px]' : 'left-[5px]'
                          }`}
                        />
                      </button>
                      <div>
                        <div className="text-[13px] font-medium text-foreground leading-snug">
                          Check for updates on startup
                        </div>
                        <div className="text-[11.5px] text-foreground-muted leading-tight mt-0.5">
                          Recommended, YouTube changes often
                        </div>
                      </div>
                    </div>

                    {/* Bottom Button */}
                    {status === 'downloading' || status === 'installing' ? (
                      <button
                        type="button"
                        onClick={() => handleCancelToolUpdate('ytdlp')}
                        className="w-full h-11 rounded-[12px] border border-border-strong bg-surface text-foreground text-sm font-medium flex items-center justify-center hover:bg-surface-hover active:scale-98 transition-all cursor-pointer"
                      >
                        Cancel update
                      </button>
                    ) : status === 'available' ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateTool('ytdlp')}
                        className="w-full h-11 rounded-[12px] bg-accent text-onAccent text-sm font-semibold flex items-center justify-center gap-2 hover:brightness-105 active:scale-98 transition-all shadow-sm cursor-pointer"
                      >
                        <DownloadIcon size={17} strokeWidth={2.4} />
                        <span>Update now</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleCheckTool('ytdlp')}
                        disabled={status === 'checking'}
                        className="w-full h-11 rounded-[12px] border border-border-strong bg-surface text-foreground text-sm font-medium flex items-center justify-center gap-2 hover:bg-surface-hover active:scale-98 transition-all cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCwIcon size={15} className={status === 'checking' ? 'animate-spin' : ''} />
                        <span>Check for updates</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Card 3: FFmpeg */}
            {(() => {
              const ffmpeg = updatesState?.tools?.ffmpeg;
              const status = ffmpeg?.status || (isFixture ? 'available' : 'upToDate');
              const version = ffmpeg?.version || (isFixture ? 'N-127579-g5cb9fcd2..' : 'Checking...');
              const progress = ffmpeg?.progress !== undefined ? ffmpeg.progress : 0;
              const speed = ffmpeg?.speed || '';
              const buildDate = ffmpeg?.newBuildDate || (isFixture ? '2026-11-12' : '');
              const buildSize = ffmpeg?.newBuildSize || (isFixture ? '82 MB' : '');
              const checkedAt = ffmpeg?.checkedAt || 'Video tools';

              return (
                <div className="w-full h-[288px] rounded-[20px] p-5 border border-border bg-card flex flex-col justify-between box-border shadow-sm">
                  <div>
                    {/* Header Row */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-[12px] bg-surface border border-border-strong flex items-center justify-center shrink-0">
                          <FilmIcon size={20} className="text-foreground" strokeWidth={2} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-base text-foreground tracking-tight leading-tight">
                            FFmpeg
                          </div>
                          <div className="text-[13px] text-foreground-muted mt-0.5 font-mono truncate max-w-[145px]" title={version}>
                            {version}
                          </div>
                        </div>
                      </div>
                      {/* Status Badge */}
                      {status === 'downloading' || status === 'installing' ? (
                        <div className="h-6 px-2.5 rounded-full bg-accent-tint flex items-center gap-1.5 text-[12px] font-medium text-accent-tintText whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                          <span>{status === 'installing' ? 'Installing' : 'Updating'}</span>
                        </div>
                      ) : status === 'available' ? (
                        <div className="h-6 px-2.5 rounded-full bg-status-warningTint flex items-center gap-1.5 text-[12px] font-medium text-status-warning whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-warning" />
                          <span>Update available</span>
                        </div>
                      ) : status === 'checking' ? (
                        <div className="h-6 px-2.5 rounded-full bg-surface flex items-center gap-1.5 text-[12px] font-medium text-foreground-muted whitespace-nowrap shrink-0">
                          <RefreshCwIcon size={12} className="animate-spin" />
                          <span>Checking...</span>
                        </div>
                      ) : status === 'error' ? (
                        <div className="h-6 px-2.5 rounded-full bg-status-dangerTint flex items-center gap-1.5 text-[12px] font-medium text-status-danger whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-danger" />
                          <span>Error</span>
                        </div>
                      ) : (
                        <div className="h-6 px-2.5 rounded-full bg-status-successTint flex items-center gap-1.5 text-[12px] font-medium text-status-success whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-status-success" />
                          <span>Up to date</span>
                        </div>
                      )}
                    </div>

                    <div className="text-[12.5px] text-foreground-muted mt-3 truncate" title={checkedAt}>
                      {checkedAt}
                    </div>

                    {/* Middle State */}
                    {status === 'downloading' || status === 'installing' ? (
                      <div className="mt-4">
                        <div className="w-full h-1 bg-track rounded-full overflow-hidden mb-2">
                          <div
                            className="h-full bg-accent rounded-full transition-all duration-300"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="text-foreground-muted truncate mr-2">
                            {status === 'installing' ? 'Extracting & verifying...' : 'Downloading FFmpeg build'}
                          </span>
                          <span className="text-foreground font-medium tabular-nums font-mono flex-none">
                            {progress}% · {speed || '—'}
                          </span>
                        </div>
                      </div>
                    ) : status === 'available' ? (
                      <div className="mt-5 flex items-center justify-between text-[13px]">
                        <span className="text-foreground font-medium">New build {buildDate} · ≈ {buildSize || '82 MB'}</span>
                        <a
                          href="https://github.com/GyanD/codexffmpeg/releases"
                          target="_blank"
                          rel="noreferrer"
                          className="text-accent font-medium hover:underline cursor-pointer flex-none ml-2"
                        >
                          What's new
                        </a>
                      </div>
                    ) : status === 'checking' ? (
                      <div className="mt-5 flex items-center gap-2 text-[13px] text-foreground-muted">
                        <RefreshCwIcon size={14} className="animate-spin text-accent" />
                        <span>Checking for FFmpeg build...</span>
                      </div>
                    ) : status === 'error' ? (
                      <div className="mt-5 text-[12px] text-status-danger truncate" title={ffmpeg?.errorMessage}>
                        {ffmpeg?.errorMessage || 'Check or update failed'}
                      </div>
                    ) : (
                      <div className="mt-5 flex items-center gap-2 text-[13px] font-medium text-foreground">
                        <CheckIcon size={16} className="text-status-success" strokeWidth={2.4} />
                        <span>You're on the latest version.</span>
                      </div>
                    )}
                  </div>

                  <div>
                    {/* Toggle Row */}
                    <div className="flex items-center gap-3 pt-3 mb-4">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={ffmpegAutoUpdate}
                        onClick={() => {
                          const next = !ffmpegAutoUpdate;
                          setFfmpegAutoUpdate(next);
                          window.api?.patchSettings?.({ updates: { ffmpeg: { autoUpdate: next } } });
                        }}
                        className={`w-11 h-[26px] rounded-full transition-colors relative cursor-pointer focus:outline-none shrink-0 ${
                          ffmpegAutoUpdate ? 'bg-accent' : 'bg-track'
                        }`}
                      >
                        <span
                          className={`block w-4 h-4 rounded-full bg-white transition-transform shadow-sm absolute top-[5px] ${
                            ffmpegAutoUpdate ? 'left-[23px]' : 'left-[5px]'
                          }`}
                        />
                      </button>
                      <div>
                        <div className="text-[13px] font-medium text-foreground leading-snug">
                          Check for updates on startup
                        </div>
                        <div className="text-[11.5px] text-foreground-muted leading-tight mt-0.5">
                          The app checks each time it starts
                        </div>
                      </div>
                    </div>

                    {/* Bottom Button */}
                    {status === 'downloading' || status === 'installing' ? (
                      <button
                        type="button"
                        onClick={() => handleCancelToolUpdate('ffmpeg')}
                        className="w-full h-11 rounded-[12px] border border-border-strong bg-surface text-foreground text-sm font-medium flex items-center justify-center hover:bg-surface-hover active:scale-98 transition-all cursor-pointer"
                      >
                        Cancel update
                      </button>
                    ) : status === 'available' ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateTool('ffmpeg')}
                        className="w-full h-11 rounded-[12px] bg-accent text-onAccent text-sm font-semibold flex items-center justify-center gap-2 hover:brightness-105 active:scale-98 transition-all shadow-sm cursor-pointer"
                      >
                        <DownloadIcon size={17} strokeWidth={2.4} />
                        <span>Update now</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleCheckTool('ffmpeg')}
                        disabled={status === 'checking'}
                        className="w-full h-11 rounded-[12px] border border-border-strong bg-surface text-foreground text-sm font-medium flex items-center justify-center gap-2 hover:bg-surface-hover active:scale-98 transition-all cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCwIcon size={15} className={status === 'checking' ? 'animate-spin' : ''} />
                        <span>Check for updates</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </section>

        {/* Below: Balanced Layout — Appearance | About on top, Downloads full width */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
          {/* Appearance Card */}
          <div className="rounded-[20px] p-5 border border-[#232733] bg-[#14161D] box-border shadow-sm flex flex-col justify-between">
            <div>
              <h3 className="text-[18px] font-semibold text-foreground tracking-tight">Appearance</h3>
              <p className="text-[13px] text-foreground-muted mt-0.5 mb-4">
                Choose how YouCut looks.
              </p>

              {/* 3 Theme Cards */}
              <div className="grid grid-cols-3 gap-3">
                {/* Dark Option */}
                <div
                  role="radio"
                  aria-checked={theme === 'dark'}
                  onClick={() => setTheme('dark')}
                  className={`h-[104px] rounded-[16px] p-2.5 flex flex-col justify-between cursor-pointer border transition-all ${
                    theme === 'dark'
                      ? 'border-accent bg-accent-tint shadow-sm'
                      : 'border-[#2A2E3B] bg-[#14161D] hover:border-[#383D4E]'
                  }`}
                >
                  {/* Mini Preview Box */}
                  <div className="w-full h-[54px] rounded-[10px] bg-[#0B0C10] border border-[#1E212B] p-2 flex flex-col gap-1.5 justify-center">
                    <div className="w-12 h-1.5 rounded-full bg-accent" />
                    <div className="w-20 h-1.5 rounded-full bg-[#2A2E3B]" />
                  </div>
                  {/* Radio Label */}
                  <div className="flex items-center gap-2 px-0.5 mt-1">
                    <div
                      className={`w-3.5 h-3.5 rounded-full flex items-center justify-center ${
                        theme === 'dark' ? 'border-2 border-accent' : 'border border-[#4B5563]'
                      }`}
                    >
                      {theme === 'dark' && <div className="w-1.5 h-1.5 rounded-full bg-accent" />}
                    </div>
                    <span className="text-[13px] font-semibold text-foreground">Dark</span>
                  </div>
                </div>

                {/* Light Option */}
                <div
                  role="radio"
                  aria-checked={theme === 'light'}
                  onClick={() => setTheme('light')}
                  className={`h-[104px] rounded-[16px] p-2.5 flex flex-col justify-between cursor-pointer border transition-all ${
                    theme === 'light'
                      ? 'border-accent bg-accent-tint shadow-sm'
                      : 'border-[#2A2E3B] bg-[#14161D] hover:border-[#383D4E]'
                  }`}
                >
                  {/* Mini Preview Box */}
                  <div className="w-full h-[54px] rounded-[10px] bg-[#FFFFFF] border border-[#E5E7EB] p-2 flex flex-col gap-1.5 justify-center">
                    <div className="w-12 h-1.5 rounded-full bg-accent" />
                    <div className="w-20 h-1.5 rounded-full bg-[#D1D5DB]" />
                  </div>
                  {/* Radio Label */}
                  <div className="flex items-center gap-2 px-0.5 mt-1">
                    <div
                      className={`w-3.5 h-3.5 rounded-full flex items-center justify-center ${
                        theme === 'light' ? 'border-2 border-accent' : 'border border-[#4B5563]'
                      }`}
                    >
                      {theme === 'light' && <div className="w-1.5 h-1.5 rounded-full bg-accent" />}
                    </div>
                    <span className="text-[13px] font-semibold text-foreground">Light</span>
                  </div>
                </div>

                {/* System Option */}
                <div
                  role="radio"
                  aria-checked={theme === 'system'}
                  onClick={() => setTheme('system')}
                  className={`h-[104px] rounded-[16px] p-2.5 flex flex-col justify-between cursor-pointer border transition-all ${
                    theme === 'system'
                      ? 'border-accent bg-accent-tint shadow-sm'
                      : 'border-[#2A2E3B] bg-[#14161D] hover:border-[#383D4E]'
                  }`}
                >
                  {/* Mini Preview Box (Split) */}
                  <div className="w-full h-[54px] rounded-[10px] border border-[#1E212B] overflow-hidden flex">
                    <div className="w-1/2 h-full bg-[#0B0C10] p-2 flex flex-col gap-1.5 justify-center">
                      <div className="w-7 h-1.5 rounded-full bg-accent" />
                      <div className="w-10 h-1.5 rounded-full bg-[#2A2E3B]" />
                    </div>
                    <div className="w-1/2 h-full bg-[#FFFFFF] p-2 flex flex-col gap-1.5 justify-center">
                      <div className="w-7 h-1.5 rounded-full bg-transparent" />
                      <div className="w-10 h-1.5 rounded-full bg-[#D1D5DB]" />
                    </div>
                  </div>
                  {/* Radio Label */}
                  <div className="flex items-center gap-2 px-0.5 mt-1">
                    <div
                      className={`w-3.5 h-3.5 rounded-full flex items-center justify-center ${
                        theme === 'system' ? 'border-2 border-accent' : 'border border-[#4B5563]'
                      }`}
                    >
                      {theme === 'system' && <div className="w-1.5 h-1.5 rounded-full bg-accent" />}
                    </div>
                    <span className="text-[13px] font-semibold text-foreground">System</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* About Card */}
          <div className="rounded-[20px] p-5 border border-[#232733] bg-[#14161D] box-border shadow-sm">
            <h3 className="text-[18px] font-semibold text-foreground tracking-tight">About</h3>
            <p className="text-[13px] text-foreground-muted mt-0.5 mb-4">
              Version information for support.
            </p>

            {/* Version rows */}
            <div className="space-y-0 text-[13px]">
              <div className="py-2.5 border-b border-divider flex items-center justify-between gap-3">
                <span className="text-foreground-muted font-medium flex items-center gap-2">
                  <img src={youcutLogo} alt="" className="w-4 h-4 object-contain select-none" draggable={false} />
                  <span>YouCut</span>
                </span>
                <span className="font-semibold text-foreground">
                  v{updatesState?.tools?.youcut?.version || '2.0.0'}
                </span>
              </div>
              <div className="py-2.5 border-b border-divider flex items-center justify-between gap-3">
                <span className="text-foreground-muted font-medium">yt-dlp</span>
                <span className="font-semibold text-foreground font-mono">
                  {updatesState?.tools?.ytdlp?.version ? `v${updatesState.tools.ytdlp.version.replace(/^v/, '')}` : 'Checking...'}
                </span>
              </div>
              <div className="py-2.5 border-b border-divider flex items-center justify-between gap-3">
                <span className="text-foreground-muted font-medium">FFmpeg</span>
                <span
                  className="font-mono text-[12px] text-foreground select-all truncate max-w-[260px]"
                  title={updatesState?.tools?.ffmpeg?.version || ''}
                >
                  {updatesState?.tools?.ffmpeg?.version || 'Checking...'}
                </span>
              </div>
              <div className="py-2.5 border-b border-divider flex items-center justify-between gap-3">
                <span className="text-foreground-muted font-medium">JS Runtime</span>
                <span className={`font-semibold ${jsRuntimeLabel.startsWith('None') ? 'text-status-danger' : 'text-foreground'}`}>
                  {jsRuntimeLabel}
                </span>
              </div>
            </div>

            {/* Copy Diagnostics Button */}
            <button
              type="button"
              onClick={handleCopyDiagnostics}
              className="h-11 px-4 rounded-[12px] border border-[#2A2E3B] bg-[#1B1E27] text-foreground text-[13px] font-medium flex items-center gap-2 hover:bg-[#222632] active:scale-98 transition-all cursor-pointer mt-4"
            >
              <CopyIcon size={15} />
              <span>Copy diagnostics</span>
            </button>

            {/* Links */}
            <div className="flex items-center gap-3 mt-3 text-[12px] text-foreground-muted">
              <a
                href="#"
                onClick={async (e) => {
                  e.preventDefault();
                  const ok = await window.api?.openNotices?.();
                  if (!ok) showToast('THIRD_PARTY_NOTICES.md not found', 'error');
                }}
                className="hover:text-foreground transition-colors cursor-pointer"
              >
                Licenses
              </a>
              <span>·</span>
              <a
                href="https://github.com/Ady1107/YouCut-2.0"
                target="_blank"
                rel="noreferrer"
                className="hover:text-foreground transition-colors cursor-pointer"
              >
                GitHub
              </a>
              <span>·</span>
              <a
                href="https://github.com/Ady1107/YouCut-2.0/issues"
                target="_blank"
                rel="noreferrer"
                className="hover:text-foreground transition-colors cursor-pointer"
              >
                Report an issue
              </a>
            </div>
          </div>
        </div>

        {/* Downloads Card (Full Width) */}
        <div className="rounded-[20px] p-5 border border-[#232733] bg-[#14161D] box-border shadow-sm mt-5">
          <h3 className="text-[18px] font-semibold text-foreground tracking-tight">Downloads</h3>
          <p className="text-[13px] text-foreground-muted mt-0.5 mb-4">
            Defaults used for every new download.
          </p>

          {/* Default Output Folder */}
          <div className="mb-4">
            <div className="text-[12px] font-medium text-foreground-muted mb-1.5">
              Default output folder
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={outputFolder}
                className="flex-1 h-11 px-3.5 rounded-[12px] border border-[#2A2E3B] bg-[#0F1116] text-[13px] text-foreground font-mono truncate outline-none select-all focus:border-accent"
              />
              <button
                type="button"
                onClick={handleBrowseFolder}
                className="h-11 px-4 rounded-[12px] border border-[#2A2E3B] bg-[#1B1E27] text-foreground text-[13px] font-medium hover:bg-[#222632] active:scale-98 transition-all shrink-0 cursor-pointer"
              >
                Browse
              </button>
            </div>
          </div>

          {/* Stepper + Video Format + Trim Mode Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <div className="text-[12px] font-medium text-foreground-muted mb-1.5">
                Concurrent download fragments
              </div>
              <div className="h-11 rounded-[12px] border border-[#2A2E3B] bg-[#0F1116] flex items-center justify-between px-3">
                <button
                  type="button"
                  onClick={() => handleStepFragments(-1)}
                  className="w-7 h-7 flex items-center justify-center text-foreground hover:text-accent font-bold text-base cursor-pointer select-none active:scale-90 transition-transform"
                >
                  −
                </button>
                <span className="text-[13px] font-semibold text-foreground tabular-nums">
                  {fragments}
                </span>
                <button
                  type="button"
                  onClick={() => handleStepFragments(1)}
                  className="w-7 h-7 flex items-center justify-center text-foreground hover:text-accent font-bold text-base cursor-pointer select-none active:scale-90 transition-transform"
                >
                  +
                </button>
              </div>
              <div className="text-[11.5px] text-foreground-muted mt-1">
                More fragments download faster.
              </div>
            </div>

            <div className="relative">
              <div className="text-[12px] font-medium text-foreground-muted mb-1.5">
                Default video format
              </div>
              <div
                onClick={() => setFormatDropdownOpen(!formatDropdownOpen)}
                className="h-11 rounded-[12px] border border-[#2A2E3B] bg-[#0F1116] px-3.5 flex items-center justify-between text-[13px] font-medium text-foreground cursor-pointer hover:border-[#383D4E] transition-colors"
              >
                <span>{defaultFormat}</span>
                <ChevronDownIcon size={16} className="text-foreground-muted" />
              </div>
              {formatDropdownOpen && (
                <div className="absolute top-[72px] left-0 w-full rounded-[12px] border border-[#2A2E3B] bg-[#14161D] py-1 z-30 shadow-xl">
                  {['MP4', 'MOV'].map((fmt) => (
                    <div
                      key={fmt}
                      onClick={() => {
                        setDefaultFormat(fmt);
                        setFormatDropdownOpen(false);
                        window.api?.patchSettings?.({ downloads: { defaultVideoFormat: fmt.toLowerCase() } });
                      }}
                      className={`px-3.5 py-2 text-[13px] font-medium cursor-pointer hover:bg-[#1F232D] ${
                        defaultFormat === fmt ? 'text-accent font-semibold' : 'text-foreground'
                      }`}
                    >
                      {fmt}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="relative">
              <div className="text-[12px] font-medium text-foreground-muted mb-1.5">
                Default trim mode
              </div>
              <div
                onClick={() => setTrimDropdownOpen(!trimDropdownOpen)}
                className="h-11 rounded-[12px] border border-[#2A2E3B] bg-[#0F1116] px-3.5 flex items-center justify-between text-[13px] font-medium text-foreground cursor-pointer hover:border-[#383D4E] transition-colors"
              >
                <span>{trimMode}</span>
                <ChevronDownIcon size={16} className="text-foreground-muted" />
              </div>
              {trimDropdownOpen && (
                <div className="absolute top-[72px] left-0 w-full rounded-[12px] border border-[#2A2E3B] bg-[#14161D] py-1 z-30 shadow-xl">
                  {[
                    { label: 'Auto (recommended)', value: 'auto' },
                    { label: 'Fast (keyframes)', value: 'fast' },
                    { label: 'Exact (slower)', value: 'exact' }
                  ].map((opt) => (
                    <div
                      key={opt.value}
                      onClick={() => {
                        setTrimMode(opt.label);
                        setTrimDropdownOpen(false);
                        window.api?.patchSettings?.({ downloads: { trimMode: opt.value } });
                      }}
                      className={`px-3.5 py-2 text-[13px] font-medium cursor-pointer hover:bg-[#1F232D] ${
                        trimMode === opt.label ? 'text-accent font-semibold' : 'text-foreground'
                      }`}
                    >
                      {opt.label}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Compatibility & Sound Toggles */}
          <div className="mt-5 pt-4 border-t border-divider grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex items-start gap-3">
              <button
                type="button"
                role="switch"
                data-testid="toggle-whatsapp-youtube"
                aria-checked={whatsappCompatYouTube}
                onClick={() => {
                  const next = !whatsappCompatYouTube;
                  setWhatsappCompatYouTube(next);
                  window.api?.patchSettings?.({ downloads: { whatsappCompatYouTube: next } });
                }}
                className={`w-11 h-[26px] rounded-full transition-colors relative cursor-pointer focus:outline-none shrink-0 mt-0.5 ${
                  whatsappCompatYouTube ? 'bg-accent' : 'bg-track'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white transition-transform shadow-sm absolute top-[5px] ${
                    whatsappCompatYouTube ? 'left-[23px]' : 'left-[5px]'
                  }`}
                />
              </button>
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground leading-snug">
                  WhatsApp-compatible MP4 (YouTube)
                </div>
                <div className="text-[11.5px] text-foreground-muted leading-snug mt-0.5">
                  Converts YouTube MP4s to H.264 + AAC-LC + faststart. Instagram &amp; Facebook are always enabled.
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <button
                type="button"
                role="switch"
                data-testid="toggle-completion-sound"
                aria-checked={completionSound}
                onClick={() => {
                  const next = !completionSound;
                  setCompletionSound(next);
                  window.api?.patchSettings?.({ downloads: { completionSound: next } });
                }}
                className={`w-11 h-[26px] rounded-full transition-colors relative cursor-pointer focus:outline-none shrink-0 mt-0.5 ${
                  completionSound ? 'bg-accent' : 'bg-track'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white transition-transform shadow-sm absolute top-[5px] ${
                    completionSound ? 'left-[23px]' : 'left-[5px]'
                  }`}
                />
              </button>
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground leading-snug">
                  Completion sound
                </div>
                <div className="text-[11.5px] text-foreground-muted leading-snug mt-0.5">
                  Play a soft chime when a download or playlist finishes.
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Subtle Creator Signature */}
        <footer className="flex flex-col items-center justify-center gap-2 pt-3 pb-1 select-none">
          <div className="w-20 h-px bg-gradient-to-r from-transparent via-border-strong to-transparent" />
          <div className="group inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-transparent hover:border-border hover:bg-card/80 transition-all duration-200 text-[11px] text-foreground-muted tracking-wide">
            <span>Made with</span>
            <span
              role="img"
              aria-label="love"
              className="inline-block text-[11.5px] leading-none transition-transform duration-200 group-hover:scale-125 motion-safe:group-hover:animate-pulse"
            >
              ❤️
            </span>
            <span>by</span>
            <span className="font-display font-bold tracking-[0.16em] text-accent-tintText">
              SHUBH
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
};
