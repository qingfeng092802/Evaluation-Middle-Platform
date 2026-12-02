'use client';

import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Check, Copy, Sparkles, Wand2, X } from 'lucide-react';
import {
  CaseDetailResponse,
  OptimizePromptResponse,
  TargetVersion,
} from '@eval-platform/contracts';
import type {
  CaseDiffRow,
  OptimizePromptResponse as OptimizePromptResponseType,
} from '@eval-platform/contracts';
import { Button } from '@/components/ui/button';
import { Label, Textarea } from '@/components/ui/input';
import { apiGet, apiPost } from '@/lib/ui/client';
import { cn } from '@/lib/utils';

export interface OptimizePromptDialogPanelProps {
  readonly caseKey: string;
  readonly originalPrompt: string;
  readonly onOriginalPromptChange: (next: string) => void;
  readonly needsManualPrompt: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly copied: boolean;
  readonly result: OptimizePromptResponseType | null;
  readonly onSubmit: () => void;
  readonly onCopy: () => void;
  readonly onClose?: (() => void) | undefined;
}

/**
 * APO 一键优化对比面板（供弹窗内渲染，亦可直接无 Portal SSR 单测）。
 *
 * 严格使用 `lucide-react` SVG 图标与语义 Token：左侧原 Prompt 只读置灰，
 * 右侧新 Prompt 高亮展示，下方呈结构化退化原因分析及 Token 消耗。
 */
export function OptimizePromptDialogPanel({
  caseKey,
  originalPrompt,
  onOriginalPromptChange,
  needsManualPrompt,
  loading,
  error,
  copied,
  result,
  onSubmit,
  onCopy,
  onClose,
}: OptimizePromptDialogPanelProps): React.ReactElement {
  return (
    <div className="flex max-h-[88vh] flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <Wand2 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="truncate text-sm font-semibold text-foreground">
            AI 一键优化 Prompt
          </h2>
          <span className="num-mono rounded-sm border border-border bg-muted px-1.5 py-0.5 text-2xs text-subtle">
            {caseKey}
          </span>
        </div>
        {onClose === undefined ? null : (
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭优化弹窗"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        {needsManualPrompt && result === null ? (
          <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">
              当前目标为外部 T2 HTTP 服务，平台未存储内置 Prompt 模板。请粘贴待测系统使用的原始
              Prompt，然后发起分析优化。
            </p>
            <Label htmlFor="apo-manual-original-prompt">原始 Prompt 模板</Label>
            <Textarea
              id="apo-manual-original-prompt"
              value={originalPrompt}
              onChange={(e) => onOriginalPromptChange(e.target.value)}
              placeholder="输入当前系统使用的 Prompt 模板（如：请根据 {{input}} 回答…）"
              className="num-mono min-h-[110px] text-xs"
            />
            <div className="flex justify-end pt-1">
              <Button
                type="button"
                size="sm"
                disabled={loading || originalPrompt.trim() === ''}
                onClick={onSubmit}
              >
                <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                {loading ? '正在分析优化…' : '开始优化'}
              </Button>
            </div>
          </div>
        ) : null}

        {loading && result === null ? (
          <div
            data-testid="apo-loading"
            className="flex items-center gap-2.5 rounded-md border border-border bg-muted/40 px-4 py-6 text-xs text-muted-foreground"
          >
            <Sparkles className="h-4 w-4 animate-pulse text-primary" aria-hidden="true" />
            <span>正在调用大模型诊断退化样本并生成优化 Prompt…</span>
          </div>
        ) : null}

        {error !== null ? (
          <div className="rounded-md border border-eval-fail-border bg-eval-fail-bg px-3 py-2 text-xs text-eval-fail">
            {error}
          </div>
        ) : null}

        {result !== null ? (
          <>
            {/* 左右对照区：左侧原 Prompt 只读置灰，右侧优化 Prompt 高亮 */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-testid="apo-prompt-diff">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-2xs text-muted-foreground">
                  <span className="num-mono rounded-sm border border-border bg-muted px-1.5 py-0.5 text-subtle">
                    ORIGINAL
                  </span>
                  <span>原 Prompt（只读）</span>
                </div>
                <Textarea
                  readOnly
                  aria-label="原 Prompt"
                  value={result.originalPrompt}
                  className="num-mono min-h-[180px] resize-none border-border bg-muted/60 text-xs text-muted-foreground"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-2xs text-muted-foreground">
                  <span className="num-mono rounded-sm border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-primary">
                    OPTIMIZED
                  </span>
                  <span className="font-medium text-foreground">优化后 Prompt</span>
                </div>
                <Textarea
                  readOnly
                  aria-label="优化后 Prompt"
                  value={result.optimizedPrompt}
                  className="num-mono min-h-[180px] resize-none border-primary/50 bg-primary/5 text-xs text-foreground"
                />
              </div>
            </div>

            {/* 下方结构化分析区 */}
            <div
              data-testid="apo-analysis-card"
              className="flex flex-col gap-2 rounded-md border border-border bg-muted/30 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  大模型优化分析
                </span>
                <span className="num-mono text-2xs text-muted-foreground">
                  {result.modelId} · {result.tokensIn} in / {result.tokensOut} out
                </span>
              </div>

              <p className="text-xs font-medium text-foreground">{result.analysis.summary}</p>
              <p className="text-2xs text-muted-foreground">
                <span className="font-medium text-subtle">退化根因：</span>
                {result.analysis.rootCause}
              </p>
              <ul className="flex flex-col gap-1 pl-1">
                {result.analysis.changes.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-1.5 text-2xs text-body">
                    <Check className="mt-0.5 h-3 w-3 shrink-0 text-eval-pass" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">
        {onClose === undefined ? null : (
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            关闭
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          disabled={result === null}
          data-testid="apo-copy-button"
          onClick={onCopy}
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5" aria-hidden="true" /> 已复制新 Prompt
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" /> 复制新 Prompt
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

export interface OptimizePromptDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly runId: string;
  readonly targetVersionId: string;
  readonly regressedRow: CaseDiffRow | null;
}

/**
 * M7 阶段三 · PG-04 / PG-08 共用 Prompt 自动优化对比弹窗。
 */
export function OptimizePromptDialog({
  open,
  onOpenChange,
  runId,
  targetVersionId,
  regressedRow,
}: OptimizePromptDialogProps): React.ReactElement {
  const [targetId, setTargetId] = React.useState<string | null>(null);
  const [originalPrompt, setOriginalPrompt] = React.useState('');
  const [needsManualPrompt, setNeedsManualPrompt] = React.useState(false);
  const [caseContext, setCaseContext] = React.useState<{
    input: string | Record<string, unknown>;
    output: string | null;
    reference: string | null;
  } | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<OptimizePromptResponseType | null>(null);
  const [copied, setCopied] = React.useState(false);

  const runOptimize = React.useCallback(
    async (params: {
      targetId: string;
      promptText: string;
      row: CaseDiffRow;
      caseCtx: {
        input: string | Record<string, unknown>;
        output: string | null;
        reference: string | null;
      };
    }): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        const optimized = await apiPost(
          OptimizePromptResponse,
          `/api/targets/${params.targetId}/optimize-prompt`,
          {
            originalPrompt: params.promptText,
            regressedCase: {
              caseKey: params.row.caseKey,
              input: params.caseCtx.input,
              output: params.caseCtx.output,
              reference: params.caseCtx.reference,
              baselineOutput: params.row.baselineOutputText,
              baselineScore: params.row.baselineScore,
              currentScore: params.row.currentScore,
            },
          },
        );
        setResult(optimized);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Prompt 自动优化失败');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  React.useEffect(() => {
    if (!open || regressedRow === null) return;
    let cancelled = false;
    setResult(null);
    setError(null);
    setCopied(false);
    setOriginalPrompt('');
    setNeedsManualPrompt(false);
    setTargetId(null);
    setCaseContext(null);
    setLoading(true);

    void Promise.all([
      apiGet(TargetVersion, `/api/targets/versions/${targetVersionId}`),
      apiGet(
        CaseDetailResponse,
        `/api/runs/${runId}/cases/${encodeURIComponent(regressedRow.caseKey)}`,
      ),
    ])
      .then(async ([tv, detail]) => {
        if (cancelled) return;
        const ctx = {
          input: detail.datasetCase.input,
          output: detail.result.outputText ?? regressedRow.currentOutputText,
          reference: detail.datasetCase.reference?.golden_answer ?? null,
        };
        setTargetId(tv.targetId);
        setCaseContext(ctx);

        if (tv.config.kind === 't1_prompt') {
          setOriginalPrompt(tv.config.promptTemplate);
          await runOptimize({
            targetId: tv.targetId,
            promptText: tv.config.promptTemplate,
            row: regressedRow,
            caseCtx: ctx,
          });
        } else {
          setNeedsManualPrompt(true);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : '加载待优化上下文失败');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, regressedRow, runId, targetVersionId, runOptimize]);

  const handleManualSubmit = React.useCallback(() => {
    if (
      targetId === null ||
      regressedRow === null ||
      caseContext === null ||
      originalPrompt.trim() === ''
    ) {
      return;
    }
    void runOptimize({
      targetId,
      promptText: originalPrompt,
      row: regressedRow,
      caseCtx: caseContext,
    });
  }, [targetId, regressedRow, caseContext, originalPrompt, runOptimize]);

  const handleCopy = React.useCallback(() => {
    if (result === null) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard !== undefined) {
      void navigator.clipboard.writeText(result.optimizedPrompt);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }, [result]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn(
            'fixed inset-0 z-50 bg-backdrop/60 backdrop-blur-sm',
            'data-[state=open]:animate-in data-[state=closed]:animate-out',
            'data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0',
          )}
        />
        <DialogPrimitive.Content
          data-testid="optimize-prompt-dialog"
          aria-label="AI 一键优化 Prompt"
          className={cn(
            'glass-surface fixed left-1/2 top-1/2 z-50 w-[min(94vw,840px)] -translate-x-1/2 -translate-y-1/2',
            'rounded-lg border border-border shadow-overlay outline-none',
          )}
        >
          <DialogPrimitive.Title className="sr-only">AI 一键优化 Prompt</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            左右对比原 Prompt 与 AI 优化后的新 Prompt，并查看退化归因分析
          </DialogPrimitive.Description>
          <OptimizePromptDialogPanel
            caseKey={regressedRow?.caseKey ?? ''}
            originalPrompt={originalPrompt}
            onOriginalPromptChange={setOriginalPrompt}
            needsManualPrompt={needsManualPrompt}
            loading={loading}
            error={error}
            copied={copied}
            result={result}
            onSubmit={handleManualSubmit}
            onCopy={handleCopy}
            onClose={() => onOpenChange(false)}
          />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
