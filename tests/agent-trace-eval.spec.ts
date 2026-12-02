/**
 * M7 阶段二 · Agent Trace 观测与 `tool_sequence_match` 算子 TDD 测试（先红后绿）。
 */
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AgentTrace,
  ToolSequenceMatchConfig,
  composeCaseScore,
  type DatasetCase,
  type OperatorContext,
} from '@eval-platform/contracts';
import { databaseUrl, dropAndRecreateSchema, migrate } from '../db/migrate.js';
import { closeDb, getPool } from '../db/schema/index.js';
import { insertResult } from '../db/repo/evalCaseResults.js';
import { toolSequenceMatchOperator } from '../lib/operators/tool-sequence-match.js';
import { getOperator, listOperators } from '../lib/operators/index.js';
import { executeCase } from '../lib/runner/execute-case.js';
import * as evaluatorsRoute from '../app/api/evaluators/route.js';
import * as runCasesRoute from '../app/api/runs/[runId]/cases/route.js';
import * as runCaseDetailRoute from '../app/api/runs/[runId]/cases/[caseKey]/route.js';
import { restoreSeed } from './support/fixtures.js';
import { buildCompareWorld } from './support/compare-fixtures.js';

const DB_URL = process.env['DATABASE_URL'];
const BASE = 'http://localhost:3000';

function makeCtx(overrides: Partial<OperatorContext> = {}): OperatorContext {
  return {
    caseKey: 'trace-case-1',
    input: { query: '查询北京今天天气并换算华氏度' },
    reference: null,
    retrievalAnnotation: null,
    actualOutput: '北京今天晴 25 摄氏度（77 华氏度）',
    outputRaw: { content: '北京今天晴 25 摄氏度（77 华氏度）' },
    retrievedContexts: null,
    trace: null,
    ...overrides,
  };
}

function getReq(path: string): NextRequest {
  return new NextRequest(`${BASE}${path}`, { method: 'GET' });
}

describe('M7 阶段二 · ToolSequenceMatch 契约与纯函数算子', () => {
  it('ToolSequenceMatchConfig 同时兼容 expected_tools 与 expectedTools', () => {
    const snake = ToolSequenceMatchConfig.parse({
      key: 'tool_sequence_match',
      expected_tools: ['search', 'calculate'],
    });
    expect(snake).toEqual({
      key: 'tool_sequence_match',
      expectedTools: ['search', 'calculate'],
    });

    const camel = ToolSequenceMatchConfig.parse({
      key: 'tool_sequence_match',
      expectedTools: ['search'],
    });
    expect(camel.expectedTools).toEqual(['search']);
  });

  it('有序子序列命中（含跳步与忽略失败重试）⇒ 1.0', async () => {
    const trace = AgentTrace.parse([
      { type: 'thought', content: '先搜索天气，失败后重试' },
      { type: 'tool_call', toolName: 'search', input: { city: '北京' }, status: 'error', error: 'timeout' },
      { type: 'tool_call', toolName: 'search', input: { city: '北京' }, output: { tempC: 25 }, status: 'success' },
      { type: 'tool_call', toolName: 'format_log', output: 'ok', status: 'success' },
      { type: 'tool_call', toolName: 'calculate', input: { c: 25 }, output: { f: 77 }, status: 'success' },
    ]);

    const res = await toolSequenceMatchOperator.score(
      makeCtx({ trace }),
      { key: 'tool_sequence_match', expectedTools: ['search', 'calculate'] },
    );
    expect(res.score).toBe(1);
    expect(res.passed).toBeNull();
    expect(res.reason).toContain('search');
  });

  it('顺序错乱或目标工具仅失败调用 ⇒ 0.0', async () => {
    const reversed = AgentTrace.parse([
      { type: 'tool_call', toolName: 'calculate', status: 'success' },
      { type: 'tool_call', toolName: 'search', status: 'success' },
    ]);
    const r1 = await toolSequenceMatchOperator.score(
      makeCtx({ trace: reversed }),
      { key: 'tool_sequence_match', expectedTools: ['search', 'calculate'] },
    );
    expect(r1.score).toBe(0);

    const failedStep = AgentTrace.parse([
      { type: 'tool_call', toolName: 'search', status: 'success' },
      { type: 'tool_call', toolName: 'calculate', status: 'error', error: 'div zero' },
    ]);
    const r2 = await toolSequenceMatchOperator.score(
      makeCtx({ trace: failedStep }),
      { key: 'tool_sequence_match', expectedTools: ['search', 'calculate'] },
    );
    expect(r2.score).toBe(0);
  });

  it('端点未返回 trace（null/undefined）⇒ score=null（不当成 0 分）', async () => {
    const r = await toolSequenceMatchOperator.score(
      makeCtx({ trace: null }),
      { key: 'tool_sequence_match', expectedTools: ['search', 'calculate'] },
    );
    expect(r.score).toBeNull();
    expect(r.passed).toBeNull();
    expect(r.reason).toContain('Trace');
  });

  it('显式返回空 trace 数组 [] ⇒ 0.0（区别于未配置 null）', async () => {
    const r = await toolSequenceMatchOperator.score(
      makeCtx({ trace: [] }),
      { key: 'tool_sequence_match', expectedTools: ['search'] },
    );
    expect(r.score).toBe(0);
  });

  it('composeCaseScore 遇到 score=null 时跳过该算子，绝不稀释有效总分或触发 AND 失败', () => {
    const composite = composeCaseScore([
      {
        key: 'regex',
        kind: 'rule',
        score: 1,
        passed: true,
        threshold: 0.8,
        weight: 1,
        reason: '命中',
      },
      {
        key: 'tool_sequence_match',
        kind: 'rule',
        score: null,
        passed: null,
        threshold: 1,
        weight: 2,
        reason: '未返回 trace',
      },
    ]);
    expect(composite.score).toBe(1);
    expect(composite.passed).toBe(true);
    expect(composite.operators).toHaveLength(2);
  });

  it('算子工厂已注册 7 个规则算子且含 tool_sequence_match', () => {
    expect(getOperator('tool_sequence_match')).toBe(toolSequenceMatchOperator);
    expect(listOperators()).toHaveLength(7);
  });
});

describe('M7 阶段二 · T2 Trace 提取、0028 落库与 API 回读', () => {
  const servers: http.Server[] = [];

  async function serve(payload: unknown): Promise<string> {
    const server = http.createServer((_req, res) => {
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(payload));
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as AddressInfo).port;
    return `http://127.0.0.1:${port}/agent`;
  }

  beforeAll(async () => {
    if (!DB_URL) throw new Error('DATABASE_URL missing');
    await dropAndRecreateSchema(DB_URL);
    await migrate(DB_URL);
  });

  beforeEach(async () => {
    if (!DB_URL) throw new Error('DATABASE_URL missing');
    await dropAndRecreateSchema(DB_URL);
    await migrate(DB_URL);
  });

  afterAll(async () => {
    for (const s of servers) s.close();
    await closeDb();
    await restoreSeed(databaseUrl());
  });

  it('GET /api/evaluators 清单包含内置 tool_sequence_match', async () => {
    const res = await evaluatorsRoute.GET(getReq('/api/evaluators'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: Array<{ key: string; isBuiltin: boolean }> };
    const found = body.items.find((i) => i.key === 'tool_sequence_match');
    expect(found?.isBuiltin).toBe(true);
  });

  it('T2 提取 agent_trace 落库 0028.trace 并在列表与详情 API 返回 toolMatchStatus', async () => {
    const url = await serve({
      answer: '最终结果 77°F',
      agent_trace: [
        { type: 'thought', content: '需要先查温度' },
        { type: 'tool_call', name: 'search', args: { city: 'BJ' }, result: { c: 25 }, status: 'success' },
        { type: 'tool_call', name: 'calculate', args: { c: 25 }, result: { f: 77 }, status: 'success' },
      ],
    });
    const noTraceUrl = await serve({ answer: '无轨迹直接回答' });

    const w = await buildCompareWorld({
      name: 'trace-world',
      baseline: { name: 'base', evaluators: [], cases: [{ caseKey: 'case-hit', score: 1 }] },
      current: { name: 'curr', evaluators: [], cases: [{ caseKey: 'case-hit', score: 1 }] },
    });
    const dcRes = await getPool().query<{ id: string }>(
      `SELECT id FROM dataset_cases WHERE dataset_version_id = $1 AND case_key = 'case-hit'`,
      [w.datasetVersionId],
    );
    const datasetCaseId = dcRes.rows[0]!.id;
    const dCase: DatasetCase = {
      id: datasetCaseId,
      datasetVersionId: w.datasetVersionId,
      caseKey: 'case-hit',
      seq: 0,
      input: { query: '查询温度' },
      reference: null,
      retrieval: null,
      metadata: {},
      createdAt: '2026-12-02T00:00:00Z',
    };

    const hitOutcome = await executeCase({
      runId: w.currentRunId,
      case: dCase,
      target: {
        kind: 't2_http',
        endpointUrl: url,
        authHeaderValue: null,
        requestMapping: { query: 'case.input' },
        responseMapping: { answer: 'answer', trace: 'agent_trace' },
      },
      provider: null,
      evaluators: [
        {
          evaluatorKey: 'tool_sequence_match',
          kind: 'rule',
          config: { key: 'tool_sequence_match', expectedTools: ['search', 'calculate'] },
          weight: 1,
          passThreshold: 0.8,
        },
      ],
      priceSnapshot: [],
      resolveJudgeChat: () => null,
    });

    expect(hitOutcome.status).toBe('OK');
    expect(hitOutcome.score).toBe(1);
    expect(hitOutcome.trace).toHaveLength(3);

    // 用独立新 run 验证 insertResult 落库 0028.trace 与 API 回读
    const newRun = await getPool().query<{ id: string }>(
      `INSERT INTO eval_runs
         (name, dataset_version_id, target_version_id, concurrency, config_snapshot, reproducibility,
          runner_version, created_by, total_cases, succeeded_cases, status)
       SELECT 'trace-run', dataset_version_id, target_version_id, 2, config_snapshot, reproducibility,
              runner_version, created_by, 1, 1, 'COMPLETED'
         FROM eval_runs WHERE id = $1 RETURNING id`,
      [w.currentRunId],
    );
    const traceRunId = newRun.rows[0]!.id;

    await insertResult({
      evalRunId: traceRunId,
      datasetCaseId,
      caseKey: 'case-hit',
      outputText: hitOutcome.outputText,
      outputRaw: hitOutcome.outputRaw,
      retrievalReturned: hitOutcome.retrievalReturned,
      trace: hitOutcome.trace,
      status: hitOutcome.status,
      errorMessage: hitOutcome.errorMessage,
      score: hitOutcome.score,
      passed: hitOutcome.passed,
      operatorScores: hitOutcome.operatorScores,
      judgeReasoning: hitOutcome.judgeReasoning,
      latencyMs: hitOutcome.latencyMs,
      tokensIn: hitOutcome.tokensIn,
      tokensOut: hitOutcome.tokensOut,
      costTarget: hitOutcome.costTarget,
      costJudge: hitOutcome.costJudge,
    });

    const listRes = await runCasesRoute.GET(getReq(`/api/runs/${traceRunId}/cases`), {
      params: Promise.resolve({ runId: traceRunId }),
    });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      items: Array<{ trace?: unknown[]; toolMatchStatus?: string }>;
    };
    expect(listBody.items[0]?.trace).toHaveLength(3);
    expect(listBody.items[0]?.toolMatchStatus).toBe('matched');

    const detailRes = await runCaseDetailRoute.GET(
      getReq(`/api/runs/${traceRunId}/cases/case-hit`),
      { params: Promise.resolve({ runId: traceRunId, caseKey: 'case-hit' }) },
    );
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as {
      result: { trace?: unknown[]; toolMatchStatus?: string };
    };
    expect(detailBody.result.trace).toHaveLength(3);
    expect(detailBody.result.toolMatchStatus).toBe('matched');

    // 无 trace 且仅配 tool_sequence_match ⇒ SKIPPED 且 score=null（不伪造 0 分）
    const skippedOutcome = await executeCase({
      runId: traceRunId,
      case: dCase,
      target: {
        kind: 't2_http',
        endpointUrl: noTraceUrl,
        authHeaderValue: null,
        requestMapping: { query: 'case.input' },
        responseMapping: { answer: 'answer', trace: 'agent_trace' },
      },
      provider: null,
      evaluators: [
        {
          evaluatorKey: 'tool_sequence_match',
          kind: 'rule',
          config: { key: 'tool_sequence_match', expectedTools: ['search'] },
          weight: 1,
          passThreshold: 0.8,
        },
      ],
      priceSnapshot: [],
      resolveJudgeChat: () => null,
    });
    expect(skippedOutcome.status).toBe('SKIPPED');
    expect(skippedOutcome.score).toBeNull();
    expect(skippedOutcome.operatorScores?.[0]?.score).toBeNull();
  });
});
