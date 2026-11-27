'use client';

import * as React from 'react';
import type { EvalRun } from '@eval-platform/contracts';
import { formatCost, formatScore, formatTokens } from '@/lib/format';
import { ScoreBar } from '@/components/ui/score-bar';
import { Skeleton } from '@/components/ui/skeleton';

export interface RunTelemetryStripProps {
  readonly runs: readonly EvalRun[];
  readonly loading?: boolean;
}

/**
 * `PG-01` 顶部 4 格遥测指挥摘要条（R-3）。
 *
 * 数据红线：100% 由页面既有 `runs` 响应本页条目派生，
 * 不新增聚合接口、不编造跨页总数、不含装饰图或 count-up 动效。
 */
export function RunTelemetryStrip({
  runs,
  loading = false,
}: RunTelemetryStripProps): React.ReactElement {
  if (loading) {
    return (
      <section
        role="region"
        aria-label="运行遥测摘要"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[96px] w-full rounded-lg border border-border" />
        ))}
      </section>
    );
  }

  let runningCount = 0;
  let pendingCount = 0;
  let completedCount = 0;
  let abnormalCount = 0;
  let scoreSum = 0;
  let scoreCount = 0;
  let costSum = 0;
  let tokensSum = 0;

  for (const r of runs) {
    if (r.status === 'RUNNING') runningCount += 1;
    else if (r.status === 'PENDING') pendingCount += 1;
    else if (r.status === 'COMPLETED') completedCount += 1;
    else abnormalCount += 1;

    if (r.status !== 'FAILED' && r.metrics.scoreOverall !== null) {
      scoreSum += r.metrics.scoreOverall;
      scoreCount += 1;
    }
    costSum += r.metrics.costTotal;
    tokensSum += r.metrics.tokensInTotal + r.metrics.tokensOutTotal;
  }

  const avgScore = scoreCount > 0 ? scoreSum / scoreCount : null;
  const activeCount = runningCount + pendingCount;
  const scoreTone =
    avgScore === null
      ? 'primary'
      : avgScore >= 0.8
        ? 'pass'
        : avgScore >= 0.6
          ? 'warn'
          : 'fail';

  return (
    <section
      role="region"
      aria-label="运行遥测摘要"
      className="grid grid-cols-2 gap-3 lg:grid-cols-4"
    >
      <div className="flex flex-col rounded-lg border border-border bg-card px-3.5 py-2.5 shadow-card">
        <div className="flex items-center justify-between text-2xs uppercase tracking-wider text-subtle">
          <span>本页运行批次</span>
          <span className="num-mono">#01</span>
        </div>
        <div className="num-mono mt-1.5 text-2xl font-bold leading-tight tracking-tight text-foreground">
          {runs.length}
        </div>
        <div className="num mt-2 min-h-[20px] truncate text-2xs text-muted-foreground">
          完成 {completedCount} / 异常 {abnormalCount}
        </div>
      </div>

      <div className="telemetry-top-accent flex flex-col rounded-lg border border-border bg-card px-3.5 py-2.5 shadow-card">
        <div className="flex items-center justify-between text-2xs uppercase tracking-wider text-subtle">
          <span>本页平均得分</span>
          <span className="num-mono">#02</span>
        </div>
        <div className="num-mono mt-1.5 text-2xl font-bold leading-tight tracking-tight text-foreground">
          {avgScore === null ? '—' : formatScore(avgScore)}
        </div>
        <div className="mt-2 flex min-h-[20px] items-center justify-between gap-2">
          <ScoreBar value={avgScore} tone={scoreTone} />
          <span className="num truncate text-2xs text-muted-foreground">
            {scoreCount > 0 ? `${String(scoreCount)} 条有效` : '暂无评分'}
          </span>
        </div>
      </div>

      <div
        className={[
          'flex flex-col rounded-lg border border-border bg-card px-3.5 py-2.5 shadow-card',
          runningCount > 0 ? 'border-t-2 border-t-eval-running-mark' : '',
        ]
          .join(' ')
          .trim()}
      >
        <div className="flex items-center justify-between text-2xs uppercase tracking-wider text-subtle">
          <span>实时执行通道</span>
          <span className="num-mono">#03</span>
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <span
            aria-hidden="true"
            className={
              runningCount > 0
                ? 'h-2 w-2 shrink-0 rounded-full bg-eval-running-mark shadow-accent animate-eval-pulse motion-reduce:animate-none'
                : activeCount > 0
                  ? 'h-2 w-2 shrink-0 rounded-full bg-eval-warn-mark'
                  : 'h-2 w-2 shrink-0 rounded-full bg-chart-axis'
            }
          />
          <span className="num-mono text-2xl font-bold leading-tight tracking-tight text-foreground">
            {activeCount}
          </span>
        </div>
        <div className="num mt-2 min-h-[20px] truncate text-2xs text-muted-foreground">
          运行中 {runningCount} / 待调度 {pendingCount}
        </div>
      </div>

      <div className="flex flex-col rounded-lg border border-border bg-card px-3.5 py-2.5 shadow-card">
        <div className="flex items-center justify-between text-2xs uppercase tracking-wider text-subtle">
          <span>本页 Token 成本</span>
          <span className="num-mono">#04</span>
        </div>
        <div className="num-mono mt-1.5 text-2xl font-bold leading-tight tracking-tight text-foreground">
          {formatCost(costSum, 'total')}
        </div>
        <div className="num mt-2 min-h-[20px] truncate text-2xs text-muted-foreground">
          {formatTokens(tokensSum)} tok
        </div>
      </div>
    </section>
  );
}
