import React, { useState, useEffect } from 'react';
import { PlatformStyleConfig } from '../utils/platform';
import { getHistoryThumbnailUrl, isLocalVideoFilePath } from '../../../shared/thumbnail';
import { secondsToMs } from '../utils/time';

export interface MediaThumbnailItem {
  id: string;
  title: string;
  url: string;
  platform: 'youtube' | 'instagram' | 'facebook';
  format: string;
  filePath: string;
  durationSeconds: number;
  isFullVideo: boolean;
  startSec?: number;
  endSec?: number;
  thumbnailUrl?: string;
}

const AUDIO_FORMATS = new Set(['MP3', 'M4A', 'WAV', 'OPUS', 'AAC', 'FLAC']);

export interface MediaThumbnailProps {
  item: MediaThumbnailItem;
  pStyle: PlatformStyleConfig;
  isMissing?: boolean;
  size?: 'sm' | 'md';
  testId?: string;
}

export const MediaThumbnail: React.FC<MediaThumbnailProps> = ({
  item,
  pStyle,
  isMissing = false,
  size = 'md',
  testId
}) => {
  const PIcon = pStyle.icon;
  const remoteSrc = getHistoryThumbnailUrl(item.url, item.platform, item.thumbnailUrl);
  const [remoteFailed, setRemoteFailed] = useState(false);
  const [localSrc, setLocalSrc] = useState<string | null>(null);
  const [localFailed, setLocalFailed] = useState(false);

  const isAudio = AUDIO_FORMATS.has((item.format || '').toUpperCase());
  const shouldFetchLocalFrame =
    (!remoteSrc || remoteFailed) &&
    !localSrc &&
    !localFailed &&
    !isMissing &&
    !isAudio &&
    isLocalVideoFilePath(item.filePath);

  useEffect(() => {
    setRemoteFailed(false);
    setLocalSrc(null);
    setLocalFailed(false);
  }, [item.id, item.thumbnailUrl, item.filePath]);

  useEffect(() => {
    if (!shouldFetchLocalFrame) return;
    if (typeof window === 'undefined' || !window.api?.getHistoryThumbnail) return;
    let active = true;
    window.api
      .getHistoryThumbnail(item.id, item.filePath)
      .then((dataUrl) => {
        if (!active) return;
        if (dataUrl) setLocalSrc(dataUrl);
        else setLocalFailed(true);
      })
      .catch(() => {
        if (active) setLocalFailed(true);
      });
    return () => {
      active = false;
    };
  }, [shouldFetchLocalFrame, item.id, item.filePath]);

  const activeSrc = !remoteFailed && remoteSrc ? remoteSrc : localSrc;
  const badgeDurationSec =
    !item.isFullVideo && item.endSec !== undefined && item.startSec !== undefined
      ? Math.max(0, item.endSec - item.startSec)
      : item.durationSeconds || 0;

  const sizeClasses =
    size === 'sm'
      ? 'w-20 h-[45px] rounded-[8px]'
      : 'w-24 sm:w-28 h-[54px] sm:h-16 rounded-[10px]';

  const iconSize = size === 'sm' ? 18 : 22;

  return (
    <div
      data-testid={testId || `history-thumb-${item.id}`}
      className={`relative ${sizeClasses} overflow-hidden border border-border-subtle flex items-center justify-center flex-none transition-transform duration-150 group-hover:scale-[1.02] ${pStyle.bg}`}
      title={pStyle.label}
    >
      {activeSrc ? (
        <img
          src={activeSrc}
          alt={item.title}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => {
            if (!remoteFailed && remoteSrc && activeSrc === remoteSrc) {
              setRemoteFailed(true);
            } else {
              setLocalSrc(null);
              setLocalFailed(true);
            }
          }}
          className={`w-full h-full object-cover ${isMissing ? 'opacity-55 grayscale-[40%]' : ''}`}
        />
      ) : (
        <PIcon size={iconSize} className={`${pStyle.text} ${isMissing ? 'opacity-55' : ''}`} />
      )}
      {badgeDurationSec > 0 && (
        <span
          className={`absolute bottom-0.5 right-0.5 px-1 py-0.5 rounded-[4px] bg-black/80 font-mono leading-none text-white tabular-nums select-none ${
            size === 'sm' ? 'text-[9px]' : 'text-[10px]'
          }`}
        >
          {secondsToMs(badgeDurationSec)}
        </span>
      )}
    </div>
  );
};
