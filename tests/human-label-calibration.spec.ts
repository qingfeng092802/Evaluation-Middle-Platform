/**
 * M7 阶段一 · 人工打标与 Cohen's Kappa 一致性校准测试（先红后绿 TDD）。
 *
 * 覆盖：
 *  1. 纯数学边界：`computeCohensKappa` 必须覆盖
 *     - 完美一致（kappa = 1）
 *     - 完全相反（kappa = -1）
 *     - 零方差（1 - Pe === 0 ⇒ status='ZERO_VARIANCE', kappa = null，绝非 NaN）
 *     - 零样本（N === 0 ⇒ status='INSUFFICIENT_DATA', kappa = null）
 *     - 含边界 score = 0.6（视为机评正类）的标准混淆矩阵计算
 *  2. 真库集成与路由：
 *     - `POST /api/runs/{runId}/cases/{caseKey}/human-label` 双 Key 鉴权与只增不改追加落库（0027 三列写入）
 *     - 同 Case 反复改标保留完整审计行且校准/列表仅按最新记录计数（不重复统计）
 *     - `GET /api/runs/{runId}/calibration`、`GET /api/runs/{runId}/cases`、`GET /api/runs/{runId}/cases/{caseKey}`
 */
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CaseDetailResponse,
  CaseHumanLabel,
  EvalCaseResultListResponse,
  RunCalibrationResponse,
} from '@eval-platform/contracts';
import { dropAndRecreateSchema, migrate, resetDatabase } from '../db/migrate.js';
import { closeDb, getPool } from '../db/schema/index.js';
import { computeCohensKappa } from '../lib/calibration/kappa.js';
import * as humanLabelRoute from '../app/api/runs/[runId]/cases/[caseKey]/human-label/route.js';
import * as calibrationRoute from '../app/api/runs/[runId]/calibration/route.js';
import * as casesRoute from '../app/api/runs/[runId]/cases/route.js';
import * as caseDetailRoute from '../app/api/runs/[runId]/cases/[caseKey]/route.js';
import { ensureTestAuthEnv, testAuthHeaders } from './support/auth.js';
import { restoreSeed } from './support/fixtures.js';

const BASE = 'http://localhost:3000';

function postLabelReq(runId: string, caseKey: string, body: unknown, withAuth = true): NextRequest {
  return new NextRequest(`${BASE}/api/runs/${runId}/cases/${encodeURIComponent(caseKey)}/human-label`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(withAuth ? testAuthHeaders('A') : {}),
    },
    body: JSON.stringify(body),
  });
}

async function seedCompletedRunWithCases(scores: readonly number[]): Promise<{
  runId: string;
  caseKeys: string[];
}> {
  const pool = getPool();
  const ds = await pool.query<{ id: string }>(
    `INSERT INTO datasets (name, owner_id) VALUES ($1, 't') RETURNING id`,
    [`ds-cal-${Math.random().toString(36).slice(2)}`],
  );
  const dv = await pool.query<{ id: string }>(
    `INSERT INTO dataset_versions (dataset_id, version_no, case_count, content_hash, source, created_by)
     VALUES ($1, 1, $2, $3, 'import', 't') RETURNING id`,
    [ds.rows[0]!.id, scores.length, `sha256:cal-${Math.random().toString(36).slice(2)}`],
  );
  const mp = await pool.query<{ id: string }>(
    `INSERT INTO model_providers (name, kind, base_url, api_key_ciphertext, api_key_masked)
     VALUES ($1, 'openai_compatible', 'http://127.0.0.1:1/v1', 'fixture-noop', 'fixture-••••noop') RETURNING id`,
    [`mp-cal-${Math.random().toString(36).slice(2)}`],
  );
  const tg = await pool.query<{ id: string }>(
    `INSERT INTO targets (name, kind, current_version_no, owner_id) VALUES ($1, 't1_prompt', 1, 't') RETURNING id`,
    [`tg-cal-${Math.random().toString(36).slice(2)}`],
  );
  const tv = await pool.query<{ id: string }>(
    `INSERT INTO target_versions
       (target_id, version_no, kind, model_provider_id, model_id, prompt_template, temperature, max_tokens, created_by)
     VALUES ($1, 1, 't1_prompt', $2, 'fixture-echo-1', '{{input}}', 0, 64, 't') RETURNING id`,
    [tg.rows[0]!.id, mp.rows[0]!.id],
  );
  const run = await pool.query<{ id: string }>(
    `INSERT INTO eval_runs
       (name, dataset_version_id, target_version_id, concurrency, config_snapshot, reproducibility,
        runner_version, created_by, total_cases, succeeded_cases, status)
     VALUES ($1, $2, $3, 4, '{}'::jsonb, '{}'::jsonb, 'test', 't', $4, $4, 'COMPLETED') RETURNING id`,
    [`run-cal-${Math.random().toString(36).slice(2)}`, dv.rows[0]!.id, tv.rows[0]!.id, scores.length],
  );
  const runId = run.rows[0]!.id;

  const caseKeys: string[] = [];
  for (let i = 0; i < scores.length; i++) {
    const key = `cal-${String(i + 1).padStart(3, '0')}`;
    const dc = await pool.query<{ id: string }>(
      `INSERT INTO dataset_cases (dataset_version_id, case_key, seq, input, metadata)
       VALUES ($1, $2, $3, $4::jsonb, '{}'::jsonb) RETURNING id`,
      [dv.rows[0]!.id, key, i, JSON.stringify({ query: `问题 ${String(i + 1)}` })],
    );
    await pool.query(
      `INSERT INTO eval_case_results
         (eval_run_id, dataset_case_id, case_key, output_text, status, score, passed, latency_ms)
       VALUES ($1, $2, $3, $4, 'OK', $5, $6, 42)`,
      [runId, dc.rows[0]!.id, key, `回答 ${String(i + 1)}`, String(scores[i]), scores[i]! >= 0.6],
    );
    caseKeys.push(key);
  }

  return { runId, caseKeys };
}

beforeAll(async () => {
  ensureTestAuthEnv();
  await dropAndRecreateSchema(process.env['DATABASE_URL']);
  await migrate(process.env['DATABASE_URL']);
});

beforeEach(async () => {
  await resetDatabase(process.env['DATABASE_URL']);
});

afterAll(async () => {
  await restoreSeed(process.env['DATABASE_URL']).catch(() => undefined);
  await closeDb();
});

describe("computeCohensKappa · Cohen's Kappa 数学边界", () => {
  it('零样本（0 条标注）⇒ INSUFFICIENT_DATA 且 kappa = null', () => {
    const res = computeCohensKappa([]);
    expect(res.status).toBe('INSUFFICIENT_DATA');
    expect(res.kappa).toBeNull();
    expect(res.observedAgreement).toBeNull();
    expect(res.expectedAgreement).toBeNull();
    expect(res.labeledCount).toBe(0);
    expect(res.confusionMatrix).toEqual({ tp: 0, fp: 0, fn: 0, tn: 0 });
  });

  it('完美一致（human 与 machine>=0.6 全同向）⇒ COMPUTED 且 kappa = 1', () => {
    const res = computeCohensKappa([
      { score: 0.9, humanLabel: 'good' },
      { score: 0.6, humanLabel: 'good' }, // 0.6 边界计入正类
      { score: 0.59, humanLabel: 'bad' },
      { score: 0.1, humanLabel: 'bad' },
    ]);
    expect(res.status).toBe('COMPUTED');
    expect(res.kappa).toBe(1);
    expect(res.observedAgreement).toBe(1);
    expect(res.confusionMatrix).toEqual({ tp: 2, fp: 0, fn: 0, tn: 2 });
  });

  it('完全相反（human 与 machine>=0.6 全部反相）⇒ COMPUTED 且 kappa = -1', () => {
    const res = computeCohensKappa([
      { score: 0.9, humanLabel: 'bad' },
      { score: 0.8, humanLabel: 'bad' },
      { score: 0.2, humanLabel: 'good' },
      { score: 0.3, humanLabel: 'good' },
    ]);
    expect(res.status).toBe('COMPUTED');
    expect(res.kappa).toBe(-1);
    expect(res.observedAgreement).toBe(0);
    expect(res.expectedAgreement).toBe(0.5);
    expect(res.confusionMatrix).toEqual({ tp: 0, fp: 2, fn: 2, tn: 0 });
  });

  it('零方差（全标 good 且机评全 >= 0.6，分母 1 - Pe == 0）⇒ ZERO_VARIANCE 且 kappa = null', () => {
    const res = computeCohensKappa([
      { score: 0.85, humanLabel: 'good' },
      { score: 0.92, humanLabel: 'good' },
      { score: 0.7, humanLabel: 'good' },
    ]);
    expect(res.status).toBe('ZERO_VARIANCE');
    expect(res.kappa).toBeNull();
    expect(Number.isNaN(res.kappa)).toBe(false);
    expect(res.observedAgreement).toBe(1);
    expect(res.expectedAgreement).toBe(1);
    expect(res.confusionMatrix).toEqual({ tp: 3, fp: 0, fn: 0, tn: 0 });
  });

  it('标准非对称混淆矩阵（tp=3, fp=1, fn=1, tn=5）⇒ Po=0.8, Pe=0.52, kappa=0.583333', () => {
    const pairs = [
      { score: 0.9, humanLabel: 'good' as const },
      { score: 0.8, humanLabel: 'good' as const },
      { score: 0.7, humanLabel: 'good' as const },
      { score: 0.75, humanLabel: 'bad' as const },
      { score: 0.4, humanLabel: 'good' as const },
      { score: 0.5, humanLabel: 'bad' as const },
      { score: 0.3, humanLabel: 'bad' as const },
      { score: 0.2, humanLabel: 'bad' as const },
      { score: 0.1, humanLabel: 'bad' as const },
      { score: 0.0, humanLabel: 'bad' as const },
    ];
    const res = computeCohensKappa(pairs);
    expect(res.status).toBe('COMPUTED');
    expect(res.observedAgreement).toBe(0.8);
    expect(res.expectedAgreement).toBe(0.52);
    expect(res.kappa).toBeCloseTo(0.583333, 5);
  });
});

describe('人工打标与校准 API · 0027 只增不改集成验证', () => {
  it('未授权打标返回 401；合法打标正确写入 0027 列；改标追加新行并按最新计算 Kappa', async () => {
    const { runId, caseKeys } = await seedCompletedRunWithCases([0.9, 0.75, 0.4, 0.2]);

    // 1. 初始零样本
    const initCalRes = await calibrationRoute.GET(new NextRequest(`${BASE}/api/runs/${runId}/calibration`), {
      params: Promise.resolve({ runId }),
    });
    expect(initCalRes.status).toBe(200);
    const initCal = RunCalibrationResponse.parse(await initCalRes.json());
    expect(initCal.status).toBe('INSUFFICIENT_DATA');
    expect(initCal.kappa).toBeNull();
    expect(initCal.scoreableCount).toBe(4);
    expect(initCal.labeledCount).toBe(0);

    // 2. 写鉴权拦截
    const unauth = await humanLabelRoute.POST(
      postLabelReq(runId, caseKeys[0]!, { label: 'good' }, false),
      { params: Promise.resolve({ runId, caseKey: caseKeys[0]! }) },
    );
    expect(unauth.status).toBe(401);

    // 3. 写入第 1 条（先打 bad，再改标为 good）验证不可变追加
    const res1a = await humanLabelRoute.POST(
      postLabelReq(runId, caseKeys[0]!, { label: 'bad', note: '误判重标' }),
      { params: Promise.resolve({ runId, caseKey: caseKeys[0]! }) },
    );
    expect(res1a.status).toBe(201);
    const lbl1a = CaseHumanLabel.parse(await res1a.json());
    expect(lbl1a.evalRunId).toBe(runId);
    expect(lbl1a.caseKey).toBe(caseKeys[0]);
    expect(lbl1a.label).toBe('bad');

    const res1b = await humanLabelRoute.POST(
      postLabelReq(runId, caseKeys[0]!, { label: 'good', note: '复核通过' }),
      { params: Promise.resolve({ runId, caseKey: caseKeys[0]! }) },
    );
    expect(res1b.status).toBe(201);

    // 校验 DB 真实保留 2 行不可变记录且写入 0027 三列
    const dbRows = await getPool().query<{
      eval_run_id: string | null;
      case_key: string | null;
      verdict: string | null;
      label: string;
    }>(
      `SELECT eval_run_id, case_key, verdict, label
         FROM case_human_labels
        WHERE eval_run_id = $1 AND case_key = $2
        ORDER BY labeled_at ASC, id ASC`,
      [runId, caseKeys[0]!],
    );
    expect(dbRows.rows).toHaveLength(2);
    expect(dbRows.rows[0]?.verdict).toBe('bad');
    expect(dbRows.rows[1]?.verdict).toBe('good');

    // 4. 给第 2 条也标 good（此时两条都 >=0.6 且都是 good ⇒ ZERO_VARIANCE）
    await humanLabelRoute.POST(
      postLabelReq(runId, caseKeys[1]!, { label: 'good' }),
      { params: Promise.resolve({ runId, caseKey: caseKeys[1]! }) },
    );
    const zvCal = RunCalibrationResponse.parse(
      await (
        await calibrationRoute.GET(new NextRequest(`${BASE}/api/runs/${runId}/calibration`), {
          params: Promise.resolve({ runId }),
        })
      ).json(),
    );
    expect(zvCal.status).toBe('ZERO_VARIANCE');
    expect(zvCal.kappa).toBeNull();
    expect(zvCal.labeledCount).toBe(2);

    // 5. 第 3、4 条标 bad ⇒ 4 条完美一致（kappa = 1）
    await humanLabelRoute.POST(
      postLabelReq(runId, caseKeys[2]!, { label: 'bad' }),
      { params: Promise.resolve({ runId, caseKey: caseKeys[2]! }) },
    );
    await humanLabelRoute.POST(
      postLabelReq(runId, caseKeys[3]!, { label: 'bad' }),
      { params: Promise.resolve({ runId, caseKey: caseKeys[3]! }) },
    );

    const fullCal = RunCalibrationResponse.parse(
      await (
        await calibrationRoute.GET(new NextRequest(`${BASE}/api/runs/${runId}/calibration`), {
          params: Promise.resolve({ runId }),
        })
      ).json(),
    );
    expect(fullCal.status).toBe('COMPUTED');
    expect(fullCal.kappa).toBe(1);
    expect(fullCal.labeledCount).toBe(4);
    expect(fullCal.confusionMatrix).toEqual({ tp: 2, fp: 0, fn: 0, tn: 2 });
    expect(fullCal.labelsByCaseKey).toEqual({
      [caseKeys[0]!]: 'good',
      [caseKeys[1]!]: 'good',
      [caseKeys[2]!]: 'bad',
      [caseKeys[3]!]: 'bad',
    });

    // 6. 验证 /cases 列表与 /cases/[caseKey] 详情回显最新 humanLabel
    const listBody = EvalCaseResultListResponse.parse(
      await (
        await casesRoute.GET(new NextRequest(`${BASE}/api/runs/${runId}/cases?sortBy=caseKey&order=asc`), {
          params: Promise.resolve({ runId }),
        })
      ).json(),
    );
    expect(listBody.items[0]?.humanLabel).toBe('good');
    expect(listBody.items[2]?.humanLabel).toBe('bad');

    const detailBody = CaseDetailResponse.parse(
      await (
        await caseDetailRoute.GET(
          new NextRequest(`${BASE}/api/runs/${runId}/cases/${caseKeys[0]!}`),
          { params: Promise.resolve({ runId, caseKey: caseKeys[0]! }) },
        )
      ).json(),
    );
    expect(detailBody.result.humanLabel).toBe('good');
    expect(detailBody.humanLabel?.label).toBe('good');
    expect(detailBody.humanLabel?.note).toBe('复核通过');
  });

  it('不存在的 runId 或 caseKey 返回 404', async () => {
    const missingRun = '00000000-0000-4000-8000-000000000999';
    const r1 = await humanLabelRoute.POST(
      postLabelReq(missingRun, 'missing-key', { label: 'good' }),
      { params: Promise.resolve({ runId: missingRun, caseKey: 'missing-key' }) },
    );
    expect(r1.status).toBe(404);

    const r2 = await calibrationRoute.GET(new NextRequest(`${BASE}/api/runs/${missingRun}/calibration`), {
      params: Promise.resolve({ runId: missingRun }),
    });
    expect(r2.status).toBe(404);
  });
});
