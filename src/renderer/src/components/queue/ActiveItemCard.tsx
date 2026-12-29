import React from 'react';
import { QueueItem } from '../../../../shared/types';
import { ProgressBar } from './ProgressBar';
import { PauseIcon, PlayIcon } from '../Icons';
import { secondsToMs } from '../../utils/time';
import { formatMB } from '../../../../shared/format';
import { getPlatformStyle } from '../../utils/platform';

export interface ActiveItemCardProps {
  item: QueueItem;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onCancel: (id: string) => void;
  className?: string;
}

export const ActiveItemCard: React.FC<ActiveItemCardProps> = ({
  item,
  onPause,
  onResume,
  onCancel,
  className = ''
}) => {
  const isPaused = item.status === 'paused';
  const isClip = Boolean(item.clip && (item.clip.endSec > item.clip.startSec || item.clip.startSec > 0));
  const badgeDurationSec = isClip && item.clip
    ? Math.max(0, item.clip.endSec - item.clip.startSec)
    : item.durationSec;

  const progressPct = item.progress?.percent || 0;
  const downloadedBytes = item.progress?.downloadedBytes || 0;
  const totalBytes = item.progress?.totalBytes || item.sizeBytes || 0;
  const hasSize = totalBytes > 0 || downloadedBytes > 0;
  const sizeText = hasSize
    ? totalBytes > 0
      ? `${formatMB(downloadedBytes)} / ${formatMB(totalBytes)} MB`
      : `${formatMB(downloadedBytes)} MB`
    : '';

  const speedStr = item.progress?.speed && item.progress.speed !== '—' ? item.progress.speed : '';
  const etaStr = item.progress?.eta && item.progress.eta !== '—' ? `${item.progress.eta} left` : '';
  const phaseStr = item.phase || (isPaused ? 'Paused' : 'Downloading');

  // Show percent ONCE (on the right edge); left side shows phase / size / speed / eta
  const showPhaseFirst = phaseStr === 'Merging' || phaseStr === 'Validating' || phaseStr === 'Preparing' || phaseStr === 'Downloading audio';
  const leftMetrics = isPaused
    ? sizeText
      ? `Paused · ${sizeText}`
      : 'Paused'
    : showPhaseFirst && phaseStr !== 'Downloading audio'
      ? phaseStr
      : [phaseStr === 'Downloading audio' ? 'Audio' : '', sizeText || phaseStr, speedStr, etaStr].filter(Boolean).join(' · ');

  const clipLabel = item.clip
    ? `Clip ${secondsToMs(item.clip.startSec)} - ${secondsToMs(item.clip.endSec)}`
    : 'Full video';
  const pStyle = getPlatformStyle(item.platform);
  const PIcon = pStyle.icon;

  return (
    <div
      className={`p-4 rounded-[18px] bg-card border border-border-strong shadow-sm ${pStyle.hoverBorder} transition-all flex flex-col gap-3.5 ${className}`}
    >
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 min-w-0">
        {/* Thumbnail Preview */}
        <div className="relative w-24 sm:w-28 h-14 sm:h-16 rounded-[10px] overflow-hidden bg-surface flex-none border border-border-subtle shadow-sm group">
          {item.thumbnailUrl ? (
            <img
              src={item.thumbnailUrl}
              alt={item.title}
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-surface to-surface-active" />
          )}
          {badgeDurationSec > 0 && (
            <span className="absolute bottom-1 right-1 px-1.5 py-0.2 rounded-[4px] bg-black/80 text-[10px] font-mono text-white select-none">
              {secondsToMs(badgeDurationSec)}
            </span>
          )}
        </div>

        {/* Info Column */}
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <h3
            className="font-display font-semibold text-sm sm:text-base text-foreground truncate"
            title={item.title}
          >
            {item.title}
          </h3>

          <div className="flex items-center flex-wrap gap-2 text-xs">
            {/* Platform pill */}
            <span className={`px-2 py-0.5 rounded-full ${pStyle.bg} ${pStyle.text} font-semibold text-[11px] inline-flex items-center gap-1 whitespace-nowrap`}>
              <PIcon size={11} />
              <span>{pStyle.label}</span>
            </span>

            {/* Format & Quality */}
            <span className="px-2 py-0.5 rounded-[6px] bg-surface text-foreground-subtle font-mono text-[11px] border border-border-subtle">
              {item.format.toUpperCase()} · {item.quality}
            </span>

            {/* Clip or Full video */}
            <span className="text-[11px] text-foreground-muted">
              {clipLabel}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 flex-none">
          {isPaused ? (
            <button
              type="button"
              onClick={() => onResume(item.id)}
              aria-label="Resume download"
              title={isClip ? 'Resume (FFmpeg clips restart from 0%)' : 'Resume download from saved .part file'}
              className="h-9 px-3 rounded-[10px] bg-surface border border-border text-foreground hover:bg-surface-hover transition-colors flex items-center gap-1.5 text-xs font-medium"
            >
              <PlayIcon size={14} />
              <span>Resume</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onPause(item.id)}
              aria-label="Pause download"
              title="Pause download"
              className="h-9 px-3 rounded-[10px] bg-surface border border-border text-foreground hover:bg-surface-hover transition-colors flex items-center gap-1.5 text-xs font-medium"
            >
              <PauseIcon size={14} />
              <span>Pause</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onCancel(item.id)}
            aria-label="Cancel download"
            title="Cancel download"
            className="w-9 h-9 rounded-[10px] bg-surface border border-border text-foreground-muted hover:text-status-danger hover:border-status-danger/30 transition-colors flex items-center justify-center text-sm font-semibold"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Progress Bar & Real-time Metrics */}
      <div className="flex flex-col gap-2 pt-0.5">
        <ProgressBar
          progress={progressPct}
          height={6}
          isDownloading={!isPaused}
          isPaused={isPaused}
        />

        <div className="flex items-center justify-between text-xs font-mono text-foreground-muted tabular-nums">
          <span>{leftMetrics}</span>
          <span className="font-semibold text-foreground">
            {progressPct}%
          </span>
        </div>
      </div>
    </div>
  );
};
