import React, { useState, useRef, useEffect } from 'react';
import { ChevronDownIcon, CheckIcon } from './Icons';

export type SortOption =
  | 'newest'
  | 'oldest'
  | 'title_asc'
  | 'title_desc'
  | 'size_desc'
  | 'size_asc';

export const SORT_OPTIONS: Array<{ value: SortOption; label: string }> = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'title_asc', label: 'Title A–Z' },
  { value: 'title_desc', label: 'Title Z–A' },
  { value: 'size_desc', label: 'Largest first' },
  { value: 'size_asc', label: 'Smallest first' }
];

export interface SortDropdownProps {
  value: SortOption;
  onChange: (next: SortOption) => void;
  ariaLabel?: string;
  testId?: string;
  className?: string;
}

export const SortDropdown: React.FC<SortDropdownProps> = ({
  value,
  onChange,
  ariaLabel = 'Sort downloads',
  testId = 'sort-dropdown-trigger',
  className = ''
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const currentLabel = SORT_OPTIONS.find((opt) => opt.value === value)?.label || 'Newest first';

  return (
    <div ref={containerRef} className={`relative flex-none ${className}`}>
      <button
        type="button"
        data-testid={testId}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="h-11 px-3.5 rounded-[14px] bg-inset border border-border-strong hover:border-border-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tintText text-foreground text-xs font-semibold flex items-center justify-between gap-2 whitespace-nowrap transition-colors cursor-pointer min-w-[132px]"
      >
        <span>{currentLabel}</span>
        <ChevronDownIcon
          size={14}
          className={`text-foreground-muted flex-none transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute right-0 top-full mt-1.5 min-w-[164px] rounded-[12px] bg-card border border-border-strong shadow-xl p-1 z-40 flex flex-col gap-0.5"
        >
          {SORT_OPTIONS.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-testid={`sort-option-${opt.value}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-[8px] text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-accent-tint text-accent-tintText font-semibold'
                    : 'text-foreground-subtle hover:bg-surface hover:text-foreground font-medium'
                }`}
              >
                <span>{opt.label}</span>
                {isSelected && <CheckIcon size={13} className="flex-none" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
