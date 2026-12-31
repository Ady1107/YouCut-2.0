import React, { useState, useEffect, useMemo } from 'react';
import { PlaylistInfo, QueueGroup, QueueItem } from '../../../../shared/types';
import { Card } from '../Card';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { SegmentedToggle } from '../SegmentedToggle';
import { SwitchRow } from './SwitchRow';
import { PlaylistList } from './PlaylistList';
import { DownloadIcon, CheckIcon, ChevronDownIcon } from '../Icons';
import { useQueue } from '../../context/QueueContext';
import { useNavigation } from '../../context/NavigationContext';
import { sanitizeFilename } from '../../utils/filename';

export interface PlaylistViewProps {
  playlistInfo: PlaylistInfo;
  playlistUrl: string;
  defaultSaveFolder: string;
  className?: string;
}

// Decimal SI bytes-per-second size estimation constants (documented per spec)
const AUDIO_BYTES_PER_SEC: Record<string, number> = {
  '320': 40_000, // 320 kbps
  '256': 32_000, // 256 kbps
  '128': 16_000  // 128 kbps
};

const VIDEO_BYTES_PER_SEC: Record<string, number> = {
  '2160p': 1_200_000,
  '1440p': 700_000,
  '1080p': 320_000,
  '720p': 160_000,
  '480p': 85_000,
  '360p': 50_000
};

export const PlaylistView: React.FC<PlaylistViewProps> = ({
  playlistInfo,
  playlistUrl,
  defaultSaveFolder,
  className = ''
}) => {
  const { addGroup } = useQueue();
  const { navigate, showToast } = useNavigation();

  // Selection state: set of 1-based indices
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(() => {
    const initial = new Set<number>();
    playlistInfo.entries.forEach((e) => {
      if (e.available) initial.add(e.index);
    });
    return initial;
  });

  const [lastClickedIndex, setLastClickedIndex] = useState<number | null>(null);

  // Range inputs
  const [rangeFrom, setRangeFrom] = useState<string>('1');
  const [rangeTo, setRangeTo] = useState<string>(playlistInfo.entries.length.toString());

  // Quality & Format settings
  const [mode, setMode] = useState<'video' | 'audio'>('video');
  const [outputFormat, setOutputFormat] = useState<'mp4' | 'mov' | 'mp3' | 'm4a' | 'wav'>('mp4');
  const [selectedQuality, setSelectedQuality] = useState<string>('Best available');

  // Save options
  const [saveFolder, setSaveFolder] = useState<string>(defaultSaveFolder);
  const [createPlaylistFolder, setCreatePlaylistFolder] = useState<boolean>(true);
  const [numberFiles, setNumberFiles] = useState<boolean>(true);
  const [skipAlreadyDownloaded, setSkipAlreadyDownloaded] = useState<boolean>(true);
  const [diskWarning, setDiskWarning] = useState<string | null>(null);

  useEffect(() => {
    if (defaultSaveFolder) setSaveFolder(defaultSaveFolder);
  }, [defaultSaveFolder]);

  // Sync range inputs with selection
  useEffect(() => {
    const selectedArr = Array.from(selectedIndices).sort((a, b) => a - b);
    if (selectedArr.length === 0) {
      setRangeFrom('');
      setRangeTo('');
      return;
    }

    const min = selectedArr[0];
    const max = selectedArr[selectedArr.length - 1];

    let isContiguous = true;
    for (let i = 0; i < selectedArr.length; i++) {
      if (selectedArr[i] !== min + i) {
        isContiguous = false;
        break;
      }
    }

    if (isContiguous) {
      setRangeFrom(min.toString());
      setRangeTo(max.toString());
    } else {
      setRangeFrom('custom');
      setRangeTo('custom');
    }
  }, [selectedIndices]);

  const isAllSelected = useMemo(() => {
    const availableEntries = playlistInfo.entries.filter((e) => e.available);
    return availableEntries.length > 0 && availableEntries.every((e) => selectedIndices.has(e.index));
  }, [playlistInfo, selectedIndices]);

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIndices(new Set());
    } else {
      const all = new Set<number>();
      playlistInfo.entries.forEach((e) => {
        if (e.available) all.add(e.index);
      });
      setSelectedIndices(all);
    }
  };

  const handleSelectAllOnly = () => {
    const all = new Set<number>();
    playlistInfo.entries.forEach((e) => {
      if (e.available) all.add(e.index);
    });
    setSelectedIndices(all);
  };

  const handleInvertSelection = () => {
    const inverted = new Set<number>();
    playlistInfo.entries.forEach((e) => {
      if (e.available && !selectedIndices.has(e.index)) {
        inverted.add(e.index);
      }
    });
    setSelectedIndices(inverted);
  };

  const handleToggleIndex = (index: number, isShiftKey: boolean) => {
    const entry = playlistInfo.entries.find((e) => e.index === index);
    if (!entry || !entry.available) return;

    if (isShiftKey && lastClickedIndex !== null) {
      const start = Math.min(lastClickedIndex, index);
      const end = Math.max(lastClickedIndex, index);
      const updated = new Set(selectedIndices);
      const shouldSelect = !selectedIndices.has(index);

      for (let i = start; i <= end; i++) {
        const item = playlistInfo.entries.find((e) => e.index === i);
        if (item && item.available) {
          if (shouldSelect) updated.add(i);
          else updated.delete(i);
        }
      }
      setSelectedIndices(updated);
    } else {
      const updated = new Set(selectedIndices);
      if (updated.has(index)) {
        updated.delete(index);
      } else {
        updated.add(index);
      }
      setSelectedIndices(updated);
      setLastClickedIndex(index);
    }
  };

  const handleRangeApply = (fromVal: string, toVal: string) => {
    const f = parseInt(fromVal, 10);
    const t = parseInt(toVal, 10);
    if (!isNaN(f) && !isNaN(t) && f > 0 && t >= f) {
      const updated = new Set<number>();
      for (let i = f; i <= Math.min(playlistInfo.entries.length, t); i++) {
        const item = playlistInfo.entries.find((e) => e.index === i);
        if (item && item.available) {
          updated.add(i);
        }
      }
      setSelectedIndices(updated);
    }
  };

  const handleBrowseFolder = async () => {
    if (window.api?.openDirectoryDialog) {
      const chosen = await window.api.openDirectoryDialog(saveFolder);
      if (chosen) setSaveFolder(chosen);
    }
  };

  const selectedEntries = useMemo(() => {
    return playlistInfo.entries.filter((e) => selectedIndices.has(e.index) && e.available);
  }, [playlistInfo, selectedIndices]);

  const selectedCount = selectedEntries.length;

  // Quality-aware decimal SI size estimate
  const estimatedSizeBytes = useMemo(() => {
    const totalDuration = selectedEntries.reduce((acc, cur) => acc + (cur.durationSec || 0), 0);
    if (mode === 'audio') {
      const kbpsMatch = selectedQuality.match(/(\d+)/);
      const rate = (kbpsMatch && AUDIO_BYTES_PER_SEC[kbpsMatch[1]]) || 24_000;
      const mult = outputFormat === 'wav' ? 6 : 1;
      return totalDuration * rate * mult;
    }
    const qMatch = selectedQuality.match(/(\d+p)/i);
    const rate = (qMatch && VIDEO_BYTES_PER_SEC[qMatch[1].toLowerCase()]) || 200_000;
    return totalDuration * rate;
  }, [selectedEntries, mode, selectedQuality, outputFormat]);

  const estimatedSizeFormatted = useMemo(() => {
    if (selectedCount === 0 || estimatedSizeBytes <= 0) return '—';
    const mb = estimatedSizeBytes / 1_000_000;
    if (mb >= 1000) {
      return `≈ ${(mb / 1000).toFixed(1)} GB`;
    }
    return `≈ ${Math.max(1, Math.round(mb))} MB`;
  }, [selectedCount, estimatedSizeBytes]);

  // Check free disk space when save folder or estimated playlist size changes
  useEffect(() => {
    if (selectedCount === 0 || !saveFolder || typeof window === 'undefined' || !window.api?.checkDiskSpace) {
      setDiskWarning(null);
      return;
    }
    let active = true;
    window.api
      .checkDiskSpace(saveFolder, estimatedSizeBytes)
      .then((res) => {
        if (!active) return;
        setDiskWarning(res?.low ? res.message : null);
      })
      .catch(() => {
        if (active) setDiskWarning(null);
      });
    return () => {
      active = false;
    };
  }, [saveFolder, estimatedSizeBytes, selectedCount]);

  const handleAddPlaylistToQueue = async (andNavigateToQueue = false) => {
    if (selectedCount === 0) return;

    if (typeof window !== 'undefined' && window.api?.checkDiskSpace) {
      try {
        const diskRes = await window.api.checkDiskSpace(saveFolder, estimatedSizeBytes);
        if (diskRes?.low) {
          setDiskWarning(diskRes.message);
          const proceed = window.confirm(`${diskRes.message}\n\nContinue adding this playlist anyway?`);
          if (!proceed) return;
        }
      } catch {}
    }

    if (selectedCount > 200) {
      const confirmAdd = window.confirm(
        `You have selected ${selectedCount} videos. Adding this many videos may take a while. Continue?`
      );
      if (!confirmAdd) return;
    }

    const groupId = Math.random().toString(36).substring(2, 9);
    const sanitizedPlaylistTitle = sanitizeFilename(playlistInfo.title, 60);
    const cleanBaseFolder = saveFolder.replace(/[\\/]+$/, '');

    const finalOutputDir = createPlaylistFolder
      ? `${cleanBaseFolder}\\${sanitizedPlaylistTitle}`
      : cleanBaseFolder;

    const zeroPadWidth = Math.max(2, playlistInfo.count.toString().length);

    const children: QueueItem[] = selectedEntries.map((e) => {
      const childId = Math.random().toString(36).substring(2, 9);
      const sanitizedTitle = sanitizeFilename(e.title, 80);

      const numberedPrefix = numberFiles
        ? `${e.index.toString().padStart(zeroPadWidth, '0')} - `
        : '';
      const fileName = `${numberedPrefix}${sanitizedTitle}`;

      return {
        id: childId,
        platform: 'youtube',
        url: `https://www.youtube.com/watch?v=${e.id}`,
        title: e.title,
        thumbnailUrl: e.thumbnailUrl,
        durationSec: e.durationSec,
        format: outputFormat,
        quality: selectedQuality,
        mode,
        clip: null,
        outputDir: finalOutputDir,
        fileName,
        status: 'waiting',
        progress: {
          percent: 0,
          downloadedBytes: 0,
          totalBytes: 0,
          speedBps: 0,
          speed: '—',
          etaSec: 0,
          eta: '—'
        },
        attempts: 0,
        groupId,
        indexInGroup: e.index,
        addedAt: Date.now()
      };
    });

    const group: QueueGroup = {
      id: groupId,
      kind: 'playlist',
      title: playlistInfo.title,
      channel: playlistInfo.channel,
      sourceUrl: playlistUrl,
      thumbnailUrl: playlistInfo.thumbnailUrl,
      childIds: children.map((c) => c.id),
      options: {
        createPlaylistFolder,
        numberFiles,
        skipAlreadyDownloaded,
        format: outputFormat,
        quality: selectedQuality,
        mode
      },
      createdAt: Date.now()
    };

    await addGroup(group, children);

    if (andNavigateToQueue) {
      navigate('queue');
    } else {
      showToast(`${selectedCount} ${selectedCount === 1 ? 'video' : 'videos'} added to the queue`, 'success');
    }
  };

  const isCustomRange = rangeFrom === 'custom' || rangeTo === 'custom';

  return (
    <div className={`flex flex-col gap-4 w-full select-none ${className}`}>
      {/* Playlist Info Header Card */}
      <Card className="p-4 sm:px-5 sm:py-4 rounded-[18px] bg-card border-border flex items-center gap-5 shadow-sm">
        {/* Stacked Landscape Playlist Tile */}
        <div className="relative w-[112px] h-[66px] flex-none">
          <div className="absolute top-0 left-3 right-0 bottom-2 rounded-[10px] bg-[#242942] border border-border-strong/50 opacity-75" />
          <div className="absolute top-2 left-0 right-2 bottom-0 rounded-[10px] bg-gradient-to-br from-[#1C2338] to-[#111521] border border-border-strong flex items-center justify-center shadow-md overflow-hidden">
            {playlistInfo.thumbnailUrl && (
              <img
                src={playlistInfo.thumbnailUrl}
                alt=""
                className="w-full h-full object-cover opacity-35"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            )}
            <svg
              className="absolute w-5 h-5 text-white drop-shadow"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polygon points="8 5 19 12 8 19 8 5" />
            </svg>
          </div>
        </div>

        <div className="flex-1 min-w-0 flex flex-col gap-0.5">
          <span className="text-[12.5px] font-semibold text-status-success leading-tight">
            Playlist found · {playlistInfo.count} {playlistInfo.count === 1 ? 'video' : 'videos'}
          </span>

          <h2
            className="font-display font-bold text-[20px] leading-snug text-foreground truncate"
            title={playlistInfo.title}
          >
            {playlistInfo.title}
          </h2>

          <div className="text-[13px] text-foreground-muted truncate">
            {playlistInfo.totalDurationFormatted
              ? `${playlistInfo.channel} · ${playlistInfo.totalDurationFormatted} in total`
              : playlistInfo.channel}
          </div>
        </div>
      </Card>

      {/* Main Grid: Left Column (Virtual List) & Right Column (Quality, Save, Actions) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_342px] gap-4 items-start">
        {/* Left Card: Playlist Entries List */}
        <Card className="rounded-[18px] bg-card border-border flex flex-col overflow-hidden shadow-sm">
          {/* Header Controls: Select All, Range, Invert */}
          <div className="px-4 py-3 border-b border-divider flex items-center justify-between gap-3 flex-wrap">
            {/* Select All Checkbox */}
            <button
              type="button"
              role="checkbox"
              aria-checked={isAllSelected}
              onClick={handleToggleSelectAll}
              className="flex items-center gap-2.5 cursor-pointer text-[13.5px] font-semibold text-foreground select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-[6px] pr-1"
            >
              <span
                className={`w-[18px] h-[18px] rounded-[5px] border flex items-center justify-center transition-colors ${
                  isAllSelected
                    ? 'bg-accent border-accent text-onAccent'
                    : 'border-border-strong bg-transparent hover:border-border-muted'
                }`}
              >
                {isAllSelected && <CheckIcon size={12} strokeWidth={3} />}
              </span>
              <span>Select all</span>
            </button>

            {/* Range and Invert */}
            <div className="flex items-center gap-2 text-[12.5px]">
              <span className="text-foreground-muted">Range</span>
              <input
                type="text"
                data-testid="range-from"
                aria-label="Range start"
                value={rangeFrom}
                onChange={(e) => {
                  setRangeFrom(e.target.value);
                  handleRangeApply(e.target.value, rangeTo);
                }}
                className={`${isCustomRange ? 'w-16' : 'w-11'} h-8 px-2 rounded-full bg-inset border border-border text-center text-foreground font-mono text-[12px] tabular-nums focus:outline-none focus:border-accent transition-all`}
              />
              <span className="text-foreground-muted">to</span>
              <input
                type="text"
                data-testid="range-to"
                aria-label="Range end"
                value={rangeTo}
                onChange={(e) => {
                  setRangeTo(e.target.value);
                  handleRangeApply(rangeFrom, e.target.value);
                }}
                className={`${isCustomRange ? 'w-16' : 'w-11'} h-8 px-2 rounded-full bg-inset border border-border text-center text-foreground font-mono text-[12px] tabular-nums focus:outline-none focus:border-accent transition-all`}
              />

              <button
                type="button"
                onClick={handleInvertSelection}
                className="h-8 px-3.5 rounded-[10px] bg-surface border border-border-strong text-foreground hover:bg-surface-hover transition-colors text-[12.5px] font-medium cursor-pointer"
              >
                Invert
              </button>
            </div>
          </div>

          {/* Virtualized Video List */}
          <PlaylistList
            entries={playlistInfo.entries}
            selectedIndices={selectedIndices}
            onToggleIndex={handleToggleIndex}
            onSelectAll={handleSelectAllOnly}
          />
        </Card>

        {/* Right Column: Quality, Save & Actions */}
        <div className="flex flex-col gap-3">
          {/* Card 1: Quality and format */}
          <Card className="p-4 rounded-[18px] bg-card border-border flex flex-col gap-3 shadow-sm">
            <h3 className="font-display font-semibold text-[15px] text-foreground leading-none">
              Quality and format
            </h3>

            {/* Segmented Video / Audio only */}
            <SegmentedToggle
              fullWidth
              value={mode}
              onChange={(val) => {
                setMode(val);
                if (val === 'audio') {
                  setOutputFormat('mp3');
                  setSelectedQuality('Best available');
                } else {
                  setOutputFormat('mp4');
                  setSelectedQuality('Best available');
                }
              }}
              options={[
                { value: 'video', label: 'Video' },
                { value: 'audio', label: 'Audio only' }
              ]}
            />

            {/* Quality Dropdown */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[12.5px] font-medium text-foreground-muted">
                {mode === 'audio' ? 'Audio quality' : 'Video quality'}
              </label>
              <div className="relative">
                <select
                  value={selectedQuality}
                  onChange={(e) => setSelectedQuality(e.target.value)}
                  className="appearance-none w-full h-10 pl-3.5 pr-9 rounded-[10px] bg-inset border border-border-strong text-foreground text-[13px] font-sans focus:outline-none focus:border-accent cursor-pointer transition-colors"
                >
                  <option value="Best available">Best available</option>
                  {mode === 'audio' ? (
                    <>
                      <option value="320 kbps (High)">320 kbps (High)</option>
                      <option value="256 kbps (Standard)">256 kbps (Standard)</option>
                      <option value="128 kbps (Compact)">128 kbps (Compact)</option>
                    </>
                  ) : (
                    <>
                      <option value="1080p">1080p</option>
                      <option value="720p">720p</option>
                      <option value="480p">480p</option>
                      <option value="360p">360p</option>
                    </>
                  )}
                </select>
                <ChevronDownIcon
                  size={15}
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-foreground-muted"
                />
              </div>
            </div>

            {/* Output format chips */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[12.5px] font-medium text-foreground-muted">
                Output format
              </label>
              <div className="grid grid-cols-3 gap-2">
                {mode === 'audio' ? (
                  <>
                    <Chip variant="format" selected={outputFormat === 'mp3'} onClick={() => setOutputFormat('mp3')}>
                      MP3
                    </Chip>
                    <Chip variant="format" selected={outputFormat === 'm4a'} onClick={() => setOutputFormat('m4a')}>
                      M4A
                    </Chip>
                    <Chip variant="format" selected={outputFormat === 'wav'} onClick={() => setOutputFormat('wav')}>
                      WAV
                    </Chip>
                  </>
                ) : (
                  <>
                    <Chip variant="format" selected={outputFormat === 'mp4'} onClick={() => setOutputFormat('mp4')}>
                      MP4
                    </Chip>
                    <Chip variant="format" selected={outputFormat === 'mov'} onClick={() => setOutputFormat('mov')}>
                      MOV
                    </Chip>
                    <Chip variant="format" selected={false} disabled title="GIF not supported for full playlists">
                      GIF
                    </Chip>
                  </>
                )}
              </div>
            </div>
          </Card>

          {/* Card 2: Save Options */}
          <Card className="p-4 rounded-[18px] bg-card border-border flex flex-col gap-3 shadow-sm">
            <h3 className="font-display font-semibold text-[15px] text-foreground leading-none">
              Save
            </h3>

            {/* Folder Location */}
            <div className="flex flex-col gap-1">
              <label className="text-[12px] font-medium text-foreground-muted">
                Folder
              </label>
              <div className="flex items-center gap-2">
                <div
                  title={saveFolder}
                  className="flex-1 min-w-0 h-9 px-3 rounded-[10px] bg-inset border border-border text-foreground-muted text-[12px] flex items-center font-mono select-text"
                >
                  <span className="truncate">{saveFolder}</span>
                </div>
                <button
                  type="button"
                  onClick={handleBrowseFolder}
                  className="h-9 px-3.5 rounded-[10px] bg-surface border border-border-strong text-foreground hover:bg-surface-hover text-[12.5px] font-medium transition-colors flex-none cursor-pointer"
                >
                  Browse
                </button>
              </div>
            </div>

            <div className="h-[1px] bg-divider" />

            {/* Switches */}
            <div className="flex flex-col gap-2.5">
              <SwitchRow
                label="Playlist folder"
                description="Saves into a folder named after the playlist"
                checked={createPlaylistFolder}
                onChange={setCreatePlaylistFolder}
              />

              <SwitchRow
                label="Number the files"
                description="01 - Time, 02 - Cornfield Chase ..."
                checked={numberFiles}
                onChange={setNumberFiles}
              />

              <SwitchRow
                label="Skip already downloaded"
                description="Great for updating a playlist later"
                checked={skipAlreadyDownloaded}
                onChange={setSkipAlreadyDownloaded}
              />
            </div>
          </Card>

          {/* Summary Line */}
          <div className="flex items-center justify-between text-[13px] text-foreground-muted px-0.5 tabular-nums">
            <span>
              {selectedCount} of {playlistInfo.entries.length} selected · {outputFormat.toUpperCase()}
            </span>
            <span className="font-semibold text-foreground">
              {estimatedSizeFormatted}
            </span>
          </div>

          {/* Low Disk Space Warning */}
          {diskWarning && (
            <div
              data-testid="playlist-disk-warning"
              className="p-2.5 rounded-[12px] bg-status-warningTint border border-status-warning/35 text-status-warning text-[11.5px] leading-snug"
            >
              {diskWarning}
            </div>
          )}

          {/* Side-by-Side Action Buttons (matches reference image) */}
          <div className="flex items-center gap-2.5">
            <Button
              variant="secondary"
              size="lg"
              disabled={selectedCount === 0}
              onClick={() => handleAddPlaylistToQueue(false)}
              className="h-12 px-4 rounded-[14px] font-semibold text-[13.5px] flex-none"
            >
              Add to queue
            </Button>

            <Button
              variant="primary"
              size="lg"
              disabled={selectedCount === 0}
              onClick={() => handleAddPlaylistToQueue(true)}
              className="h-12 px-4 rounded-[14px] font-bold text-[14px] flex-1 gap-2 shadow-sm"
            >
              <DownloadIcon size={17} strokeWidth={2.4} />
              <span>
                Download {selectedCount} {selectedCount === 1 ? 'video' : 'videos'}
              </span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
