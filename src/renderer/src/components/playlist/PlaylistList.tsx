import React, { useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { PlaylistEntry } from '../../../../shared/types';
import { CheckIcon } from '../Icons';

export interface PlaylistListProps {
  entries: PlaylistEntry[];
  selectedIndices: Set<number>;
  onToggleIndex: (index: number, isShiftKey: boolean) => void;
  onSelectAll?: () => void;
  className?: string;
}

const PLACEHOLDER_GRADIENTS = [
  'from-[#1E2A4A] to-[#111521]',
  'from-[#281E40] to-[#12131F]',
  'from-[#163140] to-[#0E1722]',
  'from-[#3B261C] to-[#171316]',
  'from-[#1B332B] to-[#101A19]',
  'from-[#2D1F36] to-[#14121D]'
];

export const PlaylistList: React.FC<PlaylistListProps> = ({
  entries,
  selectedIndices,
  onToggleIndex,
  onSelectAll,
  className = ''
}) => {
  const parentRef = useRef<HTMLDivElement>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);

  const rowVirtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 52,
    overscan: 10
  });

  const handleKeyDown = (e: React.KeyboardEvent, index: number, available: boolean) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && onSelectAll) {
      e.preventDefault();
      onSelectAll();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.min(entries.length, index + 1);
      setFocusedIndex(next);
      rowVirtualizer.scrollToIndex(next - 1);
      requestAnimationFrame(() => {
        const nextEl = parentRef.current?.querySelector(`[data-index="${next}"]`) as HTMLElement | null;
        nextEl?.focus();
      });
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = Math.max(1, index - 1);
      setFocusedIndex(prev);
      rowVirtualizer.scrollToIndex(prev - 1);
      requestAnimationFrame(() => {
        const prevEl = parentRef.current?.querySelector(`[data-index="${prev}"]`) as HTMLElement | null;
        prevEl?.focus();
      });
      return;
    }

    if (!available) return;

    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      onToggleIndex(index, e.shiftKey);
    }
  };

  const padWidth = Math.max(2, entries.length.toString().length);

  return (
    <div
      ref={parentRef}
      role="list"
      aria-label="Playlist videos"
      className={`overflow-y-auto max-h-[572px] min-h-[312px] w-full select-none ${className}`}
    >
      <div
        style={{
          height: `${rowVirtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative'
        }}
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const entry = entries[virtualRow.index];
          const isSelected = selectedIndices.has(entry.index);
          const isAvailable = entry.available;
          const grad = PLACEHOLDER_GRADIENTS[virtualRow.index % PLACEHOLDER_GRADIENTS.length];
          const isLast = virtualRow.index === entries.length - 1;

          return (
            <div
              key={entry.id || virtualRow.index}
              role="listitem"
              data-index={entry.index}
              tabIndex={0}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: `${virtualRow.size}px`,
                transform: `translateY(${virtualRow.start}px)`
              }}
              onClick={(e) => {
                if (isAvailable) {
                  onToggleIndex(entry.index, e.shiftKey);
                }
              }}
              onKeyDown={(e) => handleKeyDown(e, entry.index, isAvailable)}
              onFocus={() => setFocusedIndex(entry.index)}
              className={`flex items-center gap-3.5 px-4 h-[52px] transition-colors ${
                !isLast ? 'border-b border-divider' : ''
              } ${
                !isAvailable
                  ? 'opacity-45 cursor-not-allowed'
                  : 'cursor-pointer hover:bg-surface/45'
              } ${focusedIndex === entry.index ? 'outline-none ring-2 ring-inset ring-accent/40' : ''}`}
            >
              {/* Checkbox */}
              <div
                role="checkbox"
                aria-checked={isSelected && isAvailable}
                aria-disabled={!isAvailable}
                className={`w-[18px] h-[18px] rounded-[5px] border flex items-center justify-center transition-all flex-none ${
                  !isAvailable
                    ? 'border-border bg-inset/50'
                    : isSelected
                      ? 'bg-accent border-accent text-onAccent'
                      : 'border-border-strong bg-transparent hover:border-border-muted'
                }`}
              >
                {isSelected && isAvailable && <CheckIcon size={12} strokeWidth={3} />}
              </div>

              {/* Index Number */}
              <span
                className={`font-mono text-[12px] tabular-nums flex-none select-none ${
                  padWidth >= 3 ? 'w-8' : 'w-6'
                } ${isAvailable ? 'text-foreground-subtle' : 'text-foreground-subtle/60'}`}
              >
                {entry.index.toString().padStart(padWidth, '0')}
              </span>

              {/* 64x36 Thumbnail */}
              <div className={`relative w-16 h-9 rounded-[6px] overflow-hidden bg-gradient-to-br ${grad} border border-border flex-none`}>
                {entry.thumbnailUrl && isAvailable && (
                  <img
                    src={entry.thumbnailUrl}
                    alt=""
                    loading="lazy"
                    className={`w-full h-full object-cover transition-opacity duration-150 ${
                      isSelected ? 'opacity-100' : 'opacity-45'
                    }`}
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = 'none';
                    }}
                  />
                )}
              </div>

              {/* Title */}
              <div className="flex-1 min-w-0 pr-2">
                <span
                  className={`text-[13.5px] block truncate transition-colors ${
                    !isAvailable
                      ? 'text-foreground-subtle'
                      : isSelected
                        ? 'text-foreground font-medium'
                        : 'text-foreground-subtle font-normal'
                  }`}
                  title={entry.title}
                >
                  {entry.title}
                </span>
              </div>

              {/* Duration or Unavailable label */}
              <div className="flex-none font-mono text-[12px] tabular-nums text-foreground-muted">
                {!isAvailable ? (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-surface text-foreground-subtle font-sans">
                    Unavailable
                  </span>
                ) : (
                  <span className={isSelected ? 'text-foreground-muted' : 'text-foreground-subtle'}>
                    {entry.durationFormatted}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
