'use client';

import * as React from 'react';
import Link from 'next/link';
import type { EvalRun } from '@eval-platform/contracts';
import type { DataTableColumn } from '@/components/ui/data-table';
import { StatusBadge } from '@/components/ui/status-badge';
import { ScoreBar } from '@/components/ui/score-bar';
import { GateBadge } from '@/components/runs/gate-badge';
import { formatTimestamp } from '@/lib/format';
import { runCostLabel, runDurationLabel, runScoreLabel } from '@/lib/ui/runs';

/**
 * `PG-01` 列表列定义（`SPEC-M1` `[FE-03]` 交付物 1）。
 *
 * ## 为什么从页面里抽出来
 *
 * 列定义是**产品口径**，不是布局：列序、列名、哪一列是数字列、门禁列显示什么，
 * 每一条都对应 SPEC 的一行原文。写在页面组件的 `useMemo` 里，就只能靠人眼验收；
 * 抽成模块后可以被 `tests/runs-render-parity.spec.ts` 用**真实 `<DataTable>` 渲染**
 * 后逐字断言 —— 包括「有人按状态推出准出」这种最危险、也最不容易被发现的走样。
 *
 * ## 列序
 *
 * `评测名称 ｜ 状态 ｜ 综合得分 ｜ 耗时 ｜ Token 成本 ｜ 发起人 ｜ 发起时间 ｜ 准出门禁 ｜ 操作`
 *
 * 前八列的顺序逐字取自 `[FE-03]` 交付物 1；「准出门禁」插在「发起时间」之后、
 * 「操作」之前，位于行尾操作区之前（`SPEC-M1` §6.5 `T-2` 裁定该列必须存在且可见）。
 *
 * 页面**不在**列表里放裸「Token」列：交付物清单里只有「Token 成本」，
 * 多一列就是偏离；Token 总数在 `PG-03` 详情页的指标卡里。
 */
export const runsTableColumns: readonly DataTableColumn<EvalRun>[] = [
  {
    id: 'name',
    header: '评测名称',
    cell: (r) => (
      <div className="min-w-0 max-w-[20rem]">
        <div className="truncate font-medium text-foreground" title={r.name}>
          {r.name}
        </div>
        <div
          className="truncate text-2xs text-subtle"
          title={`${r.datasetLabel} · ${r.targetLabel}`}
        >
          {r.datasetLabel} · {r.targetLabel}
        </div>
      </div>
    ),
    sortValue: (r) => r.name,
  },
  {
    id: 'status',
    header: '状态',
    headerClassName: 'w-px',
    cellClassName: 'w-px',
    cell: (r) => <StatusBadge status={r.status} />,
    sortValue: (r) => r.status,
  },
  {
    id: 'score',
    header: '综合得分',
    numeric: true,
    headerClassName: 'w-px',
    cellClassName: 'w-px',
    cell: (r) => {
      const val = r.status === 'FAILED' ? null : r.metrics.scoreOverall;
      const tone =
        val === null ? 'primary' : val >= 0.8 ? 'pass' : val >= 0.6 ? 'warn' : 'fail';
      return (
        <div className="inline-flex items-center justify-end gap-2">
          <ScoreBar value={val} tone={tone} />
          <span className="num">{runScoreLabel(r)}</span>
        </div>
      );
    },
    sortValue: (r) => r.metrics.scoreOverall,
  },
  {
    id: 'duration',
    header: '耗时',
    numeric: true,
    headerClassName: 'w-px',
    cellClassName: 'w-px',
    cell: (r) => runDurationLabel(r),
    sortValue: (r) =>
      r.startedAt === null || r.finishedAt === null
        ? null
        : Date.parse(r.finishedAt) - Date.parse(r.startedAt),
  },
  {
    id: 'cost',
    header: 'Token 成本',
    numeric: true,
    headerClassName: 'w-px',
    cellClassName: 'w-px',
    cell: (r) => runCostLabel(r),
    sortValue: (r) => r.metrics.costTotal,
  },
  {
    id: 'createdBy',
    header: '发起人',
    headerClassName: 'w-px',
    cellClassName: 'w-px',
    cell: (r) => <span className="text-body">{r.createdBy}</span>,
    sortValue: (r) => r.createdBy,
  },
  {
    id: 'createdAt',
    header: '发起时间',
    numeric: true,
    headerClassName: 'w-px',
    cellClassName: 'w-px',
    cell: (r) => <span className="num-mono text-subtle">{formatTimestamp(r.createdAt)}</span>,
    sortValue: (r) => r.createdAt,
  },
  {
    id: 'gate',
    header: '准出门禁',
    headerClassName: 'w-px',
    cellClassName: 'w-px',
    cell: () => <GateBadge />,
  },
  {
    id: 'actions',
    header: '操作',
    headerClassName: 'w-px',
    cellClassName: 'w-px',
    cell: (r) => (
      <Link
        href={`/runs/${r.id}`}
        className="text-primary underline-offset-4 hover:underline"
        onClick={(e) => e.stopPropagation()}
      >
        查看报告
      </Link>
    ),
    srOnlyHeader: '（打开该次运行的报告）',
  },
];
