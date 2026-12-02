/**
 * M7 阶段一 · 前端 UI 与交互测试（先红后绿 TDD）：
 *  1. `kappaCardOf` 纯函数展示口径（COMPUTED / ZERO_VARIANCE / INSUFFICIENT_DATA / null）；
 *  2. PG-05 `AI 合成题目` 弹窗组件（SVG Sparkles / Download、真实接口接线、无 Emoji）；
 *  3. PG-03 `Kappa 一致性` 指标卡与明细表「人工质检」列 + PG-04 抽屉打标按钮；
 *  4. 设计 Token 扫描（新增 UI 文件 0 违规）。
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { RunCalibrationResponse } from '@eval-platform/contracts';
import { kappaCardOf } from '../lib/ui/runs.js';
import { SynthesizeDialogPanel } from '../components/datasets/synthesize-dialog.js';

const ROOT = resolve(process.cwd());

describe('kappaCardOf · PG-03 Kappa 一致性卡片口径', () => {
  const baseCal: RunCalibrationResponse = {
    runId: '00000000-0000-4000-8000-000000000001',
    threshold: 0.6,
    status: 'COMPUTED',
    kappa: 0.8125,
    observedAgreement: 0.9,
    expectedAgreement: 0.466667,
    labeledCount: 10,
    scoreableCount: 20,
    confusionMatrix: { tp: 5, fp: 1, fn: 0, tn: 4 },
    labelsByCaseKey: {},
  };

  it('null 时显示 — 且带提示说明', () => {
    const view = kappaCardOf(null);
    expect(view.value).toBe('—');
    expect(view.tooltip).toContain('暂无');
  });

  it('INSUFFICIENT_DATA 时显示 -- 且说明暂无有效样本', () => {
    const view = kappaCardOf({
      ...baseCal,
      status: 'INSUFFICIENT_DATA',
      kappa: null,
      observedAgreement: null,
      expectedAgreement: null,
      labeledCount: 0,
    });
    expect(view.value).toBe('--');
    expect(view.tooltip).toContain('人工标注');
  });

  it('ZERO_VARIANCE 时显示 -- 且说明零方差原因', () => {
    const view = kappaCardOf({
      ...baseCal,
      status: 'ZERO_VARIANCE',
      kappa: null,
      observedAgreement: 1,
      expectedAgreement: 1,
      labeledCount: 4,
    });
    expect(view.value).toBe('--');
    expect(view.tooltip).toContain('零方差');
    expect(view.subtext).toContain('4 条样本');
  });

  it('COMPUTED 时显示 4 位小数与一致率 Tooltip', () => {
    const view = kappaCardOf(baseCal);
    expect(view.value).toBe('0.8125');
    expect(view.tooltip).toContain('Po=0.900');
    expect(view.subtext).toContain('10/20');
  });
});

describe('PG-05 · AI 合成题目弹窗与页面接线', () => {
  it('弹窗渲染背景输入框、数量选择与 SVG 图标且无 Emoji', () => {
    const html = renderToStaticMarkup(
      createElement(SynthesizeDialogPanel, {
        onClose: () => undefined,
      }),
    );
    expect(html).toContain('AI 合成题目');
    expect(html).toContain('<textarea');
    expect(html).toContain('<select');
    expect(html).toContain('<svg');
    // 禁用 Emoji
    expect(html).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  });

  it('PG-05 页面源码包含 AI 合成按钮（Sparkles SVG）与真实 /api/datasets/synthesize 接口', async () => {
    const pageSrc = await readFile(resolve(ROOT, 'app', 'datasets', 'page.tsx'), 'utf8');
    const dialogSrc = await readFile(
      resolve(ROOT, 'components', 'datasets', 'synthesize-dialog.tsx'),
      'utf8',
    );
    expect(pageSrc).toContain('AI 合成题目');
    expect(pageSrc).toContain('Sparkles');
    expect(dialogSrc).toContain('/api/datasets/synthesize');
    expect(dialogSrc).toContain('Download');
    expect(dialogSrc).toContain('SynthesizeResponse');
    expect(pageSrc + dialogSrc).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  });
});

describe('PG-03 / PG-04 · 人工质检按钮与 Kappa 卡片接线', () => {
  it('PG-03 页面包含 Kappa 一致性卡片、人工质检列与 SVG Check/X 按钮并调真实接口', async () => {
    const src = await readFile(resolve(ROOT, 'app', 'runs', '[runId]', 'page.tsx'), 'utf8');
    expect(src).toContain('Kappa 一致性');
    expect(src).toContain('/calibration');
    expect(src).toContain('人工质检');
    expect(src).toContain('/human-label');
    expect(src).toContain('Check');
    expect(src).toContain('通过');
    expect(src).toContain('不通过');
    expect(src).toContain('kappaCardOf');
    // 不得包含 Emoji
    expect(src).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  });
});
