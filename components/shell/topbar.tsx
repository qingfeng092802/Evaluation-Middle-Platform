'use client';

import * as React from 'react';
import { ChevronRight, Menu } from 'lucide-react';
import { cn } from '@/lib/utils';

interface TopbarProps {
  /** 面包屑。`PG-03` 的形态：`评测运行 / 客服问答集 v3 / #<caseKey 前 8 位>`。 */
  readonly breadcrumbs: readonly { label: string; href?: string }[];
  /** 右侧快捷操作（按钮）。 */
  readonly actions?: React.ReactNode;
  readonly onOpenMobileNav?: () => void;
  readonly className?: string;
}

/**
 * 顶部栏（48px，单行面包屑 + 右对齐快捷操作，`DESIGN.md` §1.2）。
 *
 * 只允许**一行**：面包屑过长时截断而不是换行——换行会让 48px 高度失效，
 * 整个内容区会被顶下去，滚动位置随之跳动。
 */
export function Topbar({
  breadcrumbs,
  actions,
  onOpenMobileNav,
  className,
}: TopbarProps): React.ReactElement {
  return (
    <header
      className={cn(
        'flex h-topbar shrink-0 items-center gap-2 border-b border-border bg-card px-3 sm:gap-3 sm:px-4 lg:px-6',
        className,
      )}
    >
      {onOpenMobileNav !== undefined ? (
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="打开导航菜单"
          className="inline-flex h-8 w-8 min-h-tap min-w-tap shrink-0 items-center justify-center rounded-sm border border-border bg-card text-muted-foreground transition-colors duration-150 ease-out hover:bg-muted hover:text-foreground lg:hidden"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
      <nav aria-label="面包屑" className="min-w-[4.5rem] flex-1">
        <ol className="flex min-w-0 items-center gap-1.5 text-xs">
          {breadcrumbs.map((crumb, i) => {
            const last = i === breadcrumbs.length - 1;
            return (
              <li key={`${crumb.label}-${String(i)}`} className="flex min-w-0 items-center gap-1.5">
                {i > 0 ? (
                  <ChevronRight
                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70"
                    aria-hidden="true"
                  />
                ) : null}
                {crumb.href !== undefined && !last ? (
                  <a href={crumb.href} className="truncate text-muted-foreground hover:text-foreground">
                    {crumb.label}
                  </a>
                ) : (
                  <span
                    className={cn('truncate', last ? 'font-medium text-foreground' : 'text-muted-foreground')}
                    aria-current={last ? 'page' : undefined}
                  >
                    {crumb.label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      {actions !== undefined ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}
