import * as React from 'react';
import { cn } from '@/lib/utils';

export interface ScoreBarProps {
  readonly value: number | null;
  readonly tone?: 'primary' | 'pass' | 'warn' | 'fail';
  readonly className?: string;
}

const MASK_WIDTH_CLASSES = [
  'w-score-mask-0',
  'w-score-mask-1',
  'w-score-mask-2',
  'w-score-mask-3',
  'w-score-mask-4',
  'w-score-mask-5',
  'w-score-mask-6',
  'w-score-mask-7',
  'w-score-mask-8',
  'w-score-mask-9',
  'w-score-mask-10',
] as const;

/** 0–1 评测分语义渐变条（红 → 黄 → 绿，定义于 globals.css .bg-score-gradient，零内联 style）。 */
export function ScoreBar({
  value,
  tone: _tone = 'primary',
  className,
}: ScoreBarProps): React.ReactElement {
  const valid = value !== null && Number.isFinite(value);
  const clamped = valid ? Math.max(0, Math.min(1, value)) : 0;
  const filled = valid ? (clamped === 0 ? 0 : Math.max(1, Math.round(clamped * 10))) : 0;
  const maskClass = MASK_WIDTH_CLASSES[10 - filled] ?? 'w-score-mask-10';

  return (
    <span
      aria-hidden="true"
      className={cn('relative inline-flex h-2 w-16 shrink-0 overflow-hidden rounded-sm bg-muted', className)}
    >
      <span className="bg-score-gradient absolute inset-0" />
      <span
        className={cn(
          'absolute inset-y-0 right-0 bg-muted transition-[width] duration-150 ease-out',
          maskClass,
        )}
      />
    </span>
  );
}
