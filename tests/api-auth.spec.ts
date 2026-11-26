/**
 * 阶段二安全防线验收测试（零后门，真实密钥 / Cookie / HMAC / Middleware 验证）。
 *
 * 覆盖核心红线：
 *  1. 未配置环境变量 Key 时 fail-closed（返回 401，绝不默认放行）；
 *  2. 无 Key `POST /api/runs` → 401；
 *  3. 普通 ROLE-A Key + 伪造 `X-Role: B` 调 `POST /api/baselines/{id}/decision` → 403；
 *  4. 正确 ROLE-B Admin Key 调 `POST /api/baselines/{id}/decision` → 200；
 *  5. 无 Key `POST /api/integrations/github/webhook` 带合法 HMAC-SHA256 签名 → 200（白名单放行）；
 *  6. `POST /api/auth/session` 签发 `HttpOnly` Cookie 后可真实认证写接口，篡改 Cookie → 401；
 *  7. Next.js Middleware 拦截全部 `/api/*` 写操作（放行 GET 与白名单），直打 `:3000` 与直调同口径。
 */
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Baseline } from '@eval-platform/contracts';
import { databaseUrl, dropAndRecreateSchema, migrate } from '../db/migrate.js';
import { closeDb, getPool } from '../db/schema/index.js';
import { nominateBaseline } from '../lib/api/services/baselines.js';
import { middleware } from '../middleware.js';
import * as sessionRoute from '../app/api/auth/session/route.js';
import * as decisionRoute from '../app/api/baselines/[baselineId]/decision/route.js';
import * as integrationRoute from '../app/api/integrations/github/route.js';
import * as rulesRoute from '../app/api/pr-trigger-rules/route.js';
import * as webhookRoute from '../app/api/integrations/github/webhook/route.js';
import * as runsRoute from '../app/api/runs/route.js';
import { buildCompareWorld } from './support/compare-fixtures.js';
import { ensureTestAuthEnv, testAuthHeaders } from './support/auth.js';
import { insertPendingRun, restoreSeed } from './support/fixtures.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB_URL = process.env['DATABASE_URL'];
const BASE = 'http://localhost:3000';
const LIVE_BASE = process.env['PG_BASE'] ?? 'http://127.0.0.1:3000';

let savedKeyA: string | undefined;
let savedKeyB: string | undefined;
let savedSecret: string | undefined;

function req(
  path: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> },
): NextRequest {
  return new NextRequest(`${BASE}${path}`, {
    method: init?.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
    ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
}

function params<T extends Record<string, string>>(p: T): { params: Promise<T> } {
  return { params: Promise.resolve(p) };
}

beforeAll(() => {
  const { keyA, keyB } = ensureTestAuthEnv();
  savedKeyA = keyA;
  savedKeyB = keyB;
  savedSecret = process.env['PROVIDER_KEY_SECRET'];
  process.env['PROVIDER_KEY_SECRET'] = 'test-auth-secret-for-webhook-cipher';
});

beforeEach(async () => {
  if (savedKeyA !== undefined) process.env['PLATFORM_API_KEY'] = savedKeyA;
  if (savedKeyB !== undefined) process.env['PLATFORM_ADMIN_KEY'] = savedKeyB;
  await dropAndRecreateSchema(DB_URL);
  await migrate(DB_URL);
});

afterAll(async () => {
  if (savedKeyA !== undefined) process.env['PLATFORM_API_KEY'] = savedKeyA;
  if (savedKeyB !== undefined) process.env['PLATFORM_ADMIN_KEY'] = savedKeyB;
  if (savedSecret === undefined) delete process.env['PROVIDER_KEY_SECRET'];
  else process.env['PROVIDER_KEY_SECRET'] = savedSecret;
  await closeDb();
  await restoreSeed(databaseUrl());
});

describe('API 双 Key 鉴权与消灭 X-Role 伪造（Route Handler 真库）', () => {
  it('未配置 Key 时必须 fail-closed 返回 401（绝不默认放行）', async () => {
    delete process.env['PLATFORM_API_KEY'];
    delete process.env['PLATFORM_ADMIN_KEY'];

    const res = await runsRoute.POST(
      req('/api/runs', {
        method: 'POST',
        headers: { 'x-api-key': savedKeyA ?? 'any' },
        body: {},
      }),
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNAUTHORIZED');
  });

  it('无 Key POST /api/runs → 401 UNAUTHORIZED', async () => {
    const res = await runsRoute.POST(
      req('/api/runs', {
        method: 'POST',
        body: { name: 'unauth-run' },
      }),
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNAUTHORIZED');
  });

  it('错误 Key POST /api/runs → 401 UNAUTHORIZED', async () => {
    const res = await runsRoute.POST(
      req('/api/runs', {
        method: 'POST',
        headers: { 'x-api-key': 'wrong-key-value' },
        body: { name: 'bad-key-run' },
      }),
    );
    expect(res.status).toBe(401);
  });

  it('普通 A Key + 伪造 X-Role: B 调 POST /api/baselines/{id}/decision → 403 FORBIDDEN', async () => {
    const fx = await insertPendingRun('auth-spoof-role');
    await getPool().query(`UPDATE eval_runs SET status = 'RUNNING', started_at = now() WHERE id = $1`, [fx.runId]);
    await getPool().query(
      `UPDATE eval_runs SET status = 'COMPLETED', finished_at = now(), succeeded_cases = 1, score_overall = 0.8 WHERE id = $1`,
      [fx.runId],
    );
    const baseline = await nominateBaseline({ datasetId: fx.datasetId, evalRunId: fx.runId, note: 'spoof' });

    const res = await decisionRoute.POST(
      req(`/api/baselines/${baseline.id}/decision`, {
        method: 'POST',
        headers: {
          ...testAuthHeaders('A'),
          'x-role': 'B',
        },
        body: { approve: true },
      }),
      params({ baselineId: baseline.id }),
    );
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN');
  });

  it('正确 Admin Key 调 POST /api/baselines/{id}/decision → 200 CONFIRMED', async () => {
    const fx = await insertPendingRun('auth-admin-ok');
    await getPool().query(`UPDATE eval_runs SET status = 'RUNNING', started_at = now() WHERE id = $1`, [fx.runId]);
    await getPool().query(
      `UPDATE eval_runs SET status = 'COMPLETED', finished_at = now(), succeeded_cases = 1, score_overall = 0.8 WHERE id = $1`,
      [fx.runId],
    );
    const baseline = await nominateBaseline({ datasetId: fx.datasetId, evalRunId: fx.runId, note: 'valid' });

    const res = await decisionRoute.POST(
      req(`/api/baselines/${baseline.id}/decision`, {
        method: 'POST',
        headers: testAuthHeaders('B'),
        body: { approve: true },
      }),
      params({ baselineId: baseline.id }),
    );
    expect(res.status).toBe(200);
    const decided = Baseline.parse(await res.json());
    expect(decided.status).toBe('CONFIRMED');
  });

  it('无 Key POST /api/integrations/github/webhook，带合法 HMAC 签名 → 200', async () => {
    const world = await buildCompareWorld({
      name: 'webhook-auth-allow',
      baseline: { name: 'b', evaluators: [{ key: 'regex', kind: 'rule', orderIndex: 0 }], cases: [{ caseKey: 'c1', score: 1 }] },
      current: { name: 'c', evaluators: [{ key: 'regex', kind: 'rule', orderIndex: 0 }], cases: [{ caseKey: 'c1', score: 1 }] },
    });
    const secret = 'webhook-hmac-secret-test';
    const created = await integrationRoute.POST(
      req('/api/integrations/github', {
        method: 'POST',
        headers: testAuthHeaders('B'),
        body: {
          name: 'wh-auth-allow',
          appId: '100',
          installationId: '200',
          privateKey: 'PEM-TEST-AUTH',
          webhookSecret: secret,
          repos: [{ owner: 'org', repo: 'repo' }],
        },
      }),
    );
    expect(created.status).toBe(201);
    const integration = (await created.json()) as { id: string };

    const ruleRes = await rulesRoute.POST(
      req('/api/pr-trigger-rules', {
        method: 'POST',
        headers: testAuthHeaders('A'),
        body: {
          integrationId: integration.id,
          repoFullName: 'org/repo',
          targetBranch: 'main',
          datasetId: world.datasetId,
        },
      }),
    );
    expect(ruleRes.status).toBe(201);

    const payload = JSON.stringify({
      action: 'opened',
      number: 9,
      repository: { full_name: 'org/repo' },
      pull_request: {
        base: { ref: 'main' },
        head: { ref: 'feat/x', sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
        labels: [],
        html_url: 'https://github.com/org/repo/pull/9',
      },
    });
    const sig = `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`;

    const mwRes = await middleware(
      new NextRequest(`${BASE}/api/integrations/github/webhook`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'pull_request',
          'x-github-delivery': 'deliv-auth-allow-1',
          'x-hub-signature-256': sig,
        },
        body: payload,
      }),
    );
    expect(mwRes.status).toBe(200);

    const whRes = await webhookRoute.POST(
      new NextRequest(`${BASE}/api/integrations/github/webhook`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'pull_request',
          'x-github-delivery': 'deliv-auth-allow-1',
          'x-hub-signature-256': sig,
        },
        body: payload,
      }),
    );
    expect(whRes.status).toBe(200);
  });

  it('POST /api/auth/session 签发 HttpOnly Cookie：有效 Cookie 通过、篡改 Cookie 401、ROLE-A Cookie 调 decision 仍 403', async () => {
    const loginA = await sessionRoute.POST(
      req('/api/auth/session', { method: 'POST', headers: testAuthHeaders('A') }),
    );
    expect(loginA.status).toBe(200);
    const setCookieA = loginA.headers.get('set-cookie') ?? '';
    expect(setCookieA).toContain('HttpOnly');
    const cookiePairA = setCookieA.split(';')[0] ?? '';
    expect(cookiePairA).toContain('eval_session=');

    const fx = await insertPendingRun('auth-cookie-flow');
    await getPool().query(`UPDATE eval_runs SET status = 'RUNNING', started_at = now() WHERE id = $1`, [fx.runId]);
    await getPool().query(
      `UPDATE eval_runs SET status = 'COMPLETED', finished_at = now(), succeeded_cases = 1, score_overall = 0.8 WHERE id = $1`,
      [fx.runId],
    );
    const baseline = await nominateBaseline({ datasetId: fx.datasetId, evalRunId: fx.runId, note: 'cookie' });

    const spoofDecision = await decisionRoute.POST(
      req(`/api/baselines/${baseline.id}/decision`, {
        method: 'POST',
        headers: { cookie: cookiePairA, 'x-role': 'B' },
        body: { approve: true },
      }),
      params({ baselineId: baseline.id }),
    );
    expect(spoofDecision.status).toBe(403);

    const tampered = await decisionRoute.POST(
      req(`/api/baselines/${baseline.id}/decision`, {
        method: 'POST',
        headers: { cookie: `${cookiePairA}tamper` },
        body: { approve: true },
      }),
      params({ baselineId: baseline.id }),
    );
    expect(tampered.status).toBe(401);

    const loginB = await sessionRoute.POST(
      req('/api/auth/session', { method: 'POST', headers: testAuthHeaders('B') }),
    );
    expect(loginB.status).toBe(200);
    const cookiePairB = (loginB.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

    const okDecision = await decisionRoute.POST(
      req(`/api/baselines/${baseline.id}/decision`, {
        method: 'POST',
        headers: { cookie: cookiePairB },
        body: { approve: true },
      }),
      params({ baselineId: baseline.id }),
    );
    expect(okDecision.status).toBe(200);
  });
});

describe('Middleware 拦截与真实 HTTP 门禁校验', () => {
  it('Middleware：GET 放行、写操作无 Key 401、带 Key 放行、白名单放行', async () => {
    const getRes = await middleware(new NextRequest(`${BASE}/api/runs?limit=1`, { method: 'GET' }));
    expect(getRes.status).toBe(200);

    const unauthPost = await middleware(new NextRequest(`${BASE}/api/runs`, { method: 'POST' }));
    expect(unauthPost.status).toBe(401);

    const authPatch = await middleware(
      new NextRequest(`${BASE}/api/datasets/00000000-0000-4000-8000-000000000000`, {
        method: 'PATCH',
        headers: testAuthHeaders('A'),
      }),
    );
    expect(authPatch.status).toBe(200);

    const webhookPost = await middleware(
      new NextRequest(`${BASE}/api/integrations/github/webhook`, { method: 'POST' }),
    );
    expect(webhookPost.status).toBe(200);
  });

  it('真实 HTTP (:3000) 校验：GET 放行，无 Key POST /api/runs 被 Middleware 401 拦下', async () => {
    let alive = false;
    try {
      alive = (await fetch(`${LIVE_BASE}/api/runs?limit=1`, { signal: AbortSignal.timeout(2000) })).ok;
    } catch {
      alive = false;
    }
    if (!alive) {
      throw new Error(`${LIVE_BASE} 不可达：globalSetup 应已拉起服务`);
    }

    const noKeyRuns = await fetch(`${LIVE_BASE}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(noKeyRuns.status).toBe(401);

    const badSession = await fetch(`${LIVE_BASE}/api/auth/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': 'invalid-key' },
    });
    expect(badSession.status).toBe(401);

    const goodSession = await fetch(`${LIVE_BASE}/api/auth/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...testAuthHeaders('A') },
    });
    expect(goodSession.status).toBe(200);
    const cookieHeader = goodSession.headers.get('set-cookie') ?? '';
    expect(cookieHeader).toContain('HttpOnly');
    const cookiePair = cookieHeader.split(';')[0] ?? '';

    const logoutRes = await fetch(`${LIVE_BASE}/api/auth/session`, {
      method: 'DELETE',
      headers: { cookie: cookiePair },
    });
    expect(logoutRes.status).toBe(200);
  });

  it('源码安全扫描：客户端不含 NEXT_PUBLIC_* 密钥、不存 localStorage 角色、不发送 x-role', () => {
    const clientSrc = readFileSync(resolve(ROOT, 'lib/ui/client.ts'), 'utf8');
    const roleSrc = readFileSync(resolve(ROOT, 'lib/ui/role.ts'), 'utf8');
    const shellSrc = readFileSync(resolve(ROOT, 'components/shell/app-shell.tsx'), 'utf8');
    const unlockSrc = readFileSync(resolve(ROOT, 'components/shell/auth-unlock.tsx'), 'utf8');
    expect(clientSrc).not.toContain('x-role');
    expect(roleSrc).not.toMatch(/\blocalStorage\s*\./);
    expect(roleSrc).not.toContain('ROLE_STORAGE_KEY');
    expect(shellSrc).not.toContain('RoleSwitcher');
    expect(unlockSrc).not.toContain('NEXT_PUBLIC_');
  });
});
