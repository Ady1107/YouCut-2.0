import React from 'react';

export interface ToggleOption<T extends string> {
  value: T;
  label: React.ReactNode;
}

export interface SegmentedToggleProps<T extends string> {
  options: ToggleOption<T>[];
  value: T;
  onChange: (val: T) => void;
  fullWidth?: boolean;
  className?: string;
}

export function SegmentedToggle<T extends string>({
  options,
  value,
  onChange,
  fullWidth = false,
  className = ''
}: SegmentedToggleProps<T>) {
  return (
    <div
      role="tablist"
      className={`${fullWidth ? 'flex w-full' : 'inline-flex'} items-center gap-1 p-1 rounded-[14px] bg-inset border border-border box-border ${className}`}
    >
      {options.map((opt) => {
        const isSelected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={() => onChange(opt.value)}
            className={`${fullWidth ? 'flex-1' : 'min-w-[80px] px-5'} h-9 rounded-[10px] text-[13.5px] font-sans whitespace-nowrap transition-all duration-150 flex items-center justify-center select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              isSelected
                ? 'bg-accent text-onAccent font-semibold shadow-sm'
                : 'bg-transparent text-foreground-muted font-medium hover:text-foreground hover:bg-surface/60'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
