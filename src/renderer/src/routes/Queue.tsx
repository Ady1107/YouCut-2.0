import React, { useState, useEffect, useMemo } from 'react';
import { useNavigation } from '../context/NavigationContext';
import { useQueue } from '../context/QueueContext';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { QueueIcon, ScissorsIcon, PauseIcon, PlayIcon, SearchIcon } from '../components/Icons';
import { Sparkline } from '../components/queue/Sparkline';
import { FilterTabs, QueueFilterTab } from '../components/queue/FilterTabs';
import { PlatformFilterTabs } from '../components/PlatformFilterTabs';
import { SortDropdown, SortOption } from '../components/SortDropdown';
import { normalizePlatform, PlatformFilter } from '../utils/platform';
import { ActiveItemCard } from '../components/queue/ActiveItemCard';
import { WaitingCard } from '../components/queue/WaitingCard';
import { DoneCard } from '../components/queue/DoneCard';
import { FailedCard } from '../components/queue/FailedCard';
import { PlaylistGroupCard } from '../components/queue/PlaylistGroupCard';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

interface SortableCardWrapperProps {
  id: string;
  children: (dragHandleProps: any) => React.ReactNode;
}

const SortableCardWrapper: React.FC<SortableCardWrapperProps> = ({ id, children }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
    zIndex: isDragging ? 10 : 1
  };

  return (
    <div ref={setNodeRef} style={style}>
      {children({ ...attributes, ...listeners })}
    </div>
  );
};

export const QueueRoute: React.FC = () => {
  const { navigate, showToast } = useNavigation();
  const {
    items,
    groups,
    order,
    overallSpeedFormatted,
    overallEtaFormatted,
    waitingCount,
    doneCount,
    speedHistory,
    pauseItem,
    resumeItem,
    cancelItem,
    retryFailedGroup,
    cancelRemainingGroup,
    retryItem,
    removeItem,
    reorder,
    startNow,
    pauseAll,
    resumeAll,
    resumeQueueCooldown,
    clearCompleted,
    cooldownUntil,
    cooldownReason
  } = useQueue();

  const [cooldownSec, setCooldownSec] = useState<number>(0);

  useEffect(() => {
    if (!cooldownUntil || cooldownUntil <= Date.now()) {
      setCooldownSec(0);
      return;
    }
    const update = () => {
      const remaining = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setCooldownSec(remaining);
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [cooldownUntil]);

  const formatCooldown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  // Filter tab state persisted in localStorage (migrates legacy downloading/waiting -> active)
  const [activeFilter, setActiveFilter] = useState<QueueFilterTab>(() => {
    try {
      const saved = localStorage.getItem('youcut_queue_filter');
      if (saved === 'downloading' || saved === 'waiting') return 'active';
      if (saved && ['all', 'active', 'done', 'failed'].includes(saved)) {
        return saved as QueueFilterTab;
      }
    } catch {}
    return 'all';
  });

  const handleSelectFilter = (tab: QueueFilterTab) => {
    setActiveFilter(tab);
    try {
      localStorage.setItem('youcut_queue_filter', tab);
    } catch {}
  };

  // Search query state
  const [searchQuery, setSearchQuery] = useState('');

  // Sort option persisted in localStorage
  const [sortBy, setSortBy] = useState<SortOption>(() => {
    try {
      const saved = localStorage.getItem('youcut_queue_sort');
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
      localStorage.setItem('youcut_queue_sort', next);
    } catch {}
  };

  // Platform filter state persisted in localStorage
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>(() => {
    try {
      const saved = localStorage.getItem('youcut_queue_platform_filter');
      if (saved && ['all', 'youtube', 'instagram', 'facebook'].includes(saved)) {
        return saved as PlatformFilter;
      }
    } catch {}
    return 'all';
  });

  const handleSelectPlatformFilter = (platform: PlatformFilter) => {
    setPlatformFilter(platform);
    try {
      localStorage.setItem('youcut_queue_platform_filter', platform);
    } catch {}
  };

  const handleShowInFolder = async (filePath?: string) => {
    if (!filePath) return;
    try {
      if (window.api?.openFolder) {
        const ok = await window.api.openFolder(filePath);
        if (!ok) showToast('Could not open folder (file may have been moved)', 'error');
      }
    } catch {
      showToast('Could not open folder', 'error');
    }
  };

  const handleOpenFile = async (filePath?: string) => {
    if (!filePath) return;
    try {
      if (window.api?.openFile) {
        const ok = await window.api.openFile(filePath);
        if (!ok) showToast('Could not play file (file may have been moved)', 'error');
      }
    } catch {
      showToast('Could not play file', 'error');
    }
  };

  // Drag and drop sensors
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = order.indexOf(String(active.id));
      const newIndex = order.indexOf(String(over.id));
      if (oldIndex > -1 && newIndex > -1) {
        const newOrder = arrayMove(order, oldIndex, newIndex);
        reorder(newOrder);
      }
    }
  };

  // Grouped cards list structure
  const allCards = useMemo(() => {
    const cards: Array<
      | { type: 'group'; group: (typeof groups)[0]; children: typeof items }
      | { type: 'item'; item: (typeof items)[0] }
    > = [];

    const groupMap = new Map(groups.map((g) => [g.id, g]));
    const standaloneItemMap = new Map(items.filter((i) => !i.groupId).map((i) => [i.id, i]));

    for (const id of order) {
      if (groupMap.has(id)) {
        const g = groupMap.get(id)!;
        const childItems = items.filter((i) => i.groupId === g.id);
        cards.push({ type: 'group', group: g, children: childItems });
        groupMap.delete(id);
      } else if (standaloneItemMap.has(id)) {
        cards.push({ type: 'item', item: standaloneItemMap.get(id)! });
        standaloneItemMap.delete(id);
      }
    }

    // Prepend any newly added groups or standalone items not yet in order
    for (const g of groupMap.values()) {
      const childItems = items.filter((i) => i.groupId === g.id);
      cards.unshift({ type: 'group', group: g, children: childItems });
    }
    for (const i of standaloneItemMap.values()) {
      cards.unshift({ type: 'item', item: i });
    }

    return cards;
  }, [groups, items, order]);

  // Leaf items attached to rendered cards (single source of truth for counts & shown ratio)
  const visibleLeafItems = useMemo(() => {
    const leaf: typeof items = [];
    for (const card of allCards) {
      if (card.type === 'item') leaf.push(card.item);
      else leaf.push(...card.children);
    }
    return leaf;
  }, [allCards]);

  // Live counts per platform (leaf items)
  const platformCounts = useMemo(() => {
    const counts: Record<PlatformFilter, number> = {
      all: visibleLeafItems.length,
      youtube: 0,
      instagram: 0,
      facebook: 0
    };
    for (const item of visibleLeafItems) {
      counts[normalizePlatform(item.platform)]++;
    }
    return counts;
  }, [visibleLeafItems]);

  // Status counts scoped to selected platform filter
  const statusCounts = useMemo(() => {
    const scoped =
      platformFilter === 'all'
        ? visibleLeafItems
        : visibleLeafItems.filter((i) => normalizePlatform(i.platform) === platformFilter);
    return {
      all: scoped.length,
      active: scoped.filter(
        (i) => i.status === 'downloading' || i.status === 'paused' || i.status === 'waiting'
      ).length,
      done: scoped.filter((i) => i.status === 'done' || i.status === 'warning').length,
      failed: scoped.filter((i) => i.status === 'failed').length
    };
  }, [visibleLeafItems, platformFilter]);

  // Apply search + status + platform filters and sort
  const { filteredCards, shownLeafCount } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchesPlatform = (platform?: string) =>
      platformFilter === 'all' || normalizePlatform(platform) === platformFilter;
    const matchesStatus = (status: string) => {
      if (activeFilter === 'all') return true;
      if (activeFilter === 'active') {
        return status === 'downloading' || status === 'paused' || status === 'waiting';
      }
      if (activeFilter === 'done') return status === 'done' || status === 'warning';
      if (activeFilter === 'failed') return status === 'failed';
      return true;
    };
    const itemMatchesQuery = (item: (typeof items)[0]) => {
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        Boolean(item.fileName && item.fileName.toLowerCase().includes(q)) ||
        item.format.toLowerCase().includes(q) ||
        item.quality.toLowerCase().includes(q)
      );
    };

    let shown = 0;
    const nextCards = allCards.filter((card) => {
      if (card.type === 'item') {
        const ok =
          matchesPlatform(card.item.platform) &&
          matchesStatus(card.item.status) &&
          itemMatchesQuery(card.item);
        if (ok) shown += 1;
        return ok;
      }

      const groupTitleMatches =
        !q ||
        card.group.title.toLowerCase().includes(q) ||
        Boolean(card.group.channel && card.group.channel.toLowerCase().includes(q));
      const matchingChildren = card.children.filter(
        (c) =>
          matchesPlatform(c.platform) &&
          matchesStatus(c.status) &&
          (groupTitleMatches || itemMatchesQuery(c))
      );
      if (matchingChildren.length === 0) return false;
      shown += matchingChildren.length;
      return true;
    });

    const getCardTimestamp = (c: (typeof allCards)[0]) =>
      c.type === 'group' ? c.group.createdAt || 0 : c.item.addedAt || 0;
    const getCardTitle = (c: (typeof allCards)[0]) =>
      c.type === 'group' ? c.group.title || '' : c.item.title || '';
    const getCardSize = (c: (typeof allCards)[0]) =>
      c.type === 'group'
        ? c.children.reduce((sum, ch) => sum + (ch.sizeBytes || 0), 0)
        : c.item.sizeBytes || 0;

    if (sortBy === 'oldest') {
      nextCards.sort((a, b) => getCardTimestamp(a) - getCardTimestamp(b));
    } else if (sortBy === 'title_asc') {
      nextCards.sort((a, b) => getCardTitle(a).localeCompare(getCardTitle(b)));
    } else if (sortBy === 'title_desc') {
      nextCards.sort((a, b) => getCardTitle(b).localeCompare(getCardTitle(a)));
    } else if (sortBy === 'size_desc') {
      nextCards.sort((a, b) => getCardSize(b) - getCardSize(a));
    } else if (sortBy === 'size_asc') {
      nextCards.sort((a, b) => getCardSize(a) - getCardSize(b));
    }

    return { filteredCards: nextCards, shownLeafCount: shown };
  }, [allCards, activeFilter, platformFilter, searchQuery, sortBy]);

  const hasActiveFilters =
    activeFilter !== 'all' || platformFilter !== 'all' || searchQuery.trim().length > 0;

  const totalLeafCount = visibleLeafItems.length;
  const downloadingLeafCount = visibleLeafItems.filter((i) => i.status === 'downloading').length;
  const pausedLeafCount = visibleLeafItems.filter((i) => i.status === 'paused').length;
  const waitingLeafCount = visibleLeafItems.filter((i) => i.status === 'waiting').length;
  const failedLeafCount = visibleLeafItems.filter((i) => i.status === 'failed').length;
  const isAnyPaused = pausedLeafCount > 0;
  const isAnyDownloading = downloadingLeafCount > 0;

  const headerSubtitle = useMemo(() => {
    if (totalLeafCount === 0) return 'No downloads queued yet.';
    if (
      downloadingLeafCount === 0 &&
      waitingLeafCount === 0 &&
      pausedLeafCount === 0 &&
      failedLeafCount === 0
    ) {
      return `All done · ${totalLeafCount} ${totalLeafCount === 1 ? 'file' : 'files'} · nothing waiting`;
    }
    const parts: string[] = [];
    if (downloadingLeafCount > 0) parts.push(`${downloadingLeafCount} downloading`);
    if (waitingLeafCount > 0) parts.push(`${waitingLeafCount} waiting`);
    if (pausedLeafCount > 0) parts.push(`${pausedLeafCount} paused`);
    if (failedLeafCount > 0) parts.push(`${failedLeafCount} failed`);
    parts.push(`${totalLeafCount} ${totalLeafCount === 1 ? 'file' : 'files'}`);
    return parts.join(' · ');
  }, [totalLeafCount, downloadingLeafCount, waitingLeafCount, pausedLeafCount, failedLeafCount]);

  return (
    <div className="flex-1 flex flex-col gap-5 p-4 sm:p-6 lg:p-8 overflow-y-auto max-w-5xl mx-auto w-full min-w-0 box-border">
      {/* Header */}
      <div className="flex flex-none flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center flex-wrap gap-2.5 sm:gap-3">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              Download Queue
            </h1>
            <span className="px-3 py-0.5 rounded-full bg-surface border border-border text-foreground-subtle text-xs font-semibold select-none">
              {(() => {
                const validGroupIds = new Set(groups.map((g) => g.id));
                const standaloneCount = items.filter((i) => !i.groupId).length;
                const groupedCount = items.filter((i) => i.groupId && validGroupIds.has(i.groupId)).length;
                const total = standaloneCount + groupedCount;
                return groups.length > 0
                  ? `${total} items (${standaloneCount} ${standaloneCount === 1 ? 'video' : 'videos'} + ${groups.length} ${groups.length === 1 ? 'playlist' : 'playlists'} of ${groupedCount})`
                  : `${total} ${total === 1 ? 'item' : 'items'}`;
              })()}
            </span>
          </div>
          <p className="text-foreground-muted text-xs tabular-nums">
            {headerSubtitle}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-none">
          {isAnyPaused ? (
            <Button
              variant="secondary"
              size="md"
              onClick={resumeAll}
              className="flex items-center gap-2 font-medium"
            >
              <PlayIcon size={14} />
              <span>Resume all</span>
            </Button>
          ) : isAnyDownloading || waitingCount > 0 ? (
            <Button
              variant="secondary"
              size="md"
              onClick={pauseAll}
              className="flex items-center gap-2 font-medium"
            >
              <PauseIcon size={14} />
              <span>Pause all</span>
            </Button>
          ) : null}

          <Button
            variant="secondary"
            size="md"
            disabled={doneCount === 0}
            onClick={clearCompleted}
            className="flex items-center gap-1.5 font-medium disabled:opacity-40"
          >
            <span>Clear completed</span>
          </Button>
        </div>
      </div>

      {/* Rate limit cooldown countdown banner (D2) */}
      {cooldownSec > 0 && (
        <div className="flex-none p-3.5 sm:p-4 rounded-[16px] bg-status-dangerTint border border-status-danger/40 flex items-center justify-between shadow-sm gap-3">
          <div className="flex items-center gap-2.5 text-status-danger font-medium text-xs sm:text-sm flex-wrap">
            <span className="w-2 h-2 rounded-full bg-status-danger animate-pulse flex-none" />
            <span>
              {cooldownReason || 'Rate limited by platform'}. Resuming in{' '}
              <strong className="font-mono font-bold">{formatCooldown(cooldownSec)}</strong>
            </span>
            <div className="relative group/cooldowntip inline-flex items-center cursor-help">
              <span
                className="w-4 h-4 rounded-full bg-status-danger/20 border border-status-danger/50 text-status-danger flex items-center justify-center text-[10px] font-bold select-none"
                title="Why is there a timer?"
              >
                !
              </span>
              <div className="absolute left-1/2 -translate-x-1/2 top-full mt-2 hidden group-hover/cooldowntip:block z-50 w-72 p-3 rounded-[10px] bg-card border border-border-strong text-[11px] text-foreground-muted font-normal shadow-2xl pointer-events-none leading-relaxed">
                <span className="font-semibold text-foreground block mb-1">
                  Why is this safety timer active?
                </span>
                YouTube throttled requests from your network. This short safety pause prevents YouTube from temporarily or permanently banning your IP address. Click &quot;Resume now&quot; if you want to skip the wait.
              </div>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={resumeQueueCooldown}
            className="text-xs font-semibold flex-none"
          >
            Resume now
          </Button>
        </div>
      )}

      {/* Overview Strip Card */}
      <Card className="flex-none p-4 sm:p-5 rounded-[18px] bg-card border-border flex flex-col md:flex-row md:items-center md:justify-between gap-4 shadow-sm min-w-0">
        {/* Left: 3 Stats Columns */}
        <div className="grid grid-cols-3 gap-4 sm:gap-10 min-w-0">
          <div className="flex flex-col min-w-0">
            <span className="text-[11px] font-semibold text-foreground-muted tracking-wider select-none mb-1">
              Speed
            </span>
            <span className="font-display font-bold text-lg sm:text-2xl text-foreground font-mono tabular-nums truncate">
              {overallSpeedFormatted}
            </span>
          </div>

          <div className="flex flex-col min-w-0">
            <span className="text-[11px] font-semibold text-foreground-muted tracking-wider select-none mb-1">
              Time left
            </span>
            <span className="font-display font-bold text-lg sm:text-2xl text-foreground font-mono tabular-nums truncate">
              {overallEtaFormatted}
            </span>
          </div>

          <div className="flex flex-col min-w-0">
            <span className="text-[11px] font-semibold text-foreground-muted tracking-wider select-none mb-1">
              Waiting
            </span>
            <span className="font-display font-bold text-lg sm:text-2xl text-foreground font-mono tabular-nums truncate">
              {waitingCount} {waitingCount === 1 ? 'item' : 'items'}
            </span>
          </div>
        </div>

        {/* Right: Real-time SVG Sparkline */}
        <div className="flex-none hidden md:block">
          <Sparkline samples={speedHistory} width={190} height={52} />
        </div>
      </Card>

      {/* Search, Status, Sort & Platform Filters */}
      <div className="flex flex-none flex-col gap-3 min-w-0">
        {/* Row 1: Search + Status Segmented Pill + Sort Dropdown */}
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 min-w-0">
          <label className="shrink-0 w-full lg:w-auto lg:flex-1 min-w-0 h-11 box-border flex items-center gap-2.5 px-3.5 rounded-[14px] bg-inset border border-border hover:border-border-strong focus-within:border-accent transition-colors">
            <SearchIcon size={15} className="text-foreground-muted flex-none" />
            <input
              type="text"
              data-testid="queue-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by title..."
              aria-label="Search queue by title"
              className="flex-1 min-w-0 bg-transparent border-0 outline-none text-foreground font-sans text-[13px] placeholder:text-foreground-subtle"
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

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 flex-none">
            <FilterTabs
              activeTab={activeFilter}
              counts={statusCounts}
              onSelect={handleSelectFilter}
            />

            <SortDropdown
              value={sortBy}
              onChange={handleSelectSort}
              ariaLabel="Sort queue"
              testId="queue-sort-trigger"
            />
          </div>
        </div>

        {/* Row 2: Platform Filter Pills + Shown Count */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
          <PlatformFilterTabs
            activePlatform={platformFilter}
            counts={platformCounts}
            onSelect={handleSelectPlatformFilter}
            ariaLabel="Filter queue by platform"
          />

          <span
            data-testid="queue-shown-count"
            className="text-xs text-foreground-muted font-medium tabular-nums whitespace-nowrap flex-none ml-auto"
          >
            {shownLeafCount} of {totalLeafCount} shown
          </span>
        </div>
      </div>

      {/* Queue Body List */}
      {filteredCards.length === 0 ? (
        <Card className="p-12 rounded-[18px] bg-card border-border-strong flex flex-col items-center justify-center text-center gap-4 my-auto shadow-sm">
          <div className="w-16 h-16 rounded-[14px] bg-surface border border-border flex items-center justify-center text-foreground-muted">
            <QueueIcon size={32} />
          </div>
          <div className="flex flex-col gap-1">
            <h3 className="font-display font-semibold text-lg text-foreground">
              {items.length > 0 && hasActiveFilters ? 'No matching downloads' : 'Nothing in the queue'}
            </h3>
            <p className="text-foreground-muted text-xs max-w-md leading-relaxed">
              {items.length > 0 && hasActiveFilters
                ? 'Try switching the status or platform filter back to All to view your queued items.'
                : 'When you clip videos, download Instagram Reels, or queue YouTube playlists, they will appear here.'}
            </p>
          </div>
          {items.length > 0 && hasActiveFilters ? (
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setSearchQuery('');
                handleSelectFilter('all');
                handleSelectPlatformFilter('all');
              }}
              className="mt-2"
            >
              Clear filters
            </Button>
          ) : (
            <Button
              variant="primary"
              size="md"
              onClick={() => navigate('youtube')}
              className="flex items-center gap-2 mt-2 shadow-md hover:scale-[1.02] transition-transform"
            >
              <ScissorsIcon size={16} />
              <span>Go to Download</span>
            </Button>
          )}
        </Card>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={filteredCards.map((c) => (c.type === 'group' ? c.group.id : c.item.id))}
            strategy={verticalListSortingStrategy}
          >
            <div className="flex flex-col gap-3.5 pb-8">
              {(() => {
                let waitingRank = 0;
                return filteredCards.map((card) => {
                  if (card.type === 'group') {
                    return (
                      <SortableCardWrapper key={card.group.id} id={card.group.id}>
                        {() => (
                          <PlaylistGroupCard
                            group={card.group}
                            childrenItems={card.children}
                            onPauseGroup={pauseItem}
                            onResumeGroup={resumeItem}
                            onCancelGroup={cancelItem}
                            onRetryFailedGroup={retryFailedGroup}
                            onCancelRemainingGroup={cancelRemainingGroup}
                            onStartNowItem={startNow}
                            onPauseItem={pauseItem}
                            onResumeItem={resumeItem}
                            onRetryItem={retryItem}
                            onRemoveItem={removeItem}
                            onShowInFolder={handleShowInFolder}
                            onPlay={handleOpenFile}
                          />
                        )}
                      </SortableCardWrapper>
                    );
                  }

                  const item = card.item;
                  const isDownloading = item.status === 'downloading' || item.status === 'paused';
                  const isWaiting = item.status === 'waiting';
                  const isDone = item.status === 'done';
                  const isFailed = item.status === 'failed';

                  if (isDownloading) {
                    return (
                      <SortableCardWrapper key={item.id} id={item.id}>
                        {() => (
                          <ActiveItemCard
                            item={item}
                            onPause={pauseItem}
                            onResume={resumeItem}
                            onCancel={cancelItem}
                          />
                        )}
                      </SortableCardWrapper>
                    );
                  }

                  if (isWaiting) {
                    const currentRank = waitingRank++;
                    return (
                      <SortableCardWrapper key={item.id} id={item.id}>
                        {(dragHandleProps) => (
                          <WaitingCard
                            item={item}
                            queueIndex={currentRank}
                            onStartNow={startNow}
                            onRemove={removeItem}
                            dragHandleProps={dragHandleProps}
                          />
                        )}
                      </SortableCardWrapper>
                    );
                  }

                  if (isDone || item.status === 'warning') {
                    return (
                      <SortableCardWrapper key={item.id} id={item.id}>
                        {() => (
                          <DoneCard
                            item={item}
                            onShowInFolder={handleShowInFolder}
                            onPlay={handleOpenFile}
                          />
                        )}
                      </SortableCardWrapper>
                    );
                  }

                  if (isFailed) {
                    return (
                      <SortableCardWrapper key={item.id} id={item.id}>
                        {() => (
                          <FailedCard
                            item={item}
                            onRetry={retryItem}
                            onRemove={removeItem}
                          />
                        )}
                      </SortableCardWrapper>
                    );
                  }

                  return null;
                });
              })()}
            </div>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
};
