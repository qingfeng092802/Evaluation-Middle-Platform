import * as React from 'react';
import { cn } from '@/lib/utils';

export interface ScoreBarProps {
  readonly value: number | null;
  readonly tone?: 'primary' | 'pass' | 'warn' | 'fail';
  readonly className?: string;
}

const TONE_FILL: Record<'primary' | 'pass' | 'warn' | 'fail', string> = {
  primary: 'bg-primary',
  pass: 'bg-eval-pass-mark',
  warn: 'bg-eval-warn-mark',
  fail: 'bg-eval-fail-mark',
};

const SLOT_INDEXES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/** 10 格离散分段刻度条：纯静态 Tailwind 类控制填充，零内联 style。 */
export function ScoreBar({
  value,
  tone = 'primary',
  className,
}: ScoreBarProps): React.ReactElement {
  const valid = value !== null && Number.isFinite(value);
  const clamped = valid ? Math.max(0, Math.min(1, value)) : 0;
  const filled = valid ? Math.round(clamped * 10) : 0;
  const fillClass = TONE_FILL[tone];

  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center gap-px', className)}
    >
      {SLOT_INDEXES.map((i) => (
        <span
          key={i}
          className={cn('h-2 w-1 rounded-sm', i < filled ? fillClass : 'bg-muted')}
        />
      ))}
    </span>
  );
}
