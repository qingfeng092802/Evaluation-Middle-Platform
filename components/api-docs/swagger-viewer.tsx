'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { BookOpen } from 'lucide-react';
import type { OpenApiSummary } from '@/lib/api/openapi';
import { Skeleton } from '@/components/ui/skeleton';

const SwaggerUIClient = dynamic(() => import('swagger-ui-react'), {
  ssr: false,
  loading: () => (
    <div className="space-y-3 p-4" aria-label="正在加载 API 文档">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  ),
});

/**
 * OpenAPI 文档交互式渲染器（Dark Console 风格）。
 *
 * 契约数据由 Server Component 从本地 `contracts/openapi.yaml` 直接解析传入，
 * 零外部 CDN/字体请求；所有深/浅色样式覆写统一走 `app/globals.css` 语义 Token。
 */
export function ApiDocsViewer({
  spec,
  summary,
}: {
  readonly spec: Record<string, unknown>;
  readonly summary: OpenApiSummary;
}): React.ReactElement {
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-4">
      <section className="telemetry-top-accent rounded-sm border border-border bg-card px-4 py-3 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-primary/40 bg-primary/10 text-primary">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-semibold text-foreground">{summary.title}</h1>
                <span className="num-mono rounded-sm border border-border bg-muted px-1.5 py-0.5 text-2xs text-subtle">
                  OpenAPI {summary.specVersion}
                </span>
                <span className="num-mono rounded-sm border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-2xs text-primary">
                  v{summary.version}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                基于本地 contracts/openapi.yaml 实时渲染；写接口调试需先通过右上角完成 Key 解锁。
              </p>
            </div>
          </div>

          <dl className="flex flex-wrap items-center gap-4 border-t border-border pt-2 text-xs sm:border-t-0 sm:pt-0">
            <div className="flex items-baseline gap-1.5">
              <dt className="text-muted-foreground">路径</dt>
              <dd className="num-mono font-medium text-foreground">{summary.pathCount}</dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt className="text-muted-foreground">操作</dt>
              <dd className="num-mono font-medium text-foreground">{summary.operationCount}</dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt className="text-muted-foreground">模型</dt>
              <dd className="num-mono font-medium text-foreground">{summary.schemaCount}</dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt className="text-muted-foreground">分组</dt>
              <dd className="num-mono font-medium text-foreground">{summary.tagCount}</dd>
            </div>
          </dl>
        </div>
      </section>

      <div className="eval-swagger overflow-hidden rounded-sm border border-border bg-card shadow-card">
        <SwaggerUIClient
          spec={spec}
          docExpansion="list"
          defaultModelsExpandDepth={1}
          filter={true}
          displayRequestDuration={true}
          tryItOutEnabled={true}
          persistAuthorization={false}
          deepLinking={true}
        />
      </div>
    </div>
  );
}
