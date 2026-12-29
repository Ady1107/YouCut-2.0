import React from 'react';
import { PLATFORM_STYLES, PlatformFilter } from '../utils/platform';

export interface PlatformFilterTabsProps {
  activePlatform: PlatformFilter;
  counts: Record<PlatformFilter, number>;
  onSelect: (platform: PlatformFilter) => void;
  layoutId?: string;
  ariaLabel?: string;
  className?: string;
}

const FILTERS: PlatformFilter[] = ['all', 'youtube', 'instagram', 'facebook'];

export const PlatformFilterTabs: React.FC<PlatformFilterTabsProps> = ({
  activePlatform,
  counts,
  onSelect,
  ariaLabel = 'Filter by platform',
  className = ''
}) => {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex flex-wrap items-center gap-2 min-w-0 ${className}`}
    >
      {FILTERS.map((filter) => {
        const isSelected = activePlatform === filter;
        const count = counts[filter] || 0;
        const style = filter === 'all' ? null : PLATFORM_STYLES[filter];

        const activeClasses =
          filter === 'all'
            ? 'bg-accent-tint border-accent text-foreground font-semibold'
            : filter === 'youtube'
              ? 'bg-[var(--accent-youtube-tint)] border-[var(--accent-youtube)] text-[var(--accent-youtube-tint-text)] font-semibold'
              : filter === 'instagram'
                ? 'bg-[var(--accent-instagram-tint)] border-[var(--accent-instagram)] text-[var(--accent-instagram-tint-text)] font-semibold'
                : 'bg-[var(--accent-facebook-tint)] border-[var(--accent-facebook)] text-[var(--accent-facebook-tint-text)] font-semibold';

        const inactiveClasses = `bg-inset border-border text-foreground-subtle hover:text-foreground ${
          style ? style.hoverBorder : 'hover:border-border-strong'
        } font-medium`;

        return (
          <button
            key={filter}
            type="button"
            role="tab"
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            data-testid={`platform-filter-${filter}`}
            onClick={() => onSelect(filter)}
            className={`h-9 px-3.5 sm:px-4 rounded-full border text-xs inline-flex items-center gap-1.5 whitespace-nowrap flex-none transition-colors select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tintText ${
              isSelected ? activeClasses : inactiveClasses
            }`}
          >
            <span>{style ? style.label : 'All platforms'}</span>
            <span
              className={`font-mono tabular-nums ${
                isSelected ? 'opacity-85' : 'text-foreground-muted'
              }`}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
};
