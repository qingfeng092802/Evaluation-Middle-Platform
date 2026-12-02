import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { databaseUrl, dropAndRecreateSchema, migrate } from '../db/migrate.js';
import { closeDb, getPool } from '../db/schema/index.js';
import { middleware } from '../middleware.js';
import * as metricsRoute from '../app/api/metrics/route.js';
import * as telemetryRoute from '../app/api/telemetry/errors/route.js';
import * as runsRoute from '../app/api/runs/route.js';
import { ErrorFallbackView } from '../components/shell/error-boundary-view';
import { insertPendingRun, restoreSeed } from './support/fixtures.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB_URL = process.env['DATABASE_URL'];
const BASE = 'http://localhost:3000';

let savedMetricsToken: string | undefined;

beforeAll(() => {
  savedMetricsToken = process.env['METRICS_BEARER_TOKEN'];
});

beforeEach(async () => {
  if (savedMetricsToken === undefined) delete process.env['METRICS_BEARER_TOKEN'];
  else process.env['METRICS_BEARER_TOKEN'] = savedMetricsToken;
  await closeDb();
  await dropAndRecreateSchema(DB_URL);
  await migrate(DB_URL);
});

afterAll(async () => {
  if (savedMetricsToken === undefined) delete process.env['METRICS_BEARER_TOKEN'];
  else process.env['METRICS_BEARER_TOKEN'] = savedMetricsToken;
  await closeDb();
  await restoreSeed(databaseUrl());
});

describe('GET /api/metrics · Prometheus 与 JSON 双格式暴露（真库）', () => {
  it('默认返回 Prometheus text/plain，包含 CPU / 内存 / eval_runs_total / http_request_duration_seconds / 连接池指标', async () => {
    delete process.env['METRICS_BEARER_TOKEN'];

    const run1 = await insertPendingRun('obs-completed');
    const run2 = await insertPendingRun('obs-failed');
    const pool = getPool();
    await pool.query(
      `UPDATE eval_runs SET status = 'RUNNING', started_at = now() WHERE id = $1`,
      [run1.runId],
    );
    await pool.query(
      `UPDATE eval_runs
          SET status = 'COMPLETED',
              started_at = now(),
              finished_at = now(),
              total_cases = 1,
              succeeded_cases = 1
        WHERE id = $1`,
      [run1.runId],
    );
    await pool.query(
      `UPDATE eval_runs SET status = 'RUNNING', started_at = now() WHERE id = $1`,
      [run2.runId],
    );
    await pool.query(
      `UPDATE eval_runs
          SET status = 'FAILED',
              started_at = now(),
              finished_at = now()
        WHERE id = $1`,
      [run2.runId],
    );

    // 触发一次真实 API 请求，确保 http_request_duration_seconds 记录到样本
    const listRes = await runsRoute.GET(new NextRequest(`${BASE}/api/runs?limit=5`));
    expect(listRes.status).toBe(200);

    const res = await metricsRoute.GET(new NextRequest(`${BASE}/api/metrics`));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type') ?? '').toContain('text/plain');

    const text = await res.text();
    expect(text).toContain('process_cpu_user_seconds_total');
    expect(text).toContain('nodejs_heap_size_used_bytes');
    expect(text).toContain('eval_runs_total{status="COMPLETED"} 1');
    expect(text).toContain('eval_runs_total{status="FAILED"} 1');
    expect(text).toContain('http_request_duration_seconds_bucket');
    expect(text).toContain('http_request_duration_seconds_count');
    expect(text).toContain('db_pool_utilization_ratio');
  });

  it('Accept: application/json 返回结构化 JSON 指标与 P95 延迟', async () => {
    delete process.env['METRICS_BEARER_TOKEN'];

    const run1 = await insertPendingRun('obs-json');
    const pool = getPool();
    await pool.query(
      `UPDATE eval_runs SET status = 'RUNNING', started_at = now() WHERE id = $1`,
      [run1.runId],
    );
    await pool.query(
      `UPDATE eval_runs
          SET status = 'COMPLETED',
              started_at = now(),
              finished_at = now(),
              total_cases = 1,
              succeeded_cases = 1
        WHERE id = $1`,
      [run1.runId],
    );

    await runsRoute.GET(new NextRequest(`${BASE}/api/runs?limit=5`));

    const res = await metricsRoute.GET(
      new NextRequest(`${BASE}/api/metrics`, {
        headers: { accept: 'application/json' },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type') ?? '').toContain('application/json');

    const json = (await res.json()) as {
      process: { cpuUserSecondsTotal: number; heapSizeUsedBytes: number };
      evalRuns: { totalByStatus: Record<string, number>; activeRuns: number };
      http: { requestsTotal: number; durationP95Seconds: number | null };
      dbPool: { total: number; idle: number; waiting: number; max: number; utilizationRatio: number };
    };

    expect(json.process.cpuUserSecondsTotal).toBeGreaterThanOrEqual(0);
    expect(json.process.heapSizeUsedBytes).toBeGreaterThan(0);
    expect(json.evalRuns.totalByStatus['COMPLETED']).toBe(1);
    expect(json.evalRuns.activeRuns).toBe(0);
    expect(json.http.requestsTotal).toBeGreaterThanOrEqual(1);
    expect(typeof json.http.durationP95Seconds).toBe('number');
    expect(json.dbPool.max).toBeGreaterThan(0);
    expect(json.dbPool.utilizationRatio).toBeGreaterThanOrEqual(0);
  });

  it('配置 METRICS_BEARER_TOKEN 时必须校验 Bearer Token，否则 401', async () => {
    process.env['METRICS_BEARER_TOKEN'] = 'metrics-secret-token-xyz';

    const noHeader = await metricsRoute.GET(new NextRequest(`${BASE}/api/metrics`));
    expect(noHeader.status).toBe(401);

    const wrongToken = await metricsRoute.GET(
      new NextRequest(`${BASE}/api/metrics`, {
        headers: { authorization: 'Bearer wrong-token' },
      }),
    );
    expect(wrongToken.status).toBe(401);

    const validToken = await metricsRoute.GET(
      new NextRequest(`${BASE}/api/metrics`, {
        headers: { authorization: 'Bearer metrics-secret-token-xyz', accept: 'application/json' },
      }),
    );
    expect(validToken.status).toBe(200);
  });
});

describe('POST /api/telemetry/errors · 全局前端错误安全上报落库', () => {
  it('未解锁页面（无 x-api-key）经过 Middleware 放行上报，且响应绝不暴露敏感堆栈', async () => {
    const mwRes = await middleware(
      new NextRequest(`${BASE}/api/telemetry/errors`, { method: 'POST' }),
    );
    expect(mwRes.status).toBe(200);

    const secretMessage = 'Unexpected error calling sk-abc1234567890xyz with Bearer secret-jwt-token';
    const rawStack = 'Error: boom\n    at secretInternalFn (/app/secret/file.tsx:42:9)';

    const res = await telemetryRoute.POST(
      new NextRequest(`${BASE}/api/telemetry/errors`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Vitest-Telemetry-Agent/1.0',
        },
        body: JSON.stringify({
          message: secretMessage,
          stack: rawStack,
          componentStack: 'in RunsPage\n  in AppShell',
          pathname: '/runs',
          digest: 'NEXT_REDIRECT_ERR_123',
        }),
      }),
    );
    expect(res.status).toBe(201);

    const text = await res.text();
    expect(text).not.toContain('secretInternalFn');
    expect(text).not.toContain('sk-abc1234567890xyz');
    expect(text).not.toContain('secret-jwt-token');

    const body = JSON.parse(text) as { accepted: boolean; errorId: string };
    expect(body.accepted).toBe(true);
    expect(body.errorId).toMatch(/^[0-9a-f-]{36}$/);

    const rowRes = await getPool().query<{
      message: string;
      stack: string | null;
      pathname: string;
      digest: string | null;
    }>(
      `SELECT message, stack, pathname, digest FROM frontend_error_logs WHERE id = $1`,
      [body.errorId],
    );
    expect(rowRes.rows).toHaveLength(1);
    expect(rowRes.rows[0]?.pathname).toBe('/runs');
    expect(rowRes.rows[0]?.digest).toBe('NEXT_REDIRECT_ERR_123');
    // 凭据类模式必须在落库前已脱敏
    expect(rowRes.rows[0]?.message).not.toContain('sk-abc1234567890xyz');
    expect(rowRes.rows[0]?.message).not.toContain('secret-jwt-token');
    expect(rowRes.rows[0]?.message).toContain('[REDACTED]');
    expect(rowRes.rows[0]?.stack).toContain('secretInternalFn');
  });

  it('非法 JSON 或空 message 返回 400 VALIDATION_FAILED', async () => {
    const res = await telemetryRoute.POST(
      new NextRequest(`${BASE}/api/telemetry/errors`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: '' }),
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe('ErrorFallbackView · Dark Console 降级页与静态安全红线', () => {
  it('不向终端用户暴露原始堆栈/异常明细，带刷新按钮与 SVG 图标且符合 AS-2 禁令', () => {
    const html = renderToStaticMarkup(
      React.createElement(ErrorFallbackView, {
        digest: 'ERR_DIGEST_99',
        onReset: () => undefined,
      }),
    );
    expect(html).toContain('刷新页面');
    expect(html).toContain('返回评测运行台');
    expect(html).toContain('ERR_DIGEST_99');
    expect(html).toContain('<svg');
    expect(html).not.toContain('Error:');
    expect(html).not.toMatch(/\bstyle="/i);
  });
});

describe('安全依赖治理与架构预研文档交付', () => {
  it('package.json 锁定主版本不跨代升级且配置 cross-spawn overrides', () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
      overrides?: Record<string, string>;
    };
    expect(pkg.overrides?.['cross-spawn']).toBe('^7.1.2');
    expect(pkg.dependencies['next']).toMatch(/^\^?15\./);
    expect(pkg.dependencies['zod']).toMatch(/^\^?3\./);
    expect(pkg.dependencies['drizzle-orm']).toMatch(/^\^?0\.38\./);
    expect(pkg.devDependencies['vitest']).toMatch(/^\^?2\./);
  });

  it('docs/SECURITY.md 与 docs/ARCHITECTURE-TENANT.md 已落盘并包含核心要素', () => {
    const security = readFileSync(resolve(ROOT, 'docs/SECURITY.md'), 'utf8');
    expect(security).toContain('cross-spawn');
    expect(security).toContain('暂缓升级');
    expect(security).toContain('974');

    const arch = readFileSync(resolve(ROOT, 'docs/ARCHITECTURE-TENANT.md'), 'utf8');
    expect(arch).toContain('Row Level Security');
    expect(arch).toContain('workspace_id');
    expect(arch).toContain('tenant_id');
    expect(arch).toContain('CREATE POLICY');
  });
});
