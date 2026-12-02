'use client';

import { Suspense } from 'react';
import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Wand2 } from 'lucide-react';
import { RunComparisonDiffResponse } from '@eval-platform/contracts';
import type { EvalRun } from '@eval-platform/contracts';
import { AppShellWithTheme } from '@/components/shell/app-shell';
import { CaseDiffSheet } from '@/components/compare/case-diff-sheet';
import { CompareBanner } from '@/components/compare/compare-banner';
import { OptimizePromptDialog } from '@/components/compare/optimize-prompt-dialog';
import { MetricDeltaBadge } from '@/components/ui/metric-delta-badge';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { DivergenceBar } from '@/components/ui/divergence-bar';
import { OperatorRadar } from '@/components/charts/operator-radar';
import { useChartTheme } from '@/components/charts/use-chart-theme';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import type { DataTableColumn } from '@/components/ui/data-table';
import { useApi } from '@/lib/ui/use-api';
import {
  compareBannerView,
  metricDeltaView,
  metricLabel,
  metricValueText,
  operatorBarOption,
  operatorTableRows,
  radarOption,
} from '@/lib/ui/compare';
import { formatDelta, formatScore } from '@/lib/format';
import { runScoreLabel } from '@/lib/ui/runs';

/**
 * `PG-08` · 报告对比（`US-009` / `US-010` 数据面；`SPEC-M3` Batch 3）。
 *
 * 入口：`/runs` 勾选恰好 2 行 → 「对比所选」→ `?baseline=<id>&current=<id>`。
 * 数据源**唯一**：`GET /api/compare/diff`（`RunComparisonDiffResponse` 是
 * `CompareResponse` 的契约级扩展，一次取齐 metrics / cases / operators / summary）。
 *
 * 三态横幅（`BL-2`）：已确认基线 → 绿色氛围；否则契约 banner 原文逐字透传。
 * 硬拒绝（版本不同 / 同 run 自比）由后端 400 返回，`error.message` 即
 * `describeIncomparable()` 原文——本页原样展示，不改写。
 */
const BREADCRUMBS = [{ label: '评测运行', href: '/runs' }, { label: '报告对比' }];

function CompareContent(): React.ReactElement {
  const sp = useSearchParams();
  const baseline = sp.get('baseline');
  const current = sp.get('current');
  const ready = baseline !== null && current !== null && baseline !== '' && current !== '';
  const diff = useApi(
    RunComparisonDiffResponse,
    ready ? `/api/compare/diff?baselineRunId=${String(baseline)}&currentRunId=${String(current)}` : null,
  );
  const [operatorView, setOperatorView] = React.useState<'chart' | 'table'>('chart');
  /** 打开中的 PG-04 抽屉对应的 case_key（null = 关闭）。J/K 按逐条列表顺序循环推进。 */
  const [openDiffKey, setOpenDiffKey] = React.useState<string | null>(null);
  /**
   * Esc 关闭时 openDiffKey 已被重置为 null——用 ref 捕获「最后打开的 key」供焦点归还。
   * Radix 对无 Trigger 的受控 Dialog 默认把焦点归还 content（实测落到 body），
   * 「归还触发元素」（DESIGN §4.3/§6.3）必须由调用方在此手动完成。
   */
  const lastOpenDiffKeyRef = React.useRef<string | null>(null);
  const openDiff = React.useCallback(
    (caseKey: string) => {
      lastOpenDiffKeyRef.current = caseKey;
      setOpenDiffKey(caseKey);
    },
    [],
  );
  const handleCloseAutoFocus = React.useCallback(() => {
    const key = lastOpenDiffKeyRef.current;
    if (key !== null) {
      (document.querySelector(`button[data-case-key="${key}"]`) as HTMLElement | null)?.focus();
    }
  }, []);
  const data = diff.data;

  if (!ready) {
    return (
      <div className="rounded-sm border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
        从评测运行台勾选恰好两次运行，点「对比所选」开始对比。
        <Link href="/runs" className="ml-1 text-foreground underline underline-offset-2">
          去评测运行台
        </Link>
      </div>
    );
  }

  // 有数据先渲染（refreshing 时保留上一帧降透明，不闪骨架——DESIGN §6.1）
  if (data !== null) {
    return (
      <ComparePageBody
        data={data}
        operatorView={operatorView}
        setOperatorView={setOperatorView}
        openDiffKey={openDiffKey}
        setOpenDiffKey={setOpenDiffKey}
        onOpenDiff={openDiff}
        onCloseAutoFocus={handleCloseAutoFocus}
        refreshing={diff.refreshing}
      />
    );
  }

  if (diff.error !== null) {
    // 硬拒绝（400）时 message = describeIncomparable() 原文；404 = 运行不存在。原样展示，不改写。
    return (
      <div className="flex flex-col gap-4">
        <CompareBanner tone="warn" text={diff.error.message} />
        <div className="text-xs text-muted-foreground">
          <Link href="/runs" className="text-foreground underline underline-offset-2">
            返回评测运行台
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-sm border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
      正在加载对比数据…
    </div>
  );
}

function ComparePageBody({
  data,
  operatorView,
  setOperatorView,
  openDiffKey,
  setOpenDiffKey,
  onOpenDiff,
  onCloseAutoFocus,
  refreshing,
}: {
  data: RunComparisonDiffResponse;
  operatorView: 'chart' | 'table';
  setOperatorView: (v: 'chart' | 'table') => void;
  openDiffKey: string | null;
  setOpenDiffKey: (v: string | null | ((prev: string | null) => string | null)) => void;
  onOpenDiff: (caseKey: string) => void;
  onCloseAutoFocus: () => void;
  refreshing: boolean;
}): React.ReactElement {
  const banner = compareBannerView(data.baselineConfirmed, data.banner);
  const theme = useChartTheme();
  const useBarFallback = data.operators.length < 3;
  const chartOptionMemo = React.useMemo(
    () =>
      useBarFallback
        ? operatorBarOption(data.operators, theme)
        : radarOption(data.operators, theme),
    [data.operators, theme, useBarFallback],
  );
  const opRows = React.useMemo(() => operatorTableRows(data.operators), [data.operators]);

  const summary = [
    { label: '可对齐 Case', value: data.summary.comparableCases },
    { label: '退化', value: data.summary.regressedCases },
    { label: '改善', value: data.summary.improvedCases },
    { label: '持平', value: data.summary.unchangedCases },
    { label: '不可比', value: data.summary.notComparableCases },
    { label: '总 Case', value: data.summary.totalCases },
  ];

  const sheetIdx =
    openDiffKey === null ? -1 : data.cases.findIndex((c) => c.caseKey === openDiffKey);
  const sheetRow = sheetIdx === -1 ? null : (data.cases[sheetIdx] ?? null);
  const [optimizeRow, setOptimizeRow] = React.useState<
    RunComparisonDiffResponse['cases'][number] | null
  >(null);

  return (
    <div aria-busy={refreshing} className="mx-auto flex w-full max-w-[1200px] flex-col gap-4">
      <CompareBanner tone={banner.tone} text={banner.text} />

      {/* 黏性双通道对照头（[BASE] 基线 vs [CAND] 当前） */}
      <div
        data-testid="compare-sticky-header"
        className="sticky -top-4 z-20 -mx-4 grid grid-cols-1 gap-3 border-b border-border bg-background px-4 pb-3 pt-4 shadow-card md:grid-cols-2 lg:-mx-6 lg:px-6"
      >
        <RunIdentityCard channel="[BASE]" role="基线" run={data.baselineRun} />
        <RunIdentityCard channel="[CAND]" role="当前" run={data.currentRun} accent />
      </div>

      {/* 对齐摘要（DiffSummary 契约：前端统计卡直接取数，不自行遍历） */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {summary.map((s) => (
          <div
            key={s.label}
            className="rounded-lg border border-border bg-card px-3 py-2 shadow-card"
          >
            <div className="text-2xs uppercase tracking-wider text-subtle">{s.label}</div>
            <div className="num-mono mt-0.5 text-base font-bold tracking-tight text-foreground">
              {s.value}
            </div>
          </div>
        ))}
      </div>

      {/* 汇总对比表：指标 ｜ 基线 ｜ 当前 ｜ 变化 */}
      <section className="flex flex-col gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">汇总对比</h2>
        <DataTable columns={metricColumns} rows={data.metrics} getRowId={(m) => m.metric} refreshing={refreshing} />
      </section>

      {/* 算子对比：图表 / 表格切换（`DESIGN.md` §5.2 红线 3） */}
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-medium text-muted-foreground">算子对比</h2>
            <span className="num-mono rounded-sm border border-border bg-muted px-1.5 py-0.5 text-2xs text-subtle">
              {useBarFallback ? '分组柱图（算子 < 3）' : '双系列雷达'}
            </span>
          </div>
          <SegmentedControl<'chart' | 'table'>
            ariaLabel="算子对比视图切换"
            value={operatorView}
            onChange={setOperatorView}
            options={[
              { value: 'chart', label: '图表' },
              { value: 'table', label: '表格' },
            ]}
          />
        </div>
        {operatorView === 'chart' ? (
          <div className="rounded-lg border border-border bg-card p-4 shadow-card">
            <OperatorRadar
              option={chartOptionMemo}
              {...(useBarFallback && data.operators.length <= 2 ? { className: 'h-[190px]' } : {})}
              ariaLabel="算子得分对比图：基线与当前两系列；数值见表格视图"
            />
          </div>
        ) : (
          <OperatorTable rows={opRows} />
        )}
      </section>

      {/* 逐条对比表（PG-08 区域 3）：case_key ｜ 基线得分 ｜ 当前得分 ｜ 变化 ｜ 查看 Diff */}
      <section className="flex flex-col gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">逐条对比</h2>
        <DataTable
          columns={caseColumns(onOpenDiff, (row) => setOptimizeRow(row))}
          rows={data.cases}
          getRowId={(c) => c.caseKey}
          refreshing={refreshing}
        />
      </section>

      {/* PG-04 双栏 Diff 抽屉 */}
      <CaseDiffSheet
        open={sheetRow !== null}
        onOpenChange={(o) => {
          if (!o) setOpenDiffKey(null);
        }}
        onCloseAutoFocus={onCloseAutoFocus}
        row={sheetRow}
        index={sheetIdx === -1 ? 0 : sheetIdx}
        count={data.cases.length}
        onOptimize={(row) => {
          const found = data.cases.find((c) => c.caseKey === row.caseKey) ?? null;
          setOptimizeRow(found);
        }}
        onNavigate={(delta) =>
          setOpenDiffKey((prev) => {
            if (prev === null || data.cases.length === 0) return prev;
            const at = data.cases.findIndex((c) => c.caseKey === prev);
            const next = ((at === -1 ? 0 : at) + delta + data.cases.length) % data.cases.length;
            return data.cases[next]?.caseKey ?? prev;
          })
        }
      />

      {/* M7 阶段三 · 一键优化 Prompt 左右对比弹窗 */}
      <OptimizePromptDialog
        open={optimizeRow !== null}
        onOpenChange={(o) => {
          if (!o) setOptimizeRow(null);
        }}
        runId={data.currentRun.id}
        targetVersionId={data.currentRun.targetVersionId}
        regressedRow={optimizeRow}
      />
    </div>
  );
}

function RunIdentityCard({
  channel,
  role,
  run,
  accent = false,
}: {
  channel: string;
  role: string;
  run: EvalRun;
  accent?: boolean;
}): React.ReactElement {
  return (
    <div
      className={[
        'rounded-sm border border-border bg-muted/40 px-3 py-2',
        accent ? 'border-l-2 border-l-primary' : 'border-l-2 border-l-chart-baseline',
      ].join(' ')}
    >
      <div className="flex items-center gap-2 text-2xs text-subtle">
        <span className="num-mono rounded-sm border border-border bg-card px-1 py-0.5 text-foreground">
          {channel}
        </span>
        <span>{role}</span>
      </div>
      <div className="mt-1 truncate text-xs font-medium text-foreground" title={run.name}>
        {run.name}
      </div>
      <div className="num-mono text-2xs text-muted-foreground">综合得分 {runScoreLabel(run)}</div>
    </div>
  );
}

/** 汇总对比列：`指标 ｜ 基线 ｜ 当前 ｜ 变化`（`pages-and-flows.md` PG-08 区域 2）。 */
const metricColumns: readonly DataTableColumn<RunComparisonDiffResponse['metrics'][number]>[] = [
  { id: 'metric', header: '指标', cell: (m) => <span className="text-xs">{metricLabel(m)}</span> },
  {
    id: 'baseline',
    header: '基线',
    numeric: true,
    cell: (m) => <span className="num">{metricValueText(m.metric, m.baseline)}</span>,
    sortValue: (m) => m.baseline ?? -1,
  },
  {
    id: 'current',
    header: '当前',
    numeric: true,
    cell: (m) => <span className="num">{metricValueText(m.metric, m.current)}</span>,
    sortValue: (m) => m.current ?? -1,
  },
  {
    id: 'delta',
    header: '变化',
    cell: (m) => {
      const view = metricDeltaView(m);
      if (view.kind === 'text') {
        return <MetricDeltaBadge view={view} />;
      }
      const baseScale = m.baseline !== null && m.baseline !== 0 ? Math.abs(m.baseline) * 0.5 : 0.5;
      const maxAbs = Math.max(baseScale, Math.abs(m.delta ?? 0), 0.1);
      return (
        <div className="inline-flex items-center gap-2">
          <DivergenceBar
            delta={m.delta}
            higherIsBetter={m.higherIsBetter}
            maxAbs={maxAbs}
          />
          <MetricDeltaBadge view={view} />
        </div>
      );
    },
  },
];

/** 算子对比表格视图（雷达的孪生，红线 3）。 */
function OperatorTable({ rows }: { rows: ReturnType<typeof operatorTableRows> }): React.ReactElement {
  const columns: readonly DataTableColumn<ReturnType<typeof operatorTableRows>[number]>[] = [
    { id: 'key', header: '算子', cell: (r) => <span className="text-xs">{r.evaluatorKey}</span> },
    { id: 'baseline', header: '基线', numeric: true, cell: (r) => <span className="num">{r.baselineText}</span> },
    { id: 'current', header: '当前', numeric: true, cell: (r) => <span className="num">{r.currentText}</span> },
    { id: 'delta', header: '变化', numeric: true, cell: (r) => <span className="num">{r.deltaText}</span> },
    { id: 'verdict', header: '判定', cell: (r) => <span className="text-xs">{r.verdict}</span> },
  ];
  return <DataTable columns={columns} rows={rows} getRowId={(r) => r.evaluatorKey} />;
}

/** 逐条对比列（`pages-and-flows.md` PG-08 区域 3；「查看 Diff」点亮 PG-04 双栏抽屉）。 */
function caseColumns(
  onOpenDiff: (caseKey: string) => void,
  onOptimize: (row: RunComparisonDiffResponse['cases'][number]) => void,
): readonly DataTableColumn<RunComparisonDiffResponse['cases'][number]>[] {
  return [
    { id: 'caseKey', header: 'case_key', cell: (c) => <span className="num text-xs">{c.caseKey}</span> },
    {
      id: 'baselineScore',
      header: '基线得分',
      numeric: true,
      cell: (c) => <span className="num">{c.baselineScore === null ? '不可比' : formatScore(c.baselineScore)}</span>,
      sortValue: (c) => c.baselineScore ?? -1,
    },
    {
      id: 'currentScore',
      header: '当前得分',
      numeric: true,
      cell: (c) => <span className="num">{c.currentScore === null ? '不可比' : formatScore(c.currentScore)}</span>,
      sortValue: (c) => c.currentScore ?? -1,
    },
    {
      id: 'delta',
      header: '变化',
      cell: (c) =>
        c.delta === null ? (
          <span className="text-xs text-muted-foreground">不可比</span>
        ) : (
          <div className="inline-flex items-center gap-2">
            <DivergenceBar delta={c.delta} maxAbs={0.5} />
            <span className="num">{formatDelta(c.delta)}</span>
          </div>
        ),
    },
    {
      id: 'openDiff',
      header: '操作',
      cell: (c) => (
        <div className="inline-flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            data-case-key={c.caseKey}
            aria-label={`查看 Diff：${c.caseKey}`}
            onClick={() => onOpenDiff(c.caseKey)}
          >
            查看 Diff
          </Button>
          {c.verdict === 'REGRESSED' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-optimize-case-key={c.caseKey}
              aria-label={`一键优化：${c.caseKey}`}
              title="基于该退化样本一键优化 Prompt"
              className="border-primary/40 text-primary hover:bg-primary/10"
              onClick={() => onOptimize(c)}
            >
              <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
              一键优化
            </Button>
          ) : null}
        </div>
      ),
    },
  ];
}

export default function RunsComparePage(): React.ReactElement {
  return (
    <AppShellWithTheme breadcrumbs={BREADCRUMBS}>
      <Suspense fallback={null}>
        <CompareContent />
      </Suspense>
    </AppShellWithTheme>
  );
}
