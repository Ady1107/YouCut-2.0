import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useNavigation } from '../context/NavigationContext';
import { formatBytes } from '../../../shared/format';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import {
  HistoryIcon,
  SearchIcon,
  ScissorsIcon,
  TrashIcon,
  FolderIcon,
  PlayIcon,
  ChevronDownIcon,
  CheckIcon,
  RefreshCwIcon,
  LinkIcon
} from '../components/Icons';
import { secondsToMs } from '../utils/time';
import { writeClipboardText } from '../utils/clipboard';
import { PlatformFilterTabs } from '../components/PlatformFilterTabs';
import { SortDropdown, SortOption } from '../components/SortDropdown';
import { PLATFORM_STYLES, PlatformFilter } from '../utils/platform';

export interface HistoryRecord {
  id: string;
  title: string;
  url: string;
  platform: 'youtube' | 'instagram' | 'facebook';
  format: string;
  quality: string;
  durationFormatted: string;
  durationSeconds: number;
  filePath: string;
  fileSizeBytes: number;
  downloadedAt: number;
  isFullVideo: boolean;
  startSec?: number;
  endSec?: number;
  groupId?: string;
  groupTitle?: string;
  indexInGroup?: number;
  totalInGroup?: number;
  fileExists?: boolean;
}

interface HistoryGroup {
  groupId: string;
  groupTitle: string;
  platform: 'youtube' | 'instagram' | 'facebook';
  format: string;
  quality: string;
  items: HistoryRecord[];
  totalSizeBytes: number;
  downloadedAt: number;
  folderPath: string;
}

export const HistoryRoute: React.FC = () => {
  const { currentRoute, navigate, showToast } = useNavigation();
  const prefersReducedMotion = useReducedMotion();
  const [historyItems, setHistoryItems] = useState<HistoryRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>(() => {
    try {
      const saved = localStorage.getItem('youcut_history_sort');
      if (
        saved &&
        ['newest', 'oldest', 'title_asc', 'title_desc', 'size_desc', 'size_asc'].includes(saved)
      ) {
        return saved as SortOption;
      }
    } catch {}
    return 'newest';
  });
  const handleSelectSort = (next: SortOption) => {
    setSortBy(next);
    try {
      localStorage.setItem('youcut_history_sort', next);
    } catch {}
  };
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const handleCopyUrl = async (id: string, targetUrl?: string) => {
    const cleanUrl = (targetUrl || '').trim();
    if (!cleanUrl) {
      showToast('No source video link available for this item', 'info');
      return;
    }
    const ok = await writeClipboardText(cleanUrl);
    if (ok) {
      setCopiedId(id);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1600);
      showToast('Video link copied', 'success');
    } else {
      showToast('Could not copy video link', 'error');
    }
  };

  const loadHistory = async () => {
    setIsRefreshing(true);
    try {
      if (typeof window !== 'undefined' && window.api?.getHistory) {
        const records = await window.api.getHistory();
        setHistoryItems(records as HistoryRecord[]);
      }
    } catch (err) {
      console.error('[History] Failed to load history:', err);
    } finally {
      setTimeout(() => setIsRefreshing(false), 260);
    }
  };

  useEffect(() => {
    loadHistory();

    const unsub = window.api?.onHistoryUpdated?.(() => {
      loadHistory();
    });

    const handleFocus = () => loadHistory();
    window.addEventListener('focus', handleFocus);

    return () => {
      unsub?.();
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  // Reload history automatically whenever user navigates to the History tab
  useEffect(() => {
    if (currentRoute === 'history') {
      loadHistory();
    }
  }, [currentRoute]);

  const handleClearHistory = async () => {
    try {
      if (window.api?.clearHistory) {
        await window.api.clearHistory();
        setHistoryItems([]);
        showToast('Download history cleared', 'info');
      }
    } catch {
      showToast('Failed to clear download history', 'error');
    }
  };

  const handleRemoveItem = async (id: string) => {
    try {
      if (window.api?.removeHistoryItem) {
        await window.api.removeHistoryItem(id);
        setHistoryItems((prev) => prev.filter((i) => i.id !== id));
        showToast('Item removed from history', 'info');
      }
    } catch {
      showToast('Failed to remove item', 'error');
    }
  };

  const handleRemoveMissing = async () => {
    try {
      if (window.api?.removeMissingHistory) {
        const removed = await window.api.removeMissingHistory();
        await loadHistory();
        showToast(
          removed > 0
            ? `Removed ${removed} missing ${removed === 1 ? 'record' : 'records'} from history`
            : 'No missing files found',
          'info'
        );
      }
    } catch {
      showToast('Failed to remove missing items', 'error');
    }
  };

  const handleRemoveGroup = async (ids: string[]) => {
    try {
      for (const id of ids) {
        if (window.api?.removeHistoryItem) {
          await window.api.removeHistoryItem(id);
        }
      }
      setHistoryItems((prev) => prev.filter((i) => !ids.includes(i.id)));
      showToast('Playlist removed from history', 'info');
    } catch {
      showToast('Failed to remove playlist from history', 'error');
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

  const toggleGroupCollapse = (groupId: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId]
    }));
  };

  const formatDate = (timestamp: number): string => {
    if (!timestamp) return '—';
    const d = new Date(timestamp);
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const formatFileNamePreview = (filePath: string): string => {
    if (!filePath) return '—';
    const parts = filePath.split(/[/\\]/).filter(Boolean);
    if (parts.length <= 3) return filePath;
    return `...\\${parts.slice(-3).join('\\')}`;
  };

  // Summary metrics derived from existing history records (read-only)
  const summaryStats = useMemo(() => {
    const totalBytes = historyItems.reduce((sum, item) => sum + (item.fileSizeBytes || 0), 0);
    const playlistIds = new Set(historyItems.map((i) => i.groupId).filter(Boolean));
    const latestTimestamp = historyItems.reduce((max, item) => Math.max(max, item.downloadedAt || 0), 0);

    const platformCounts: Record<PlatformFilter, number> = {
      all: historyItems.length,
      youtube: 0,
      instagram: 0,
      facebook: 0
    };
    for (const item of historyItems) {
      if (item.platform in platformCounts) {
        platformCounts[item.platform]++;
      }
    }

    const missingCount = historyItems.filter((i) => i.fileExists === false).length;

    return {
      totalDownloads: historyItems.length,
      playlistCount: playlistIds.size,
      totalSizeFormatted: totalBytes > 0 ? formatBytes(totalBytes) : '0 MB',
      latestFormatted: latestTimestamp > 0 ? formatDate(latestTimestamp) : '—',
      platformCounts,
      missingCount
    };
  }, [historyItems]);

  // Filter items
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return historyItems.filter((item) => {
      const matchesQuery =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        (item.groupTitle && item.groupTitle.toLowerCase().includes(q));
      const matchesPlatform = platformFilter === 'all' || item.platform === platformFilter;
      return matchesQuery && matchesPlatform;
    });
  }, [historyItems, searchQuery, platformFilter]);

  // Group items: assemble playlists/shorts into HistoryGroup and keep standalone items separate
  const groupedEntries = useMemo(() => {
    type HistoryEntry =
      | { type: 'single'; record: HistoryRecord }
      | { type: 'group'; group: HistoryGroup };

    const entries: HistoryEntry[] = [];
    const groupMap = new Map<string, HistoryGroup>();

    for (const item of filteredItems) {
      if (item.groupId) {
        if (!groupMap.has(item.groupId)) {
          let dir = '';
          if (item.filePath) {
            const parts = item.filePath.split(/[/\\]/);
            parts.pop();
            dir = parts.join('\\');
          }
          const group: HistoryGroup = {
            groupId: item.groupId,
            groupTitle: item.groupTitle || 'Playlist',
            platform: item.platform,
            format: item.format,
            quality: item.quality,
            items: [item],
            totalSizeBytes: item.fileSizeBytes || 0,
            downloadedAt: item.downloadedAt,
            folderPath: dir || item.filePath
          };
          groupMap.set(item.groupId, group);
          entries.push({ type: 'group', group });
        } else {
          const group = groupMap.get(item.groupId)!;
          group.items.push(item);
          group.totalSizeBytes += item.fileSizeBytes || 0;
          if (item.downloadedAt > group.downloadedAt) {
            group.downloadedAt = item.downloadedAt;
          }
        }
      } else {
        entries.push({ type: 'single', record: item });
      }
    }

    // Order playlist children cleanly in ascending track order
    for (const group of groupMap.values()) {
      group.items.sort((a, b) => {
        const ai = a.indexInGroup ?? Number.MAX_SAFE_INTEGER;
        const bi = b.indexInGroup ?? Number.MAX_SAFE_INTEGER;
        if (ai !== bi) return ai - bi;
        return a.downloadedAt - b.downloadedAt;
      });
    }

    const getTime = (e: HistoryEntry) =>
      e.type === 'group' ? e.group.downloadedAt || 0 : e.record.downloadedAt || 0;
    const getTitle = (e: HistoryEntry) =>
      e.type === 'group' ? e.group.groupTitle || '' : e.record.title || '';
    const getSize = (e: HistoryEntry) =>
      e.type === 'group' ? e.group.totalSizeBytes || 0 : e.record.fileSizeBytes || 0;

    if (sortBy === 'newest') {
      entries.sort((a, b) => getTime(b) - getTime(a));
    } else if (sortBy === 'oldest') {
      entries.sort((a, b) => getTime(a) - getTime(b));
    } else if (sortBy === 'title_asc') {
      entries.sort((a, b) => getTitle(a).localeCompare(getTitle(b)));
    } else if (sortBy === 'title_desc') {
      entries.sort((a, b) => getTitle(b).localeCompare(getTitle(a)));
    } else if (sortBy === 'size_desc') {
      entries.sort((a, b) => getSize(b) - getSize(a));
    } else if (sortBy === 'size_asc') {
      entries.sort((a, b) => getSize(a) - getSize(b));
    }

    return entries;
  }, [filteredItems, sortBy]);

  const hasActiveFilters = searchQuery.trim().length > 0 || platformFilter !== 'all';

  return (
    <div className="flex-1 overflow-y-auto min-w-0 w-full">
      <div className="max-w-5xl mx-auto w-full p-4 sm:p-6 lg:p-8 flex flex-col gap-5 box-border">
        {/* Header */}
        <div className="flex flex-none flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center flex-wrap gap-2.5 sm:gap-3">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                Download History
              </h1>
              <span className="px-3 py-0.5 rounded-full bg-surface border border-border text-foreground-subtle text-xs font-semibold select-none tabular-nums">
                {summaryStats.totalDownloads} {summaryStats.totalDownloads === 1 ? 'download' : 'downloads'}
              </span>
              {summaryStats.missingCount > 0 && (
                <span
                  data-testid="history-missing-badge"
                  className="px-2.5 py-0.5 rounded-full bg-status-dangerTint border border-status-danger/30 text-status-danger text-xs font-semibold select-none tabular-nums"
                >
                  {summaryStats.missingCount} missing
                </span>
              )}
            </div>
            <p className="text-foreground-muted text-xs">
              Review completed clips and playlists, check file sizes, and jump directly to files on disk.
            </p>
          </div>

          <div className="flex items-center flex-wrap gap-2 flex-none">
            {summaryStats.missingCount > 0 && (
              <Button
                variant="secondary"
                size="md"
                data-testid="history-remove-missing-btn"
                onClick={handleRemoveMissing}
                className="flex items-center gap-1.5 border-status-danger/35 bg-status-dangerTint text-status-danger hover:brightness-105 whitespace-nowrap"
                title="Remove entries whose files were deleted or moved from disk"
              >
                <TrashIcon size={14} />
                <span>Remove missing ({summaryStats.missingCount})</span>
              </Button>
            )}
            <Button
              variant="secondary"
              size="md"
              onClick={loadHistory}
              className="flex items-center gap-1.5 whitespace-nowrap"
              title="Refresh history"
            >
              <RefreshCwIcon size={14} className={isRefreshing ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </Button>
            <Button
              variant="ghost"
              size="md"
              disabled={historyItems.length === 0}
              onClick={handleClearHistory}
              className="flex items-center gap-1.5 text-foreground-muted hover:text-status-danger disabled:opacity-30 whitespace-nowrap"
            >
              <TrashIcon size={14} />
              <span>Clear history</span>
            </Button>
          </div>
        </div>

        {/* Overview KPI Strip */}
        <Card className="flex-none p-4 sm:p-5 rounded-[18px] bg-card border-border shadow-sm">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6">
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-foreground-muted tracking-wider select-none mb-1">
                Downloads
              </span>
              <span className="font-display font-bold text-xl sm:text-2xl text-foreground tabular-nums truncate">
                {summaryStats.totalDownloads}
              </span>
            </div>

            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-foreground-muted tracking-wider select-none mb-1">
                Playlists
              </span>
              <span className="font-display font-bold text-xl sm:text-2xl text-foreground tabular-nums truncate">
                {summaryStats.playlistCount}
              </span>
            </div>

            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-foreground-muted tracking-wider select-none mb-1">
                Total size
              </span>
              <span className="font-display font-bold text-xl sm:text-2xl text-foreground font-mono tabular-nums truncate">
                {summaryStats.totalSizeFormatted}
              </span>
            </div>

            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-foreground-muted tracking-wider select-none mb-1">
                Latest
              </span>
              <span className="font-display font-semibold text-sm sm:text-base text-foreground tabular-nums truncate mt-1">
                {summaryStats.latestFormatted}
              </span>
            </div>
          </div>
        </Card>

        {/* Search, Sort & Platform Filter Bar */}
        <div className="flex flex-none flex-col gap-3 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 min-w-0">
            <label className="shrink-0 w-full sm:w-auto sm:flex-1 min-w-0 h-11 box-border flex items-center gap-2.5 px-3.5 rounded-[14px] bg-inset border border-border hover:border-border-strong focus-within:border-accent transition-colors">
              <SearchIcon size={15} className="text-foreground-muted flex-none" />
              <input
                type="text"
                data-testid="history-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by title, playlist, or URL..."
                className="flex-1 min-w-0 bg-transparent border-0 outline-none text-foreground font-sans text-[13px] placeholder:text-foreground-subtle"
                aria-label="Search download history"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  title="Clear search"
                  className="w-6 h-6 rounded-full flex items-center justify-center text-foreground-muted hover:text-foreground hover:bg-surface transition-colors flex-none text-xs cursor-pointer"
                >
                  ✕
                </button>
              )}
            </label>

            <SortDropdown
              value={sortBy}
              onChange={handleSelectSort}
              ariaLabel="Sort history"
              testId="history-sort-trigger"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
            <PlatformFilterTabs
              activePlatform={platformFilter}
              counts={summaryStats.platformCounts}
              onSelect={setPlatformFilter}
              ariaLabel="Filter history by platform"
            />

            <span
              data-testid="history-shown-count"
              className="text-xs text-foreground-muted font-medium tabular-nums whitespace-nowrap flex-none ml-auto"
            >
              {filteredItems.length} of {historyItems.length} shown
            </span>
          </div>
        </div>

        {/* History Items or Empty State */}
        {groupedEntries.length === 0 ? (
          <Card className="p-12 rounded-[18px] bg-card border-border-strong flex flex-col items-center justify-center text-center gap-4 shadow-sm">
            <div className="w-16 h-16 rounded-[14px] bg-surface border border-border flex items-center justify-center text-foreground-muted">
              {hasActiveFilters ? <SearchIcon size={28} /> : <HistoryIcon size={30} />}
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="font-display font-semibold text-lg text-foreground">
                {hasActiveFilters ? 'No matching downloads' : 'No download history yet'}
              </h3>
              <p className="text-foreground-muted text-xs max-w-md leading-relaxed">
                {hasActiveFilters
                  ? 'Try adjusting your search keywords or switching the platform filter back to All.'
                  : 'Videos and audio clips you download will appear here with one-click access to open their folders or play them.'}
              </p>
            </div>
            <div className="flex items-center gap-2.5 mt-1">
              {hasActiveFilters ? (
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    setSearchQuery('');
                    setPlatformFilter('all');
                  }}
                >
                  Clear filters
                </Button>
              ) : (
                <>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={loadHistory}
                    className="flex items-center gap-2"
                  >
                    <RefreshCwIcon size={14} />
                    <span>Refresh</span>
                  </Button>
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => navigate('youtube')}
                    className="flex items-center gap-2"
                  >
                    <ScissorsIcon size={16} />
                    <span>Start Clipping</span>
                  </Button>
                </>
              )}
            </div>
          </Card>
        ) : (
          <div className="flex flex-col gap-3.5 pb-6">
            {groupedEntries.map((entry, entryIdx) => {
              if (entry.type === 'single') {
                const item = entry.record;
                const isMissing = item.fileExists === false;
                const pStyle = PLATFORM_STYLES[item.platform] || PLATFORM_STYLES.youtube;
                const PIcon = pStyle.icon;

                return (
                  <motion.div
                    key={item.id}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.2, delay: Math.min(entryIdx, 6) * 0.03 }
                    }
                  >
                    <Card className={`p-4 sm:p-5 bg-card border-border ${pStyle.hoverBorder} flex flex-col gap-3 shadow-sm transition-colors rounded-[18px] group`}>
                      <div className="flex items-start gap-3.5 min-w-0">
                        {/* Platform Media Tile */}
                        <div
                          className={`w-11 h-11 rounded-[12px] ${pStyle.bg} ${pStyle.text} border border-border-subtle flex items-center justify-center flex-none transition-transform duration-150 group-hover:scale-[1.03]`}
                          title={pStyle.label}
                        >
                          <PIcon size={20} />
                        </div>

                        {/* Title & Meta */}
                        <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-3 min-w-0">
                            <h3
                              className="font-display font-semibold text-[15px] text-foreground truncate min-w-0 leading-snug"
                              title={item.title}
                            >
                              {item.title}
                            </h3>
                            <span className="text-[11px] text-foreground-subtle font-mono tabular-nums whitespace-nowrap flex-none pt-0.5">
                              {formatDate(item.downloadedAt)}
                            </span>
                          </div>

                          <div className="flex items-center flex-wrap gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap ${pStyle.bg} ${pStyle.text}`}
                            >
                              <PIcon size={11} />
                              <span>{pStyle.label}</span>
                            </span>
                            <span className="px-2 py-0.5 rounded-[6px] bg-chip-bg text-chip-text text-[11px] font-mono font-medium border border-border-subtle whitespace-nowrap">
                              {item.format} · {item.quality}
                            </span>
                            <span className="px-2 py-0.5 rounded-[6px] bg-surface text-foreground-muted text-[11px] whitespace-nowrap">
                              {item.isFullVideo
                                ? 'Full video'
                                : `Clip ${secondsToMs(item.startSec || 0)} – ${secondsToMs(item.endSec || item.durationSeconds)}`}
                            </span>
                            <span className="text-xs text-foreground-muted font-mono tabular-nums whitespace-nowrap ml-0.5">
                              {formatBytes(item.fileSizeBytes)}
                            </span>
                            {isMissing && (
                              <span
                                data-testid={`history-missing-pill-${item.id}`}
                                className="px-2 py-0.5 rounded-full bg-status-dangerTint text-status-danger text-[11px] font-semibold border border-status-danger/30 whitespace-nowrap"
                              >
                                Missing on disk
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Path & Action Bar */}
                      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 px-3 py-2 rounded-[12px] bg-inset border border-border-subtle">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <FolderIcon size={13} className={`${isMissing ? 'text-status-danger/80' : 'text-foreground-subtle'} flex-none`} />
                          <span
                            className={`text-[11.5px] font-mono truncate min-w-0 ${
                              isMissing ? 'text-status-danger/85 line-through opacity-85' : 'text-foreground-muted'
                            }`}
                            title={isMissing ? `File missing: ${item.filePath}` : item.filePath}
                          >
                            {formatFileNamePreview(item.filePath)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 flex-none ml-auto">
                          <button
                            type="button"
                            data-testid={`history-copy-link-${item.id}`}
                            disabled={!item.url}
                            onClick={() => handleCopyUrl(item.id, item.url)}
                            aria-label={copiedId === item.id ? 'Video link copied' : 'Copy video link'}
                            title={
                              !item.url
                                ? 'No source URL saved'
                                : copiedId === item.id
                                  ? 'Copied!'
                                  : `Copy video link: ${item.url}`
                            }
                            className={`w-8 h-8 rounded-[10px] border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                              copiedId === item.id
                                ? 'bg-status-successTint border-status-success/40 text-status-success'
                                : 'bg-surface border-border text-foreground-muted hover:text-foreground hover:border-border-strong'
                            }`}
                          >
                            {copiedId === item.id ? <CheckIcon size={13} strokeWidth={2.6} /> : <LinkIcon size={13} />}
                          </button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={isMissing}
                            title={isMissing ? 'File was moved or deleted from disk' : 'Show in folder'}
                            onClick={() => handleShowInFolder(item.filePath)}
                            className="h-8 px-2.5 flex items-center gap-1.5 whitespace-nowrap text-xs disabled:opacity-40"
                          >
                            <FolderIcon size={12} />
                            <span>Show in folder</span>
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={isMissing}
                            title={isMissing ? 'File was moved or deleted from disk' : 'Play file'}
                            onClick={() => handleOpenFile(item.filePath)}
                            className="h-8 px-3 flex items-center gap-1.5 whitespace-nowrap text-xs disabled:opacity-40"
                          >
                            <PlayIcon size={12} />
                            <span>Play file</span>
                          </Button>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            aria-label="Remove from history"
                            title="Remove from history"
                            className="w-8 h-8 rounded-[10px] flex items-center justify-center text-foreground-muted hover:text-status-danger hover:bg-status-dangerTint transition-colors cursor-pointer"
                          >
                            <TrashIcon size={13} />
                          </button>
                        </div>
                      </div>
                    </Card>
                  </motion.div>
                );
              }

              // Playlist / Shorts Group Card
              const group = entry.group;
              const pStyle = PLATFORM_STYLES[group.platform] || PLATFORM_STYLES.youtube;
              const PIcon = pStyle.icon;
              const isCollapsed = Boolean(collapsedGroups[group.groupId]);
              const childIds = group.items.map((i) => i.id);
              const groupMissingCount = group.items.filter((i) => i.fileExists === false).length;

              return (
                <motion.div
                  key={group.groupId}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: 0.2, delay: Math.min(entryIdx, 6) * 0.03 }
                  }
                  className={`rounded-[18px] bg-card border border-border ${pStyle.hoverBorder} overflow-hidden shadow-sm transition-colors`}
                >
                  {/* Clickable Playlist Group Header */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleGroupCollapse(group.groupId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleGroupCollapse(group.groupId);
                      }
                    }}
                    className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 cursor-pointer select-none hover:bg-surface/30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                  >
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      {/* Layered Stack Icon */}
                      <div className="w-11 h-11 rounded-[12px] bg-surface border border-border flex items-center justify-center text-foreground flex-none">
                        <svg
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polygon points="12 2 2 7 12 12 22 7 12 2" />
                          <polyline points="2 17 12 22 22 17" />
                          <polyline points="2 12 12 17 22 12" />
                        </svg>
                      </div>

                      {/* Title & Badges */}
                      <div className="min-w-0 flex-1 flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <h2
                            className="font-display font-semibold text-base sm:text-[17px] text-foreground truncate min-w-0"
                            title={group.groupTitle}
                          >
                            {group.groupTitle}
                          </h2>
                          <span className="lg:hidden px-2 py-0.5 rounded-full bg-status-successTint text-status-success text-[11px] font-semibold whitespace-nowrap flex-none">
                            Finished
                          </span>
                        </div>

                        <div className="flex items-center flex-wrap gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap ${pStyle.bg} ${pStyle.text}`}
                          >
                            <PIcon size={11} />
                            <span>{pStyle.label}</span>
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-surface text-foreground-subtle text-[11px] font-medium border border-border-subtle whitespace-nowrap">
                            Playlist
                          </span>
                          <span className="px-2 py-0.5 rounded-[6px] bg-chip-bg text-chip-text text-[11px] font-mono font-medium border border-border-subtle whitespace-nowrap">
                            {group.format} · {group.quality}
                          </span>
                          <span className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-status-successTint text-status-success text-[11px] font-semibold whitespace-nowrap">
                            <CheckIcon size={11} strokeWidth={2.8} />
                            <span>Finished</span>
                          </span>
                          {groupMissingCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-status-dangerTint text-status-danger text-[11px] font-semibold border border-status-danger/30 whitespace-nowrap tabular-nums">
                              {groupMissingCount} missing
                            </span>
                          )}
                        </div>

                        <div className="flex items-center flex-wrap gap-1.5 text-xs text-foreground-muted mt-0.5">
                          <span className="tabular-nums">{group.items.length} downloaded</span>
                          <span className="text-foreground-subtle">·</span>
                          <span className="font-mono tabular-nums">{formatBytes(group.totalSizeBytes)}</span>
                          <span className="text-foreground-subtle">·</span>
                          <span className="font-mono tabular-nums">{formatDate(group.downloadedAt)}</span>
                        </div>
                      </div>
                    </div>

                    {/* Right Header Actions */}
                    <div
                      className="flex items-center gap-2 flex-none lg:justify-end"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => handleShowInFolder(group.folderPath)}
                        aria-label="Open playlist folder"
                        title="Open playlist folder"
                        className="h-9 px-3 rounded-[10px] bg-surface border border-border text-foreground hover:bg-surface-hover hover:border-border-strong transition-colors flex items-center gap-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
                      >
                        <FolderIcon size={13} />
                        <span className="hidden sm:inline">Open folder</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveGroup(childIds)}
                        aria-label="Remove entire playlist from history"
                        title="Remove entire playlist from history"
                        className="w-9 h-9 rounded-[10px] bg-surface border border-border text-foreground-muted hover:text-status-danger hover:bg-status-dangerTint hover:border-status-danger/30 transition-colors flex items-center justify-center cursor-pointer"
                      >
                        <TrashIcon size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleGroupCollapse(group.groupId)}
                        aria-label={isCollapsed ? 'Expand playlist' : 'Collapse playlist'}
                        title={isCollapsed ? 'Expand playlist' : 'Collapse playlist'}
                        className="w-9 h-9 rounded-[10px] bg-surface border border-border text-foreground-muted hover:text-foreground hover:bg-surface-hover transition-colors flex items-center justify-center cursor-pointer"
                      >
                        <ChevronDownIcon
                          size={15}
                          className={`transition-transform duration-200 ${isCollapsed ? '' : 'rotate-180'}`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Subtle Success Accent Hairline */}
                  <div className="px-4 sm:px-5">
                    <div className="w-full h-[2px] bg-status-success/45 rounded-full" />
                  </div>

                  {/* Smooth Expandable Child List */}
                  <AnimatePresence initial={false}>
                    {!isCollapsed && (
                      <motion.div
                        key="content"
                        initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                        transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
                        className="overflow-hidden"
                      >
                        <div className="p-4 sm:p-5 pt-3.5 flex flex-col gap-2.5">
                          <div className="rounded-[14px] bg-inset border border-border-subtle overflow-hidden">
                            {group.items.map((item, idx) => {
                              const isMissing = item.fileExists === false;
                              const indexStr = (item.indexInGroup !== undefined ? item.indexInGroup + 1 : idx + 1)
                                .toString()
                                .padStart(2, '0');

                              return (
                                <div
                                  key={item.id}
                                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs border-b border-divider last:border-b-0 hover:bg-surface/65 transition-colors group/row"
                                >
                                  {/* Left: Index, Check/Missing & Title */}
                                  <div className="flex items-center gap-3 min-w-0 flex-1">
                                    <span className="font-mono text-foreground-subtle w-5 flex-none text-right text-[11px] tabular-nums">
                                      {indexStr}
                                    </span>
                                    {isMissing ? (
                                      <span
                                        className="w-3.5 h-3.5 rounded-full bg-status-dangerTint text-status-danger text-[9px] font-bold flex items-center justify-center flex-none"
                                        title="File missing on disk"
                                      >
                                        !
                                      </span>
                                    ) : (
                                      <span className="text-status-success flex-none">
                                        <CheckIcon size={13} strokeWidth={2.6} />
                                      </span>
                                    )}
                                    <span
                                      className={`font-medium truncate min-w-0 ${
                                        isMissing ? 'text-foreground-muted line-through' : 'text-foreground'
                                      }`}
                                      title={isMissing ? `${item.title} (missing on disk)` : item.title}
                                    >
                                      {item.title}
                                    </span>
                                  </div>

                                  {/* Right: File Size, Done/Missing Pill, and Actions */}
                                  <div className="flex items-center gap-2 sm:gap-2.5 flex-none">
                                    <span className="font-mono text-foreground-muted text-[11px] tabular-nums whitespace-nowrap">
                                      {formatBytes(item.fileSizeBytes)}
                                    </span>
                                    {isMissing ? (
                                      <span className="hidden sm:inline text-status-danger font-semibold text-[11px] whitespace-nowrap">
                                        Missing
                                      </span>
                                    ) : (
                                      <span className="hidden sm:inline text-status-success font-semibold text-[11px] whitespace-nowrap">
                                        Done
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      data-testid={`history-copy-link-${item.id}`}
                                      disabled={!item.url}
                                      onClick={() => handleCopyUrl(item.id, item.url)}
                                      aria-label={copiedId === item.id ? 'Video link copied' : 'Copy video link'}
                                      title={
                                        !item.url
                                          ? 'No source URL saved'
                                          : copiedId === item.id
                                            ? 'Copied!'
                                            : `Copy video link: ${item.url}`
                                      }
                                      className={`w-7 h-7 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                                        copiedId === item.id
                                          ? 'text-status-success bg-status-successTint'
                                          : 'text-foreground-muted hover:text-foreground hover:bg-surface'
                                      }`}
                                    >
                                      {copiedId === item.id ? <CheckIcon size={12} strokeWidth={2.6} /> : <LinkIcon size={12} />}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isMissing}
                                      onClick={() => handleShowInFolder(item.filePath)}
                                      aria-label="Show in folder"
                                      title={isMissing ? 'File was moved or deleted from disk' : 'Show in folder'}
                                      className="w-7 h-7 rounded-[8px] flex items-center justify-center text-foreground-muted hover:text-foreground hover:bg-surface transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                    >
                                      <FolderIcon size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isMissing}
                                      onClick={() => handleOpenFile(item.filePath)}
                                      aria-label="Play file"
                                      title={isMissing ? 'File was moved or deleted from disk' : 'Play file'}
                                      className="w-7 h-7 rounded-[8px] flex items-center justify-center text-foreground-muted hover:text-accent hover:bg-accent-tint transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                    >
                                      <PlayIcon size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveItem(item.id)}
                                      aria-label="Remove item"
                                      title="Remove item"
                                      className={`w-7 h-7 rounded-[8px] flex items-center justify-center text-foreground-muted hover:text-status-danger hover:bg-status-dangerTint transition-all cursor-pointer ${
                                        isMissing ? 'opacity-100' : 'opacity-0 group-hover/row:opacity-100 focus:opacity-100'
                                      }`}
                                    >
                                      <TrashIcon size={12} />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Inset Footer */}
                          <div className="flex items-center justify-between px-1 text-xs text-foreground-muted">
                            <span className="tabular-nums">
                              {group.items.length} {group.items.length === 1 ? 'video' : 'videos'} total
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleGroupCollapse(group.groupId)}
                              className="text-accent-tintText hover:underline font-medium cursor-pointer"
                            >
                              Show less
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
