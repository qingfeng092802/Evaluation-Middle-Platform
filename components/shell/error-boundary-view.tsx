'use client';

import * as React from 'react';
import { AlertTriangle, ArrowLeft, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface FrontendErrorReportPayload {
  readonly message: string;
  readonly stack?: string | null;
  readonly componentStack?: string | null;
  readonly pathname?: string;
  readonly digest?: string | null;
}

/** 静默上报前端运行时异常至后端安全入库（失败绝不抛出二次异常）。 */
export function reportFrontendError(payload: FrontendErrorReportPayload): void {
  const pathname =
    payload.pathname ??
    (typeof window !== 'undefined' ? window.location.pathname || '/' : '/');

  const safeBody = {
    message: payload.message.trim() === '' ? 'Unknown client runtime error' : payload.message.slice(0, 2000),
    ...(payload.stack === undefined ? {} : { stack: payload.stack?.slice(0, 8000) ?? null }),
    ...(payload.componentStack === undefined
      ? {}
      : { componentStack: payload.componentStack?.slice(0, 4000) ?? null }),
    pathname: pathname.slice(0, 512),
    ...(payload.digest === undefined ? {} : { digest: payload.digest?.slice(0, 128) ?? null }),
  };

  void fetch('/api/telemetry/errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(safeBody),
  }).catch(() => undefined);
}

/**
 * Dark Console 全局异常降级界面。
 *
 * 严格遵循安全边界：绝不向终端用户展示原始报错原文、堆栈或内部系统信息，
 * 仅展示可读提示语、可选摘要编号以及恢复动作按钮。
 */
export function ErrorFallbackView({
  digest,
  onReset,
}: {
  readonly digest?: string | undefined;
  readonly onReset?: (() => void) | undefined;
}): React.ReactElement {
  function handleRefresh(): void {
    if (onReset !== undefined) {
      onReset();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-background bg-telemetry-grid p-4">
      <div className="telemetry-top-accent w-full max-w-md rounded-md border border-border bg-card p-6 shadow-overlay">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-eval-fail-border bg-eval-fail-bg text-eval-fail">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold text-foreground">控制台视图暂时中断</h1>
              <span className="num-mono rounded-sm border border-eval-fail-border bg-eval-fail-bg px-1.5 py-0.5 text-2xs text-eval-fail">
                ERROR
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              当前页面发生意外渲染异常。系统已将脱敏诊断信息自动记录至后端日志，不会暴露内部细节。请刷新当前页面或返回评测运行台继续操作。
            </p>
            {digest !== undefined && digest !== '' ? (
              <div className="mt-3 rounded-sm border border-border bg-muted/50 px-2.5 py-1.5 text-2xs text-subtle">
                <span>异常编号：</span>
                <span className="num-mono text-foreground">{digest}</span>
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          <Button asChild variant="outline" size="sm">
            <a href="/runs">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              返回评测运行台
            </a>
          </Button>
          <Button type="button" size="sm" onClick={handleRefresh}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            刷新页面
          </Button>
        </div>
      </div>
    </div>
  );
}
