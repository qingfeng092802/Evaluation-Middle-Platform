import * as React from 'react';
import { cn } from '@/lib/utils';

/** 快捷键键帽（用于 CaseDiffSheet 的 J / K / Esc 提示）。 */
export function Kbd({
  className,
  ...props
}: React.HTMLAttributes<HTMLElement>): React.ReactElement {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-border bg-muted px-1.5 font-mono text-2xs font-medium text-muted-foreground shadow-card',
        className,
      )}
      {...props}
    />
  );
}
