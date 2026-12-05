import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * 输入框。
 *
 * 用 `text-[13px]` 而非默认：表格与表单在同一屏时字号必须一致，否则排布看起来会「跳」。
 * `aria-invalid` 直接驱动边框色，避免各处自己写条件类名。
 */
export function Input({
  className,
  type = 'text',
  ref,
  ...props
}: React.ComponentProps<'input'>): React.ReactElement {
  return (
    <input
      type={type}
      ref={ref}
      className={cn(
        'flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm text-foreground',
        'placeholder:text-muted-foreground',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'aria-[invalid=true]:border-eval-fail',
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({
  className,
  ref,
  ...props
}: React.ComponentProps<'textarea'>): React.ReactElement {
  return (
    <textarea
      ref={ref}
      className={cn(
        'flex min-h-[80px] w-full rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground',
        'placeholder:text-muted-foreground',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'aria-[invalid=true]:border-eval-fail',
        className,
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  ref,
  ...props
}: React.ComponentProps<'select'>): React.ReactElement {
  return (
    <select
      ref={ref}
      className={cn(
        'flex h-9 w-full rounded-md border border-input bg-card px-2 py-1 text-sm text-foreground',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

/** 可见 `<label>` 是硬要求（`DESIGN.md` §8）：不允许只用 `placeholder` 当标签。 */
export function Label({
  className,
  ref,
  ...props
}: React.ComponentProps<'label'>): React.ReactElement {
  return (
    <label
      ref={ref}
      className={cn('text-xs font-medium text-muted-foreground', className)}
      {...props}
    />
  );
}
