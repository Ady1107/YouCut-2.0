import React, { useState, useEffect, useCallback } from 'react';
import { useNavigation } from '../context/NavigationContext';
import { formatBytes } from '../../../shared/format';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import {
  LinkIcon,
  YouTubeIcon,
  InstagramIcon,
  FacebookIcon,
  ScissorsIcon,
  DownloadIcon,
  FolderIcon,
  PlayIcon
} from '../components/Icons';
import { readClipboardText } from '../utils/clipboard';
import { secondsToMs } from '../utils/time';
import type { HistoryRecord } from './History';

const PLATFORM_STYLES: Record<
  'youtube' | 'instagram' | 'facebook',
  {
    label: string;
    bg: string;
    text: string;
    borderHover: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
  }
> = {
  youtube: {
    label: 'YouTube',
    bg: 'bg-[var(--accent-youtube-tint)]',
    text: 'text-[var(--accent-youtube-tint-text)]',
    borderHover: 'hover:border-accent',
    icon: YouTubeIcon
  },
  instagram: {
    label: 'Instagram',
    bg: 'bg-[var(--accent-instagram-tint)]',
    text: 'text-[var(--accent-instagram-tint-text)]',
    borderHover: 'hover:border-[var(--accent-instagram)]',
    icon: InstagramIcon
  },
  facebook: {
    label: 'Facebook',
    bg: 'bg-[var(--accent-facebook-tint)]',
    text: 'text-[var(--accent-facebook-tint-text)]',
    borderHover: 'hover:border-[var(--accent-facebook)]',
    icon: FacebookIcon
  }
};

export const Home: React.FC = () => {
  const [inputUrl, setInputUrl] = useState('');
  const [recentDownloads, setRecentDownloads] = useState<HistoryRecord[]>([]);
  const [totalHistoryCount, setTotalHistoryCount] = useState(0);
  const { currentRoute, navigate, showToast } = useNavigation();

  const loadRecentDownloads = useCallback(async () => {
    try {
      if (typeof window !== 'undefined' && window.api?.getHistory) {
        const records = (await window.api.getHistory()) as HistoryRecord[];
        const sorted = [...(records || [])].sort(
          (a, b) => (b.downloadedAt || 0) - (a.downloadedAt || 0)
        );
        setTotalHistoryCount(sorted.length);
        setRecentDownloads(sorted.slice(0, 5));
      }
    } catch (err) {
      console.error('[Home] Failed to load recent downloads:', err);
    }
  }, []);

  useEffect(() => {
    loadRecentDownloads();
    const unsub = window.api?.onHistoryUpdated?.(() => {
      loadRecentDownloads();
    });
    const handleFocus = () => loadRecentDownloads();
    window.addEventListener('focus', handleFocus);
    return () => {
      unsub?.();
      window.removeEventListener('focus', handleFocus);
    };
  }, [loadRecentDownloads]);

  useEffect(() => {
    if (currentRoute === 'home') {
      loadRecentDownloads();
    }
  }, [currentRoute, loadRecentDownloads]);

  const handleRouteByUrl = (urlToRoute: string) => {
    const trimmed = urlToRoute.trim();
    if (!trimmed) {
      showToast('Please paste a video URL', 'info');
      return;
    }

    if (trimmed.includes('youtube.com') || trimmed.includes('youtu.be')) {
      navigate('youtube', { url: trimmed });
    } else if (trimmed.includes('instagram.com')) {
      navigate('instagram', { url: trimmed });
    } else if (trimmed.includes('facebook.com') || trimmed.includes('fb.watch')) {
      navigate('facebook', { url: trimmed });
    } else {
      showToast('URL detected, opening YouTube clipper', 'info');
      navigate('youtube', { url: trimmed });
    }
  };

  const handlePaste = async () => {
    try {
      const text = await readClipboardText();
      if (text && text.trim()) {
        const cleanText = text.trim();
        setInputUrl(cleanText);
        showToast('URL pasted from clipboard', 'info');
      } else {
        showToast('Clipboard is empty or does not contain text', 'info');
      }
    } catch {
      showToast('Could not access clipboard', 'error');
    }
  };

  const handleShowInFolder = async (filePath: string) => {
    try {
      if (window.api?.openFolder) {
        const ok = await window.api.openFolder(filePath);
        if (!ok) showToast('File may have been moved or deleted', 'error');
      }
    } catch {
      showToast('Could not open folder', 'error');
    }
  };

  const handleOpenFile = async (filePath: string) => {
    try {
      if (window.api?.openFile) {
        const ok = await window.api.openFile(filePath);
        if (!ok) showToast('Could not play file (file may have been moved)', 'error');
      }
    } catch {
      showToast('Could not play file', 'error');
    }
  };

  const formatRecentDate = (timestamp: number): string => {
    if (!timestamp) return '—';
    const diffMs = Date.now() - timestamp;
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    return new Date(timestamp).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric'
    });
  };

  return (
    <div className="flex-1 overflow-y-auto min-w-0 w-full">
      <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto w-full box-border">
        {/* Hero Welcome */}
        <div className="flex flex-col gap-2 pt-1">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-accent-tint text-accent-tintText text-xs font-semibold w-fit">
            <ScissorsIcon size={14} />
            <span>Desktop Video & Audio Clipper</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Welcome to YouCut
          </h1>
          <p className="text-foreground-muted text-sm max-w-xl leading-relaxed">
            Clip, trim and download high-quality videos and audio directly to your computer. Frame-accurate cuts without bloat, ads, or web servers.
          </p>
        </div>

        {/* Central Quick-Paste Box with Auto-routing */}
        <Card className="p-4 sm:p-6 bg-card border-border-strong shadow-sm rounded-[18px]">
          <div className="text-xs font-semibold tracking-wider text-foreground-muted uppercase mb-3">
            Instant Clip from Any Platform
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
            <label className="flex-1 min-w-0 h-[50px] sm:h-[52px] box-border flex items-center gap-3 px-4 rounded-[14px] bg-inset border border-border-strong focus-within:border-accent transition-colors">
              <LinkIcon size={18} className="text-foreground-muted flex-none" />
              <input
                type="text"
                value={inputUrl}
                onChange={(e) => setInputUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleRouteByUrl(inputUrl);
                }}
                placeholder="Paste any YouTube, Instagram or Facebook URL..."
                className="flex-1 min-w-0 bg-transparent border-0 outline-none text-foreground font-sans text-[14px] sm:text-[15px] placeholder:text-foreground-subtle"
              />
            </label>

            <div className="flex items-center gap-2.5 flex-none">
              <Button variant="secondary" size="lg" onClick={handlePaste} className="px-5">
                Paste
              </Button>
              <Button
                variant="primary"
                size="lg"
                onClick={() => handleRouteByUrl(inputUrl)}
                className="px-6 whitespace-nowrap"
              >
                Open & Trim
              </Button>
            </div>
          </div>
          <div className="flex items-center gap-4 mt-3 text-xs text-foreground-muted px-1">
            <span>Supported: YouTube Videos & Shorts · Instagram Reels · Facebook Videos</span>
          </div>
        </Card>

        {/* Supported Platforms Cards */}
        <div>
          <div className="font-display text-base font-semibold text-foreground mb-3 px-1">
            Platforms
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* YouTube Card */}
            <div
              onClick={() => navigate('youtube')}
              className="group cursor-pointer p-5 rounded-[18px] bg-card border border-border hover:border-accent hover:bg-surface/60 transition-all flex flex-col justify-between shadow-sm"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="w-10 h-10 rounded-[12px] bg-[var(--accent-youtube-tint)] border border-accent/30 flex items-center justify-center text-[var(--accent-youtube-tint-text)]">
                    <YouTubeIcon size={22} />
                  </div>
                  <span className="text-[11px] font-semibold text-status-success bg-status-successTint px-2 py-0.5 rounded-full">
                    Available
                  </span>
                </div>
                <div className="font-display text-lg font-semibold text-foreground group-hover:text-accent transition-colors">
                  YouTube
                </div>
                <p className="text-xs text-foreground-muted mt-1 leading-relaxed">
                  Full videos, Shorts, audio extraction (MP3/WAV), frame-accurate trimming, and chapter splitting.
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-divider flex items-center justify-between text-xs font-semibold text-foreground-subtle group-hover:text-foreground">
                <span>Open Clipper</span>
                <span>→</span>
              </div>
            </div>

            {/* Instagram Card */}
            <div
              onClick={() => navigate('instagram')}
              className="group cursor-pointer p-5 rounded-[18px] bg-card border border-border hover:border-[var(--accent-instagram)] hover:bg-surface/60 transition-all flex flex-col justify-between shadow-sm"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="w-10 h-10 rounded-[12px] bg-[var(--accent-instagram-tint)] border border-[var(--accent-instagram)]/30 flex items-center justify-center text-[var(--accent-instagram-tint-text)]">
                    <InstagramIcon size={22} />
                  </div>
                  <span className="text-[11px] font-semibold text-status-success bg-status-successTint px-2 py-0.5 rounded-full">
                    Available
                  </span>
                </div>
                <div className="font-display text-lg font-semibold text-foreground group-hover:text-[var(--accent-instagram-tint-text)] transition-colors">
                  Instagram
                </div>
                <p className="text-xs text-foreground-muted mt-1 leading-relaxed">
                  Instagram Reels and public video posts with quality selector and audio extraction (MP3/M4A/WAV).
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-divider flex items-center justify-between text-xs font-semibold text-foreground-subtle group-hover:text-foreground">
                <span>Open Downloader</span>
                <span>→</span>
              </div>
            </div>

            {/* Facebook Card */}
            <div
              onClick={() => navigate('facebook')}
              className="group cursor-pointer p-5 rounded-[18px] bg-card border border-border hover:border-[var(--accent-facebook)] hover:bg-surface/60 transition-all flex flex-col justify-between shadow-sm"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="w-10 h-10 rounded-[12px] bg-[var(--accent-facebook-tint)] border border-[var(--accent-facebook)]/30 flex items-center justify-center text-[var(--accent-facebook-tint-text)]">
                    <FacebookIcon size={22} />
                  </div>
                  <span className="text-[11px] font-semibold text-status-success bg-status-successTint px-2 py-0.5 rounded-full">
                    Available
                  </span>
                </div>
                <div className="font-display text-lg font-semibold text-foreground group-hover:text-[var(--accent-facebook-tint-text)] transition-colors">
                  Facebook
                </div>
                <p className="text-xs text-foreground-muted mt-1 leading-relaxed">
                  Facebook Watch videos, public posts, and Reels with quality selector and audio extraction (MP3/M4A/WAV).
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-divider flex items-center justify-between text-xs font-semibold text-foreground-subtle group-hover:text-foreground">
                <span>Open Downloader</span>
                <span>→</span>
              </div>
            </div>
          </div>
        </div>

        {/* Recent Downloads (Live from HistoryStore) */}
        <Card className="p-4 sm:p-5 rounded-[18px] bg-card border-border shadow-sm flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display font-semibold text-base text-foreground leading-tight">
                Recent Downloads
              </h2>
              <p className="text-xs text-foreground-muted mt-0.5">
                Videos and clips saved to your library
              </p>
            </div>
            {totalHistoryCount > 0 && (
              <button
                type="button"
                onClick={() => navigate('history')}
                className="text-xs font-semibold text-accent-tintText hover:underline whitespace-nowrap flex-none cursor-pointer"
              >
                View all ({totalHistoryCount}) →
              </button>
            )}
          </div>

          {recentDownloads.length === 0 ? (
            <div className="py-8 flex flex-col items-center justify-center text-center gap-2 text-foreground-muted">
              <DownloadIcon size={28} className="text-foreground-muted/60 mb-1" />
              <div className="text-sm font-semibold text-foreground-subtle">
                No recent downloads yet
              </div>
              <div className="text-xs max-w-sm">
                Paste a link above or open any platform from the sidebar to trim and download your first clip.
              </div>
            </div>
          ) : (
            <div className="rounded-[14px] bg-inset border border-border-subtle overflow-hidden">
              {recentDownloads.map((item) => {
                const pStyle = PLATFORM_STYLES[item.platform] || PLATFORM_STYLES.youtube;
                const PIcon = pStyle.icon;

                return (
                  <div
                    key={item.id}
                    className="px-3.5 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 border-b border-divider last:border-b-0 hover:bg-surface/65 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div
                        className={`w-9 h-9 rounded-[10px] ${pStyle.bg} ${pStyle.text} flex items-center justify-center flex-none`}
                        title={pStyle.label}
                      >
                        <PIcon size={16} />
                      </div>
                      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="text-[13px] font-semibold text-foreground truncate min-w-0"
                            title={item.title}
                          >
                            {item.title}
                          </span>
                          {item.groupTitle && (
                            <span
                              className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-surface border border-border-subtle text-[10px] text-foreground-muted truncate max-w-[140px] flex-none"
                              title={item.groupTitle}
                            >
                              {item.groupTitle}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center flex-wrap gap-1.5 text-[11px] text-foreground-muted">
                          <span className="font-mono">
                            {item.format} · {item.quality}
                          </span>
                          <span className="text-foreground-subtle">·</span>
                          <span>
                            {item.isFullVideo
                              ? 'Full video'
                              : `Clip ${secondsToMs(item.startSec || 0)} – ${secondsToMs(item.endSec || item.durationSeconds)}`}
                          </span>
                          <span className="text-foreground-subtle">·</span>
                          <span className="font-mono tabular-nums">{formatBytes(item.fileSizeBytes)}</span>
                          <span className="text-foreground-subtle">·</span>
                          <span className="tabular-nums">{formatRecentDate(item.downloadedAt)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-none ml-auto">
                      <button
                        type="button"
                        onClick={() => handleShowInFolder(item.filePath)}
                        aria-label="Show in folder"
                        title="Show in folder"
                        className="h-8 px-2.5 rounded-[8px] bg-surface border border-border text-foreground hover:bg-surface-hover hover:border-border-strong transition-colors flex items-center gap-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
                      >
                        <FolderIcon size={12} />
                        <span className="hidden md:inline">Folder</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenFile(item.filePath)}
                        aria-label="Play file"
                        title="Play file"
                        className="h-8 px-2.5 rounded-[8px] bg-accent-tint text-accent-tintText border border-accent/25 hover:bg-accent hover:text-accent-onAccent transition-colors flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        <PlayIcon size={12} />
                        <span>Play</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
