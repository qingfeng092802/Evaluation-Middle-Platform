'use client';

import * as React from 'react';
import {
  Activity,
  Coins,
  Database,
  ListChecks,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Settings,
  Target,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { NavIconName, NavItemSpec, NavSectionSpec } from '@/lib/ui/nav';

/** 图标名 → 组件。只从 `lucide-react` 顶层导入，禁深引 `lucide/dist`（TS-5）。 */
const NAV_ICONS: Readonly<Record<NavIconName, LucideIcon>> = {
  Activity,
  Play,
  Database,
  Target,
  ListChecks,
  Settings,
  Coins,
};

interface SidebarProps {
  readonly sections: readonly NavSectionSpec[];
  readonly activeHref?: string;
  readonly collapsed?: boolean;
  readonly onToggleCollapsed?: () => void;
  readonly onNavigate?: () => void;
  readonly className?: string;
}

/**
 * 侧边导航（220px / 折叠 56px，`DESIGN.md` §1.2）。
 *
 * **只有 4 个分区**（运行 / 资产 / 算子 / 管理），不得新增第 5 个（§1.3 硬约束）。
 * 折叠态只留图标 + `title` tooltip：鼠标悬停可见，键盘聚焦也可见（`title` 是原生行为）。
 */
export function Sidebar({
  sections,
  activeHref,
  collapsed = false,
  onToggleCollapsed,
  onNavigate,
  className,
}: SidebarProps): React.ReactElement {
  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-border bg-card',
        collapsed ? 'w-sidebar-collapsed' : 'w-sidebar',
        className,
      )}
      aria-label="主导航"
    >
      <div className="flex h-topbar shrink-0 items-center gap-2 border-b border-border px-3">
        <span
          aria-hidden="true"
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border border-primary/40 bg-primary/10 shadow-accent"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
        </span>
        <span className="truncate text-sm font-semibold tracking-tight text-foreground">
          {collapsed ? 'EP' : '评测中台'}
        </span>
        {onToggleCollapsed !== undefined ? (
          <button
            type="button"
            onClick={onToggleCollapsed}
            className="ml-auto inline-flex h-6 w-6 min-h-tap min-w-tap items-center justify-center rounded-sm border border-transparent text-muted-foreground transition-colors duration-150 ease-out hover:border-border hover:bg-muted hover:text-foreground"
            aria-label={collapsed ? '展开侧边导航' : '收起侧边导航'}
            aria-expanded={!collapsed}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>

      <nav className="flex-1 overflow-y-auto py-2">
        {sections.map((section) => (
          <div key={section.title} className="mb-3">
            {!collapsed ? (
              // 分组标题：uppercase + tracking-wider 11-12px eyebrow
              <div className="px-3 pb-1 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                {section.title}
              </div>
            ) : (
              <div className="sr-only">{section.title}</div>
            )}
            <ul>
              {section.items.map((item) => (
                <NavRow
                  key={item.href}
                  item={item}
                  active={activeHref !== undefined && activeHref === item.href}
                  collapsed={collapsed}
                  {...(onNavigate === undefined ? {} : { onNavigate })}
                />
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="mt-auto shrink-0 border-t border-border px-3 py-2 font-mono text-2xs text-subtle">
        {collapsed ? (
          <span title="SSE · snapshot_only">SSE</span>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <span>协议</span>
            <span className="text-foreground">snapshot_only</span>
          </div>
        )}
      </div>
    </aside>
  );
}

function NavRow({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: NavItemSpec;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}): React.ReactElement {
  const Icon = NAV_ICONS[item.icon];
  const inner = (
    <>
      <Icon className={cn('h-4 w-4 shrink-0', active && 'text-primary')} aria-hidden="true" />
      {!collapsed ? <span className="truncate">{item.label}</span> : null}
      {!collapsed && item.badge !== undefined ? (
        <span className="ml-auto rounded-sm border border-border bg-muted px-1.5 font-mono text-2xs text-subtle">
          {item.badge}
        </span>
      ) : null}
    </>
  );

  return (
    <li>
      {item.disabled === true ? (
        <span
          className="flex h-8 items-center gap-2 border-l-2 border-transparent px-3 text-sm text-muted-foreground/60"
          aria-disabled="true"
          title={`${item.label}（P1 支持）`}
        >
          {inner}
        </span>
      ) : (
        <a
          href={item.href}
          onClick={onNavigate}
          aria-current={active ? 'page' : undefined}
          title={collapsed ? item.label : undefined}
          className={cn(
            'flex h-8 items-center gap-2 border-l-2 px-3 text-sm transition-colors duration-150 ease-out',
            active
              ? 'border-primary bg-primary/10 font-medium text-foreground'
              : 'border-transparent text-body hover:bg-muted/70 hover:text-foreground',
          )}
        >
          {inner}
        </a>
      )}
    </li>
  );
}
