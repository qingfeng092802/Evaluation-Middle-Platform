/**
 * 运行中协作式取消 + `POST /api/runs/{runId}/cancel` 真实集成测试。
 *
 * 覆盖：
 *  1. HTTP 路由：PENDING 取消返回 202 + 双列同步置位；终态再取消返回 409 CONFLICT；不存在返回 404；非法 UUID 返回 400。
 *  2. 真 worker Case 边界中断：3 条 Case 串行跑批（concurrency=1，单条网关延迟 1500ms），
 *     第 1 条命中网关后调用 `POST /api/runs/{runId}/cancel`，worker 必须在第 1 条落库后中断循环，
 *     剩余 2 条不调用网关、不落库，最终 `status = 'CANCELLED'`。
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EvalRun } from '@eval-platform/contracts';
import { databaseUrl, dropAndRecreateSchema, migrate, resetDatabase } from '../db/migrate.js';
import { closeDb } from '../db/schema/index.js';
import { restoreSeed } from './support/fixtures.js';
import * as cancelRoute from '../app/api/runs/[runId]/cancel/route.js';
import { testAuthHeaders } from './support/auth.js';

const DB_URL = databaseUrl();
const GATEWAY_PORT = 18792;
const CASE_DELAY_MS = 1_500;

interface DelayGateway {
  readonly close: () => Promise<void>;
  hits: number;
}

function startDelayGateway(port: number): Promise<DelayGateway> {
  const state: DelayGateway = {
    hits: 0,
    close: () => Promise.resolve(),
  };
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST' || (req.url ?? '') !== '/v1/chat/completions') {
      res.writeHead(404).end();
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      state.hits += 1;
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { role: 'assistant', content: '[cancel-gw] ok' } }],
            usage: { prompt_tokens: 4, completion_tokens: 4 },
          }),
        );
      }, CASE_DELAY_MS);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve({
        get hits() {
          return state.hits;
        },
        set hits(v: number) {
          state.hits = v;
        },
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
}

function spawnWorker(): ChildProcess {
  return spawn(process.execPath, ['--import', 'tsx', join(process.cwd(), 'worker', 'index.ts')], {
    cwd: process.cwd(),
    shell: false,
    env: {
      ...process.env,
      DATABASE_URL: DB_URL,
      WORKER_CONCURRENCY: '1',
      WORKER_POLL_INTERVAL_MS: '50',
      WORKER_STALE_AFTER: '10 minutes',
    },
  });
}

async function stopChild(child: ChildProcess | null): Promise<void> {
  if (!child || !child.pid || child.exitCode !== null) return;
  try {
    child.kill('SIGKILL');
  } catch {
    // 忽略进程已退出
  }
  if (process.platform === 'win32') {
    await new Promise<void>((r) => {
      const k = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      k.on('exit', () => r());
      k.on('error', () => r());
    });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitFor(what: string, pred: () => Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await pred()) return;
    await sleep(80);
  }
  throw new Error(`超时 ${String(timeoutMs)}ms 未等到：${what}`);
}

function postReq(path: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...testAuthHeaders('A') },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function seedThreeCaseRun(client: Client, tag: string): Promise<string> {
  const q = async <T extends Record<string, unknown>>(sql: string, p: unknown[] = []): Promise<T> => {
    const r = await client.query<T>(sql, p);
    return r.rows[0]!;
  };
  const mp = await q<{ id: string }>(
    `INSERT INTO model_providers (name, kind, base_url, api_key_ciphertext, api_key_masked)
     VALUES ($1, 'openai_compatible', $2, 'cancel-noop', 'can-••••noop') RETURNING id`,
    [`cancel-mp-${tag}`, `http://127.0.0.1:${String(GATEWAY_PORT)}`],
  );
  const ds = await q<{ id: string }>(
    `INSERT INTO datasets (name, owner_id) VALUES ($1, 't') RETURNING id`,
    [`cancel-ds-${tag}`],
  );
  const dv = await q<{ id: string }>(
    `INSERT INTO dataset_versions (dataset_id, version_no, case_count, content_hash, source, created_by)
     VALUES ($1, 1, 3, $2, 'import', 't') RETURNING id`,
    [ds.id, `sha256:cancel-${tag}`],
  );
  for (let i = 0; i < 3; i++) {
    await client.query(
      `INSERT INTO dataset_cases (dataset_version_id, case_key, seq, input)
       VALUES ($1, $2, $3, $4::jsonb)`,
      [dv.id, `cancel-case-${String(i)}`, i, JSON.stringify({ query: `cancel-q-${String(i)}` })],
    );
  }
  const tg = await q<{ id: string }>(
    `INSERT INTO targets (name, kind, owner_id) VALUES ($1, 't1_prompt', 't') RETURNING id`,
    [`cancel-tg-${tag}`],
  );
  const tv = await q<{ id: string }>(
    `INSERT INTO target_versions
       (target_id, version_no, kind, model_provider_id, model_id, prompt_template, temperature, max_tokens, created_by)
     VALUES ($1, 1, 't1_prompt', $2, 'cancel-model', '{{input}}', 0, 64, 't') RETURNING id`,
    [tg.id, mp.id],
  );
  const run = await q<{ id: string }>(
    `INSERT INTO eval_runs
       (name, dataset_version_id, target_version_id, concurrency, config_snapshot, reproducibility,
        runner_version, created_by, total_cases, status)
     VALUES ($1, $2, $3, 1, '{"priceSnapshot":[]}'::jsonb, '{}'::jsonb, 'test', 't', 3, 'PENDING')
     RETURNING id`,
    [`cancel-run-${tag}`, dv.id, tv.id],
  );
  await client.query(
    `INSERT INTO run_evaluators
       (eval_run_id, evaluator_key, evaluator_version, kind, config, weight, pass_threshold, order_index)
     VALUES ($1, 'regex', 1, 'rule', '{"key":"regex","pattern":"ok","caseSensitive":true,"shouldMatch":true}'::jsonb, 1, NULL, 0)`,
    [run.id],
  );
  return run.id;
}

let client: Client;
let gw: DelayGateway;
let workerChild: ChildProcess | null = null;

beforeAll(async () => {
  client = new Client({ connectionString: DB_URL });
  await client.connect();
  gw = await startDelayGateway(GATEWAY_PORT);
}, 60_000);

beforeEach(async () => {
  await stopChild(workerChild);
  workerChild = null;
  gw.hits = 0;
  await dropAndRecreateSchema(DB_URL);
  await migrate(DB_URL);
  await resetDatabase(DB_URL);
});

afterAll(async () => {
  await stopChild(workerChild);
  await gw.close();
  await client.end();
  await closeDb();
  await restoreSeed(DB_URL);
}, 60_000);

describe('POST /api/runs/{runId}/cancel 与 worker 协作式取消', () => {
  it('PENDING 状态取消返回 202 并同步置位双列；终态再取消返回 409；不存在返回 404；非法 UUID 返回 400', async () => {
    const runId = await seedThreeCaseRun(client, 'api');

    const res = await cancelRoute.POST(
      postReq(`/api/runs/${runId}/cancel`, { reason: '用户主动取消' }),
      { params: Promise.resolve({ runId }) },
    );
    expect(res.status).toBe(202);
    const body = EvalRun.parse(await res.json());
    expect(body.cancelRequestedAt).not.toBeNull();

    const dbRow = (
      await client.query<{ cancel_requested: boolean; cancel_requested_at: Date | null }>(
        `SELECT cancel_requested, cancel_requested_at FROM eval_runs WHERE id = $1`,
        [runId],
      )
    ).rows[0]!;
    expect(dbRow.cancel_requested).toBe(true);
    expect(dbRow.cancel_requested_at).not.toBeNull();

    // 推至 CANCELLED 终态后再次取消 ⇒ 409 CONFLICT
    await client.query(`UPDATE eval_runs SET status = 'CANCELLED', finished_at = now() WHERE id = $1`, [runId]);
    const conflictRes = await cancelRoute.POST(
      postReq(`/api/runs/${runId}/cancel`),
      { params: Promise.resolve({ runId }) },
    );
    expect(conflictRes.status).toBe(409);

    const missingRes = await cancelRoute.POST(
      postReq('/api/runs/00000000-0000-4000-8000-000000000000/cancel'),
      { params: Promise.resolve({ runId: '00000000-0000-4000-8000-000000000000' }) },
    );
    expect(missingRes.status).toBe(404);

    const badRes = await cancelRoute.POST(
      postReq('/api/runs/not-a-uuid/cancel'),
      { params: Promise.resolve({ runId: 'not-a-uuid' }) },
    );
    expect(badRes.status).toBe(400);
  });

  it(
    'RUNNING 期间调用 cancel 路由：worker 在下一条 Case 前中断并落 CANCELLED（剩余 Case 不打网关）',
    async () => {
      const runId = await seedThreeCaseRun(client, 'worker');
      workerChild = spawnWorker();

      // 等第 1 条 Case 真正打到延迟网关（此时 run 已是 RUNNING，第 1 条正在飞）
      await waitFor('第 1 条 Case 命中网关', async () => gw.hits >= 1, 15_000);

      const res = await cancelRoute.POST(
        postReq(`/api/runs/${runId}/cancel`, { reason: '中途停止' }),
        { params: Promise.resolve({ runId }) },
      );
      expect(res.status).toBe(202);

      // 等 worker 收完在飞的第 1 条、跳过第 2/3 条并落 CANCELLED
      await waitFor(
        'run 落 CANCELLED',
        async () => {
          const r = await client.query<{ status: string }>(`SELECT status FROM eval_runs WHERE id = $1`, [runId]);
          return r.rows[0]?.status === 'CANCELLED';
        },
        20_000,
      );

      // 关键断言：第 2、3 条未打网关，且已完成第 1 条保留
      expect(gw.hits).toBe(1);
      const countRow = (
        await client.query<{ cnt: number }>(
          `SELECT count(*)::int AS cnt FROM eval_case_results WHERE eval_run_id = $1`,
          [runId],
        )
      ).rows[0]!;
      expect(countRow.cnt).toBe(1);
    },
    45_000,
  );
});
