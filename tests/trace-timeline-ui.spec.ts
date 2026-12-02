/**
 * M7 阶段二 · 前端 SVG Trace Timeline 与 PG-03 轨迹列 TDD 测试（先红后绿）。
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AgentTraceStep } from '@eval-platform/contracts';
import { operatorScoresSummary } from '../lib/ui/runs.js';
import { TraceRouteIndicator, TraceTimeline } from '../components/runs/trace-timeline.js';

const ROOT = resolve(process.cwd());

const SAMPLE_TRACE: readonly AgentTraceStep[] = [
  { type: 'thought', content: '分析用户意图并规划先查询知识库', status: 'success', latencyMs: 120 },
  {
    type: 'tool_call',
    toolName: 'search_kb',
    input: { query: 'Fencing Token' },
    output: { docs: ['doc-1'] },
    status: 'success',
    latencyMs: 85,
  },
  {
    type: 'tool_call',
    toolName: 'calculate_cost',
    input: { tokens: 100 },
    status: 'error',
    error: 'Timeout after 3000ms',
    latencyMs: 3000,
  },
];

describe('TraceTimeline · PG-04 纯 SVG 时间轴组件', () => {
  it('展示 Thought 与 Tool Call（含名称、入参、出参、报错），且使用 SVG 与语义色 Token', () => {
    const html = renderToStaticMarkup(createElement(TraceTimeline, { trace: SAMPLE_TRACE }));
    expect(html).toContain('<svg');
    expect(html).toContain('分析用户意图并规划先查询知识库');
    expect(html).toContain('search_kb');
    expect(html).toContain('Fencing Token');
    expect(html).toContain('doc-1');
    expect(html).toContain('calculate_cost');
    expect(html).toContain('Timeout after 3000ms');
    expect(html).toContain('text-eval-pass');
    expect(html).toContain('text-eval-fail');
    // AS-2 与无 Emoji 约束
    expect(html).not.toMatch(/style="/i);
    expect(html).not.toMatch(/#[0-9a-f]{3,8}/i);
    expect(html).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
  });

  it('trace 为 null 或空数组时渲染降级空态文案，不报错', () => {
    const emptyHtml = renderToStaticMarkup(createElement(TraceTimeline, { trace: null }));
    expect(emptyHtml).toContain('暂无 Agent 执行轨迹');
  });
});

describe('TraceRouteIndicator · PG-03 表格末尾轨迹图标口径', () => {
  it('存在失败 Tool Call 时标红；全成功标灰；无轨迹渲染 —', () => {
    const errHtml = renderToStaticMarkup(createElement(TraceRouteIndicator, { trace: SAMPLE_TRACE }));
    expect(errHtml).toContain('<svg');
    expect(errHtml).toContain('text-eval-fail');

    const okTrace: readonly AgentTraceStep[] = [
      { type: 'thought', content: '思考', status: 'success' },
      { type: 'tool_call', toolName: 'search_kb', status: 'success' },
    ];
    const okHtml = renderToStaticMarkup(createElement(TraceRouteIndicator, { trace: okTrace }));
    expect(okHtml).toContain('<svg');
    expect(okHtml).toContain('text-muted-foreground');

    const noneHtml = renderToStaticMarkup(createElement(TraceRouteIndicator, { trace: null }));
    expect(noneHtml).toContain('—');
    expect(noneHtml).not.toContain('<svg');
  });

  it('operatorScoresSummary 将 score=null 展示为 —，不冒充 0.0000', () => {
    expect(
      operatorScoresSummary([
        { key: 'tool_sequence_match', score: null },
        { key: 'regex', score: 1 },
      ]),
    ).toBe('tool_sequence_match — · regex 1.0000');
  });
});

describe('PG-03 / PG-04 源码接线检查', () => {
  it('运行详情页集成 TraceTimeline 与轨迹列', async () => {
    const src = await readFile(resolve(ROOT, 'app', 'runs', '[runId]', 'page.tsx'), 'utf8');
    expect(src).toContain('TraceTimeline');
    expect(src).toContain('TraceRouteIndicator');
    expect(src).toContain("header: '轨迹'");
  });
});
