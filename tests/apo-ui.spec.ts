/**
 * M7 阶段三 · APO 前端组件（OptimizePromptDialog & PG-04 / PG-08 按钮显隐）TDD 测试（先红后绿）。
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OptimizePromptDialogPanel } from '../components/compare/optimize-prompt-dialog.js';
import { CaseDiffFooterActions } from '../components/compare/case-diff-sheet.js';

const ROOT = resolve(process.cwd());

describe('OptimizePromptDialogPanel · 左右对比弹窗与 SVG 渲染', () => {
  it('对比展示原 Prompt（只读置灰）与优化 Prompt（高亮）、结构化分析及复制按钮', () => {
    const html = renderToStaticMarkup(
      createElement(OptimizePromptDialogPanel, {
        caseKey: 'reg-case-01',
        originalPrompt: '请直接回答：{{input}}',
        onOriginalPromptChange: () => undefined,
        needsManualPrompt: false,
        loading: false,
        error: null,
        copied: false,
        result: {
          targetId: '00000000-0000-4000-8000-000000000010',
          originalPrompt: '请直接回答：{{input}}',
          optimizedPrompt: '请严格输出 JSON 格式回答 {{input}}，不得附带解释。',
          analysis: {
            summary: '发现模型遗漏了 JSON 格式要求，已加强约束。',
            rootCause: '原 Prompt 缺少格式与字段要求。',
            changes: ['增加严格 JSON 约束', '禁止额外说明'],
          },
          modelId: 'DeepSeek-R1',
          tokensIn: 320,
          tokensOut: 190,
        },
        onSubmit: () => undefined,
        onCopy: () => undefined,
      }),
    );

    expect(html).toContain('请直接回答：{{input}}');
    expect(html).toContain('请严格输出 JSON 格式回答 {{input}}，不得附带解释。');
    expect(html).toContain('发现模型遗漏了 JSON 格式要求，已加强约束。');
    expect(html).toContain('增加严格 JSON 约束');
    expect(html).toContain('DeepSeek-R1');
    expect(html).toContain('320');
    expect(html).toContain('190');
    expect(html).toContain('复制新 Prompt');
    expect(html).toContain('<svg');
    expect(html).toMatch(/\breadonly\b/i);
    expect(html).not.toMatch(/style="/i);
    expect(html).not.toMatch(/#[0-9a-f]{3,8}/i);
    expect(html).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
  });

  it('T2 目标缺少模板时展示手动输入原 Prompt 兜底区域与开始优化按钮', () => {
    const html = renderToStaticMarkup(
      createElement(OptimizePromptDialogPanel, {
        caseKey: 't2-case-01',
        originalPrompt: '',
        onOriginalPromptChange: () => undefined,
        needsManualPrompt: true,
        loading: false,
        error: null,
        copied: false,
        result: null,
        onSubmit: () => undefined,
        onCopy: () => undefined,
      }),
    );

    expect(html).toContain('<textarea');
    expect(html).toContain('开始优化');
    expect(html).toContain('<svg');
  });
});

describe('PG-04 & PG-08 一键优化按钮根据状态显隐', () => {
  it('CaseDiffFooterActions 仅在 REGRESSED 状态显示「一键优化 Prompt」按钮，其他状态隐藏', () => {
    const regressedHtml = renderToStaticMarkup(
      createElement(CaseDiffFooterActions, {
        verdict: 'REGRESSED',
        onOptimize: () => undefined,
      }),
    );
    expect(regressedHtml).toContain('一键优化 Prompt');
    expect(regressedHtml).toContain('<svg');

    for (const verdict of ['IMPROVED', 'UNCHANGED', 'NOT_COMPARABLE'] as const) {
      const otherHtml = renderToStaticMarkup(
        createElement(CaseDiffFooterActions, {
          verdict,
          onOptimize: () => undefined,
        }),
      );
      expect(otherHtml).not.toContain('一键优化 Prompt');
    }
  });

  it('PG-08 对比页源码接入 OptimizePromptDialog，且仅 REGRESSED 行渲染一键优化按钮（不干扰 data-case-key）', async () => {
    const src = await readFile(resolve(ROOT, 'app', 'runs', 'compare', 'page.tsx'), 'utf8');
    expect(src).toContain('OptimizePromptDialog');
    expect(src).toContain("verdict === 'REGRESSED'");
    expect(src).toContain('data-optimize-case-key');
    expect(src).toContain('data-case-key');
  });
});
