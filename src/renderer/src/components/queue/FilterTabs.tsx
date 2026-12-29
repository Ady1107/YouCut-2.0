import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export type QueueFilterTab = 'all' | 'active' | 'done' | 'failed';

export interface FilterTabsProps {
  activeTab: QueueFilterTab;
  counts: {
    all: number;
    active: number;
    done: number;
    failed: number;
  };
  onSelect: (tab: QueueFilterTab) => void;
  className?: string;
}

export const FilterTabs: React.FC<FilterTabsProps> = ({
  activeTab,
  counts,
  onSelect,
  className = ''
}) => {
  const prefersReducedMotion = useReducedMotion();

  const tabs: Array<{ id: QueueFilterTab; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'active', label: 'Active', count: counts.active },
    { id: 'done', label: 'Done', count: counts.done },
    { id: 'failed', label: 'Failed', count: counts.failed }
  ];

  return (
    <div
      role="tablist"
      aria-label="Filter queue items"
      className={`inline-flex flex-none shrink-0 items-center gap-0.5 p-1 h-11 rounded-[14px] bg-inset border border-border-subtle max-w-full overflow-x-auto ${className}`}
    >
      {tabs.map((tab) => {
        const isSelected = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            data-testid={`queue-status-tab-${tab.id}`}
            onClick={() => onSelect(tab.id)}
            className={`relative h-full px-3.5 rounded-[10px] text-xs flex items-center gap-1.5 whitespace-nowrap flex-none transition-colors select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tintText ${
              isSelected
                ? 'text-accent-onAccent font-semibold'
                : 'text-foreground-muted hover:text-foreground font-medium'
            }`}
          >
            {isSelected && (
              <motion.span
                layoutId="queue-status-pill"
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 460, damping: 36 }
                }
                className="absolute inset-0 rounded-[10px] bg-accent shadow-sm"
              />
            )}
            <span className="relative z-10">{tab.label}</span>
            <span
              className={`relative z-10 font-mono tabular-nums ${
                isSelected ? 'text-accent-onAccent/85 font-semibold' : 'text-foreground-subtle'
              }`}
            >
              {tab.count}
            </span>
          </button>
        );
      })}
    </div>
  );
};
