import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { PLATFORM_STYLES, PlatformFilter } from '../utils/platform';

export interface PlatformFilterTabsProps {
  activePlatform: PlatformFilter;
  counts: Record<PlatformFilter, number>;
  onSelect: (platform: PlatformFilter) => void;
  layoutId: string;
  ariaLabel?: string;
  className?: string;
}

const FILTERS: PlatformFilter[] = ['all', 'youtube', 'instagram', 'facebook'];

export const PlatformFilterTabs: React.FC<PlatformFilterTabsProps> = ({
  activePlatform,
  counts,
  onSelect,
  layoutId,
  ariaLabel = 'Filter by platform',
  className = ''
}) => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex flex-none self-start items-center gap-1 p-1 rounded-[14px] bg-inset border border-border-subtle max-w-full overflow-x-auto ${className}`}
    >
      {FILTERS.map((filter) => {
        const isSelected = activePlatform === filter;
        const count = counts[filter] || 0;
        const style = filter === 'all' ? null : PLATFORM_STYLES[filter];
        const Icon = style?.icon;

        const pillClasses =
          filter === 'all'
            ? 'bg-card border border-border-strong shadow-sm'
            : `${style!.bg} border ${style!.border} shadow-sm`;

        return (
          <button
            key={filter}
            type="button"
            role="tab"
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            data-testid={`platform-filter-${filter}`}
            onClick={() => onSelect(filter)}
            className={`relative h-8 px-2.5 sm:px-3 rounded-[10px] text-xs flex items-center gap-1.5 whitespace-nowrap flex-none transition-colors select-none cursor-pointer ${
              isSelected
                ? style
                  ? `${style.text} font-semibold`
                  : 'text-foreground font-semibold'
                : 'text-foreground-muted hover:text-foreground font-medium'
            }`}
          >
            {isSelected && (
              <motion.span
                layoutId={layoutId}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 450, damping: 34 }
                }
                className={`absolute inset-0 rounded-[10px] ${pillClasses}`}
              />
            )}
            {Icon && (
              <Icon
                size={13}
                className={`relative z-10 flex-none ${isSelected ? '' : 'opacity-75'}`}
              />
            )}
            <span className="relative z-10">{style ? style.label : 'All'}</span>
            <span
              className={`relative z-10 text-[11px] font-mono tabular-nums px-1.5 rounded-full ${
                isSelected
                  ? style
                    ? 'bg-card/80 text-current'
                    : 'bg-surface text-foreground-subtle'
                  : 'text-foreground-subtle/80'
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
