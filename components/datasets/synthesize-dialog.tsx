'use client';

import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Download, Sparkles, X } from 'lucide-react';
import { SynthesizeResponse } from '@eval-platform/contracts';
import type { SynthesizeResponse as SynthesizeResponseType } from '@eval-platform/contracts';
import { Button } from '@/components/ui/button';
import { Label, Select, Textarea } from '@/components/ui/input';
import { apiPost } from '@/lib/ui/client';
import { cn } from '@/lib/utils';

export interface SynthesizeDialogPanelProps {
  readonly onClose: () => void;
  readonly onApplyToImport?: ((jsonl: string) => void) | undefined;
}

const COUNT_OPTIONS = [3, 5, 10, 15, 20] as const;

/**
 * AI 合成题目核心面板（供弹窗内渲染，亦可直接做无 Portal 单元测试）。
 *
 * 严格使用 `lucide-react` SVG 图标（Sparkles / Download / X），禁用 Emoji，
 * 所有请求走真实 `POST /api/datasets/synthesize`。
 */
export function SynthesizeDialogPanel({
  onClose,
  onApplyToImport,
}: SynthesizeDialogPanelProps): React.ReactElement {
  const [context, setContext] = React.useState('');
  const [count, setCount] = React.useState<number>(5);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<SynthesizeResponseType | null>(null);

  async function onGenerate(): Promise<void> {
    if (context.trim() === '') {
      setError('请先输入行业背景、岗位 JD 或知识库上下文');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiPost(SynthesizeResponse, '/api/datasets/synthesize', {
        context,
        count,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 合成失败');
    } finally {
      setBusy(false);
    }
  }

  function onDownloadJsonl(): void {
    if (result === null) return;
    const blob = new Blob([`${result.jsonl}\n`], {
      type: 'application/x-ndjson;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `synthesized-cases-${String(result.count)}.jsonl`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex max-h-[85vh] flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-foreground">AI 合成题目</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭弹窗"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
        <p className="text-xs text-muted-foreground">
          输入业务背景、岗位 JD 或 RAG 知识文档片段，调用真实大模型生成符合平台导入格式的结构化 JSONL 问答对。
        </p>

        <div className="flex flex-col gap-1">
          <Label htmlFor="synthesize-context">上下文背景</Label>
          <Textarea
            id="synthesize-context"
            value={context}
            onChange={(e) => setContext(e.target.value)}
            placeholder="粘贴业务规范、技术手册段落、产品文档或岗位 JD…"
            className="min-h-[130px] text-xs"
          />
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex w-36 flex-col gap-1">
            <Label htmlFor="synthesize-count">生成数量</Label>
            <Select
              id="synthesize-count"
              value={String(count)}
              onChange={(e) => setCount(Number(e.target.value))}
            >
              {COUNT_OPTIONS.map((n) => (
                <option key={n} value={String(n)}>
                  {String(n)} 条
                </option>
              ))}
            </Select>
          </div>

          <Button
            type="button"
            size="sm"
            disabled={busy || context.trim() === ''}
            onClick={() => void onGenerate()}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {busy ? '合成中…' : '开始合成'}
          </Button>
        </div>

        {error !== null ? (
          <div className="rounded-md border border-eval-fail-border bg-eval-fail-bg px-3 py-2 text-xs text-eval-fail">
            {error}
          </div>
        ) : null}

        {result === null ? null : (
          <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">
                已合成 <span className="num-mono">{result.count}</span> 条题目
              </span>
              <span className="num-mono text-2xs text-muted-foreground">
                {result.modelId} · {result.tokensIn} in / {result.tokensOut} out
              </span>
            </div>
            <pre
              data-testid="synthesize-jsonl-preview"
              className="num-mono max-h-52 overflow-auto rounded-sm border border-border bg-card p-2.5 text-2xs text-foreground"
            >
              {result.jsonl}
            </pre>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {onApplyToImport === undefined ? null : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onApplyToImport(result.jsonl);
                    onClose();
                  }}
                >
                  填入导入区
                </Button>
              )}
              <Button type="button" size="sm" onClick={onDownloadJsonl}>
                <Download className="h-3.5 w-3.5" aria-hidden="true" /> 下载 JSONL
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export interface SynthesizeDatasetDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onApplyToImport?: ((jsonl: string) => void) | undefined;
}

export function SynthesizeDatasetDialog({
  open,
  onOpenChange,
  onApplyToImport,
}: SynthesizeDatasetDialogProps): React.ReactElement {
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
          aria-label="AI 合成题目"
          className={cn(
            'glass-surface fixed left-1/2 top-1/2 z-50 w-[min(92vw,640px)] -translate-x-1/2 -translate-y-1/2',
            'rounded-lg border border-border shadow-overlay outline-none',
          )}
        >
          <DialogPrimitive.Title className="sr-only">AI 合成题目</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            输入背景文本调用大模型生成 JSONL 评测题目
          </DialogPrimitive.Description>
          <SynthesizeDialogPanel
            onClose={() => onOpenChange(false)}
            onApplyToImport={onApplyToImport}
          />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
