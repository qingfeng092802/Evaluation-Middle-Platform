'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: React.ReactNode;
  readonly disabled?: boolean;
  readonly testId?: string;
}

export interface SegmentedControlProps<T extends string> {
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly options: readonly SegmentedOption<T>[];
  readonly ariaLabel: string;
  readonly className?: string;
}

/** 仪器级分段控制器：使用 radiogroup 语义与 min-h-tap 点击热区。 */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
}: SegmentedControlProps<T>): React.ReactElement {
  function moveFocus(currentIndex: number, dir: -1 | 1): void {
    const enabled = options.filter((o) => o.disabled !== true);
    if (enabled.length === 0) return;
    const currentOpt = options[currentIndex];
    const idxInEnabled = currentOpt ? enabled.findIndex((o) => o.value === currentOpt.value) : 0;
    const nextIdx = (idxInEnabled + dir + enabled.length) % enabled.length;
    const next = enabled[nextIdx];
    if (next && next.value !== value) {
      onChange(next.value);
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex flex-wrap items-center gap-0.5 rounded-md border border-border bg-muted p-0.5',
        className,
      )}
    >
      {options.map((opt, idx) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={opt.disabled}
            data-testid={opt.testId}
            onClick={() => {
              if (!active) onChange(opt.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                e.preventDefault();
                moveFocus(idx, 1);
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                e.preventDefault();
                moveFocus(idx, -1);
              }
            }}
            className={cn(
              'inline-flex min-h-tap items-center justify-center whitespace-nowrap rounded-sm border px-2.5 py-0.5 text-xs font-medium transition-colors duration-150 ease-out',
              active
                ? 'border-border bg-card text-foreground shadow-card'
                : 'border-transparent text-muted-foreground hover:text-foreground',
              'disabled:pointer-events-none disabled:opacity-50',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
