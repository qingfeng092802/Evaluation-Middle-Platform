'use client';

import * as React from 'react';
import type { AgentTraceStep } from '@eval-platform/contracts';

function formatTracePayload(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch (err) {
    return String(err instanceof Error ? value : String(value));
  }
}

/** 精简内联 SVG：路线轨迹图标（PG-03 表格与摘要栏共用）。 */
function RouteSvg({ className }: { readonly className?: string }): React.ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? 'h-4 w-4'}
      aria-hidden="true"
    >
      <circle cx="6" cy="19" r="3" />
      <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
      <circle cx="18" cy="5" r="3" />
    </svg>
  );
}

/** 精简内联 SVG：成功节点对勾图标。 */
function CheckSvg({ className }: { readonly className?: string }): React.ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? 'h-3.5 w-3.5'}
      aria-hidden="true"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/** 精简内联 SVG：失败节点叉号图标。 */
function ErrorSvg({ className }: { readonly className?: string }): React.ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? 'h-3.5 w-3.5'}
      aria-hidden="true"
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

/** 精简内联 SVG：思考链同心节点圆点。 */
function ThoughtNodeSvg({ className }: { readonly className?: string }): React.ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      className={className ?? 'h-3.5 w-3.5'}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8" strokeDasharray="3 2" />
      <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * `PG-03` 明细表末尾「轨迹」列图标：
 * - 无轨迹：显示 `—`
 * - 轨迹包含失败 Tool Call：红色路线 SVG
 * - 轨迹全正常：灰色路线 SVG
 */
export function TraceRouteIndicator({
  trace,
}: {
  readonly trace: readonly AgentTraceStep[] | null | undefined;
}): React.ReactElement {
  if (!trace || trace.length === 0) {
    return <span className="num text-muted-foreground">—</span>;
  }

  const hasToolError = trace.some(
    (step) => step.type === 'tool_call' && step.status === 'error',
  );
  const toolCount = trace.filter((step) => step.type === 'tool_call').length;

  return (
    <span
      className={
        hasToolError
          ? 'inline-flex items-center justify-center rounded-sm border border-eval-fail-border bg-eval-fail-bg p-1 text-eval-fail transition-transform duration-150 hover:scale-105'
          : 'inline-flex items-center justify-center rounded-sm border border-border bg-muted/50 p-1 text-muted-foreground transition-colors duration-150 hover:text-foreground'
      }
      title={
        hasToolError
          ? `共 ${String(trace.length)} 步（${String(toolCount)} 次工具调用，含失败调用）`
          : `共 ${String(trace.length)} 步（${String(toolCount)} 次工具调用，全部正常）`
      }
      aria-label={hasToolError ? '执行轨迹含失败工具调用' : '执行轨迹正常'}
    >
      <RouteSvg className="h-3.5 w-3.5" />
    </span>
  );
}

/**
 * `PG-04` 抽屉 · 纯 SVG + CSS Token 构建的 Agent 执行轨迹时间轴（Dark Console 风格）。
 */
export function TraceTimeline({
  trace,
}: {
  readonly trace: readonly AgentTraceStep[] | null | undefined;
}): React.ReactElement {
  if (!trace || trace.length === 0) {
    return <p className="text-xs text-muted-foreground">暂无 Agent 执行轨迹。</p>;
  }

  const toolSteps = trace.filter((s) => s.type === 'tool_call');
  const errorCount = trace.filter((s) => s.status === 'error').length;
  const totalLatencyMs = trace.reduce((acc, s) => acc + (s.latencyMs ?? 0), 0);

  return (
    <div
      data-testid="trace-timeline"
      className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-3 shadow-card"
    >
      {/* 顶部摘要条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2 text-2xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <RouteSvg className="h-3.5 w-3.5 text-primary" />
          共 <span className="num">{trace.length}</span> 步 ·{' '}
          <span className="num">{toolSteps.length}</span> 次工具调用
        </span>
        <div className="flex items-center gap-3">
          {errorCount > 0 ? (
            <span className="inline-flex items-center gap-1 text-eval-fail">
              <ErrorSvg className="h-3 w-3" />
              异常 <span className="num">{errorCount}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-eval-pass">
              <CheckSvg className="h-3 w-3" />
              全链路正常
            </span>
          )}
          {totalLatencyMs > 0 ? (
            <span className="num text-subtle">累计 {totalLatencyMs} ms</span>
          ) : null}
        </div>
      </div>

      {/* 垂直 SVG 时间轴 */}
      <ol className="flex flex-col">
        {trace.map((step, idx) => {
          const isLast = idx === trace.length - 1;
          const isError = step.status === 'error';
          const isThought = step.type === 'thought';

          return (
            <li
              key={`${String(idx)}-${step.type}`}
              className="group relative flex items-stretch gap-3"
            >
              {/* 左列：SVG 节点圆点 + SVG 纵向连线 */}
              <div className="flex w-6 shrink-0 flex-col items-center">
                <span
                  className={[
                    'relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-transform duration-200 group-hover:scale-105',
                    isError
                      ? 'border-eval-fail-border bg-eval-fail-bg text-eval-fail shadow-card'
                      : isThought
                        ? 'border-border bg-card text-primary shadow-card'
                        : 'border-eval-pass-border bg-eval-pass-bg text-eval-pass shadow-card',
                  ].join(' ')}
                >
                  {isError ? (
                    <ErrorSvg className="h-3.5 w-3.5" />
                  ) : isThought ? (
                    <ThoughtNodeSvg className="h-3.5 w-3.5" />
                  ) : (
                    <CheckSvg className="h-3.5 w-3.5" />
                  )}
                </span>
                {isLast ? null : (
                  <svg
                    width="2"
                    className={
                      isError
                        ? 'my-1 min-h-[18px] w-[2px] flex-1 text-eval-fail/40'
                        : 'my-1 min-h-[18px] w-[2px] flex-1 text-border'
                    }
                    aria-hidden="true"
                  >
                    <line
                      x1="1"
                      y1="0"
                      x2="1"
                      y2="100%"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeDasharray={isThought ? '3 3' : undefined}
                    />
                  </svg>
                )}
              </div>

              {/* 右列：步骤明细卡片 */}
              <div
                className={[
                  'mb-3 min-w-0 flex-1 rounded-md border px-3 py-2 shadow-card transition-colors duration-150',
                  isLast ? 'mb-0' : '',
                  isError
                    ? 'border-eval-fail-border bg-eval-fail-bg/40'
                    : 'border-border bg-card hover:border-input',
                ]
                  .join(' ')
                  .trim()}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="num-mono rounded-sm border border-border bg-muted px-1.5 py-0.5 text-2xs uppercase tracking-wider text-subtle">
                      {isThought ? 'Thought' : 'Tool Call'}
                    </span>
                    {step.type === 'tool_call' ? (
                      <span className="num-mono truncate text-xs font-semibold text-foreground">
                        {step.toolName}
                      </span>
                    ) : (
                      <span className="text-2xs text-muted-foreground">步骤 #{idx + 1}</span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2 text-2xs">
                    {step.latencyMs !== undefined ? (
                      <span className="num text-subtle">{step.latencyMs} ms</span>
                    ) : null}
                    <span
                      className={
                        isError
                          ? 'inline-flex items-center gap-1 font-medium text-eval-fail'
                          : 'inline-flex items-center gap-1 font-medium text-eval-pass'
                      }
                    >
                      {isError ? (
                        <>
                          <ErrorSvg className="h-3 w-3" /> 失败
                        </>
                      ) : (
                        <>
                          <CheckSvg className="h-3 w-3" /> 成功
                        </>
                      )}
                    </span>
                  </div>
                </div>

                {step.type === 'thought' ? (
                  <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-body">
                    {step.content}
                  </p>
                ) : (
                  <div className="mt-2 flex flex-col gap-1.5">
                    {step.input !== undefined ? (
                      <div className="flex flex-col gap-0.5">
                        <span className="num-mono text-2xs text-muted-foreground">Input</span>
                        <pre className="num-mono max-h-[120px] overflow-auto whitespace-pre-wrap break-all rounded-sm border border-border bg-muted/60 px-2 py-1 text-2xs text-foreground">
                          {formatTracePayload(step.input)}
                        </pre>
                      </div>
                    ) : null}
                    {step.output !== undefined ? (
                      <div className="flex flex-col gap-0.5">
                        <span className="num-mono text-2xs text-muted-foreground">Output</span>
                        <pre className="num-mono max-h-[120px] overflow-auto whitespace-pre-wrap break-all rounded-sm border border-border bg-muted/60 px-2 py-1 text-2xs text-foreground">
                          {formatTracePayload(step.output)}
                        </pre>
                      </div>
                    ) : null}
                    {step.error !== undefined ? (
                      <div className="flex flex-col gap-0.5">
                        <span className="num-mono text-2xs text-eval-fail">Error</span>
                        <p className="num-mono whitespace-pre-wrap break-all rounded-sm border border-eval-fail-border bg-eval-fail-bg px-2 py-1 text-2xs text-eval-fail">
                          {step.error}
                        </p>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
