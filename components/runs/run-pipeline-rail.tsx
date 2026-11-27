import * as React from 'react';
import type { RunStatus } from '@eval-platform/contracts';
import { cn } from '@/lib/utils';

export interface RunPipelineRailProps {
  readonly status: RunStatus;
  readonly completedCases: number;
  readonly totalCases: number;
  readonly failedCases: number;
  readonly evaluatorCount: number;
}

type StageState = 'done' | 'active' | 'warn' | 'fail' | 'pending';

interface StageItem {
  readonly index: string;
  readonly title: string;
  readonly detail: string;
  readonly state: StageState;
}

const NODE_STYLE: Readonly<Record<StageState, string>> = {
  done: 'border-eval-pass-border bg-eval-pass-bg text-eval-pass',
  active: 'border-eval-running-border bg-eval-running-bg text-eval-running',
  warn: 'border-eval-warn-border bg-eval-warn-bg text-eval-warn',
  fail: 'border-eval-fail-border bg-eval-fail-bg text-eval-fail',
  pending: 'border-border bg-muted text-muted-foreground',
};

const DOT_STYLE: Readonly<Record<StageState, string>> = {
  done: 'bg-eval-pass-mark',
  active: 'bg-eval-running-mark animate-eval-pulse motion-reduce:animate-none',
  warn: 'bg-eval-warn-mark',
  fail: 'bg-eval-fail-mark',
  pending: 'bg-chart-axis',
};

function deriveStages({
  status,
  completedCases,
  totalCases,
  failedCases,
  evaluatorCount,
}: RunPipelineRailProps): readonly StageItem[] {
  if (status === 'PENDING') {
    return [
      { index: '01', title: '队列调度', detail: '等待 Worker 认领', state: 'active' },
      { index: '02', title: '网关推理', detail: `0 / ${String(totalCases)} 条`, state: 'pending' },
      { index: '03', title: '算子评分', detail: `${String(evaluatorCount)} 个算子就绪`, state: 'pending' },
      { index: '04', title: '门禁收口', detail: '等待评测完成', state: 'pending' },
    ];
  }

  if (status === 'RUNNING') {
    const inferDone = totalCases > 0 && completedCases >= totalCases;
    return [
      { index: '01', title: '队列调度', detail: '已锁定执行权', state: 'done' },
      {
        index: '02',
        title: '网关推理',
        detail: `${String(completedCases)} / ${String(totalCases)} 条`,
        state: inferDone ? 'done' : 'active',
      },
      {
        index: '03',
        title: '算子评分',
        detail: `${String(evaluatorCount)} 个算子执行中`,
        state: failedCases > 0 ? 'warn' : 'active',
      },
      { index: '04', title: '门禁收口', detail: '终态后汇总', state: 'pending' },
    ];
  }

  if (status === 'FAILED') {
    return [
      { index: '01', title: '队列调度', detail: '已分配执行', state: 'done' },
      {
        index: '02',
        title: '网关推理',
        detail: `${String(completedCases)} / ${String(totalCases)} 条`,
        state: 'fail',
      },
      { index: '03', title: '算子评分', detail: `失败 ${String(failedCases)} 条`, state: 'fail' },
      { index: '04', title: '门禁收口', detail: '运行已失败', state: 'pending' },
    ];
  }

  if (status === 'CANCELLED') {
    return [
      { index: '01', title: '队列调度', detail: '已分配执行', state: 'done' },
      {
        index: '02',
        title: '网关推理',
        detail: `${String(completedCases)} / ${String(totalCases)} 条`,
        state: completedCases > 0 ? 'warn' : 'pending',
      },
      { index: '03', title: '算子评分', detail: '任务已中止', state: 'pending' },
      { index: '04', title: '门禁收口', detail: '未完成闭环', state: 'pending' },
    ];
  }

  const hasFailures = status === 'PARTIAL_FAILED' || failedCases > 0;
  return [
    { index: '01', title: '队列调度', detail: '调度完成', state: 'done' },
    {
      index: '02',
      title: '网关推理',
      detail: `${String(completedCases)} / ${String(totalCases)} 条`,
      state: 'done',
    },
    {
      index: '03',
      title: '算子评分',
      detail: hasFailures
        ? `${String(evaluatorCount)} 个算子 · 失败 ${String(failedCases)}`
        : `${String(evaluatorCount)} 个算子全部完成`,
      state: hasFailures ? 'warn' : 'done',
    },
    { index: '04', title: '门禁收口', detail: '结果已固化', state: 'done' },
  ];
}

/** `PG-03` 4 阶段执行流水线遥测轨：01 队列调度 -> 02 网关推理 -> 03 算子评分 -> 04 门禁收口。 */
export function RunPipelineRail(props: RunPipelineRailProps): React.ReactElement {
  const stages = deriveStages(props);

  return (
    <section
      aria-label="评测执行流水线"
      className="rounded-md border border-border bg-card px-4 py-3 shadow-card"
    >
      <ol aria-label="评测执行流水线阶段" className="grid grid-cols-1 gap-3 md:grid-cols-4 md:gap-2">
        {stages.map((stage, idx) => {
          const isCurrent = stage.state === 'active';
          return (
            <li
              key={stage.index}
              aria-current={isCurrent ? 'step' : undefined}
              className="flex items-center gap-2"
            >
              <div
                className={cn(
                  'flex min-w-0 flex-1 items-center gap-2.5 rounded-sm border px-2.5 py-2',
                  NODE_STYLE[stage.state],
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn('h-2 w-2 shrink-0 rounded-full', DOT_STYLE[stage.state])}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-medium">
                    <span className="num-mono text-2xs opacity-80">{stage.index}</span>
                    <span className="truncate">{stage.title}</span>
                  </div>
                  <div className="num truncate text-2xs opacity-85">{stage.detail}</div>
                </div>
              </div>
              {idx < stages.length - 1 ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    'hidden h-px w-3 shrink-0 md:block',
                    stage.state === 'done' ? 'bg-eval-pass-mark' : 'bg-border',
                  )}
                />
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
