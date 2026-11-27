import * as React from 'react';
import { cn } from '@/lib/utils';

export interface DivergenceBarProps {
  readonly delta: number | null;
  readonly higherIsBetter?: boolean;
  readonly maxAbs?: number;
  readonly className?: string;
}

const LEFT_SLOTS = [4, 3, 2, 1, 0] as const;
const RIGHT_SLOTS = [0, 1, 2, 3, 4] as const;

/** 正负双向发散条：以中心零线为轴，向左（退化）或向右（改善）点亮 1–5 格离散刻度。 */
export function DivergenceBar({
  delta,
  higherIsBetter = true,
  maxAbs = 0.5,
  className,
}: DivergenceBarProps): React.ReactElement {
  const valid = delta !== null && Number.isFinite(delta) && maxAbs > 0;
  const nonZero = valid && Math.abs(delta) > 1e-9;
  const ratio = nonZero ? Math.min(1, Math.abs(delta) / maxAbs) : 0;
  const slots = nonZero ? Math.max(1, Math.round(ratio * 5)) : 0;
  const isGood = nonZero && (higherIsBetter ? delta > 0 : delta < 0);
  const leftFilled = nonZero && !isGood ? slots : 0;
  const rightFilled = nonZero && isGood ? slots : 0;

  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center', className)}
    >
      <span className="inline-flex items-center gap-px">
        {LEFT_SLOTS.map((dist) => (
          <span
            key={dist}
            className={cn(
              'h-2 w-1 rounded-sm',
              dist < leftFilled ? 'bg-eval-fail-mark' : 'bg-muted',
            )}
          />
        ))}
      </span>
      <span className="mx-0.5 h-3 w-px shrink-0 bg-chart-axis" />
      <span className="inline-flex items-center gap-px">
        {RIGHT_SLOTS.map((dist) => (
          <span
            key={dist}
            className={cn(
              'h-2 w-1 rounded-sm',
              dist < rightFilled ? 'bg-eval-pass-mark' : 'bg-muted',
            )}
          />
        ))}
      </span>
    </span>
  );
}
