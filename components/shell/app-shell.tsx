'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpen } from 'lucide-react';
import { Sidebar } from './sidebar';
import { Topbar } from './topbar';
import { ThemeToggle } from './theme-toggle';
import { AuthUnlock } from './auth-unlock';
import { NAV_SECTIONS, resolveActiveNav } from '@/lib/ui/nav';
import { cn } from '@/lib/utils';

/**
 * 工作台外壳。
 *
 * 布局硬约束（`DESIGN.md` §1.2）：侧栏固定宽度 + 顶部栏 48px + 内容区 24px 内边距。
 * 折叠状态存在组件内：M1 不引入全局状态库，一个布尔值不值得建 store。
 *
 * 导航结构从 `lib/ui/nav.ts` 取（那处被单测锁死为 4 个分区），
 * 本文件只做渲染，不参与「有哪些分区」的决策。
 */
export function AppShell({
  breadcrumbs,
  actions,
  mobileDrawerFooter,
  children,
}: {
  breadcrumbs: readonly { label: string; href?: string }[];
  actions?: React.ReactNode;
  mobileDrawerFooter?: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const activeHref = resolveActiveNav(pathname);

  React.useEffect(() => {
    if (!mobileNavOpen) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileNavOpen]);

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <div className="hidden h-full shrink-0 lg:flex">
        <Sidebar
          sections={NAV_SECTIONS}
          {...(activeHref === undefined ? {} : { activeHref })}
          collapsed={collapsed}
          onToggleCollapsed={() => setCollapsed((v) => !v)}
        />
      </div>
      {mobileNavOpen ? (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="主导航菜单"
        >
          <button
            type="button"
            aria-label="关闭导航"
            className="fixed inset-0 bg-backdrop/65 backdrop-blur-sm"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="glass-surface relative z-10 flex h-full w-sidebar flex-col border-r shadow-overlay">
            <Sidebar
              sections={NAV_SECTIONS}
              {...(activeHref === undefined ? {} : { activeHref })}
              collapsed={false}
              onNavigate={() => setMobileNavOpen(false)}
              className="min-h-0 flex-1 border-r-0 bg-transparent"
            />
            {mobileDrawerFooter !== undefined ? (
              <div className="shrink-0 border-t border-border p-3">{mobileDrawerFooter}</div>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          breadcrumbs={breadcrumbs}
          actions={actions}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />
        <main className="min-h-0 flex-1 overflow-y-auto bg-telemetry-grid scroll-pt-sticky px-4 py-4 lg:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}

/**
 * 顶栏 API 文档快捷入口（挂于全局工具区，不改变侧栏 4 分区结构）。
 */
function ApiDocsHeaderLink({ active }: { readonly active: boolean }): React.ReactElement {
  return (
    <Link
      href="/api-docs"
      aria-current={active ? 'page' : undefined}
      title="OpenAPI 接口文档"
      className={cn(
        'inline-flex min-h-tap h-7 shrink-0 items-center gap-1.5 rounded-sm border px-2 text-xs transition-colors duration-150 ease-out',
        active
          ? 'border-primary/60 bg-primary/10 font-medium text-foreground'
          : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>API 文档</span>
    </Link>
  );
}

/**
 * 带主题切换按钮的外壳。
 *
 * 单独一个组件而不是把 `ThemeToggle` 塞进 `AppShell` 的 `actions`：
 * `actions` 是**页面级**快捷操作（「发起评测」「去配置」），主题切换是全局偏好，
 * 两者混在一个插槽里会挤掉真正的页面动作。
 * 角色切换同理（MVP 裁定 1）：它是全局会话偏好，与 ThemeToggle 并列挂在
 * 页面 actions 之外。
 */
export function AppShellWithTheme(props: {
  breadcrumbs: readonly { label: string; href?: string }[];
  actions?: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  const pathname = usePathname();
  const isApiDocs = pathname?.startsWith('/api-docs') === true;

  return (
    <AppShell
      breadcrumbs={props.breadcrumbs}
      actions={
        <>
          {props.actions}
          {props.actions !== undefined && props.actions !== null ? (
            <span className="hidden h-4 w-px bg-border sm:block" aria-hidden="true" />
          ) : null}
          <ApiDocsHeaderLink active={isApiDocs} />
          <div className="hidden shrink-0 items-center md:flex">
            <AuthUnlock />
          </div>
          <ThemeToggle />
        </>
      }
      mobileDrawerFooter={
        <div className="flex flex-col gap-2">
          <ApiDocsHeaderLink active={isApiDocs} />
          <AuthUnlock />
        </div>
      }
    >
      {props.children}
    </AppShell>
  );
}
