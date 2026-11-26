/**
 * 真实 T1 大模型端到端首跑脚本（打破本地 Fixture 闭环，实测真实 LLM 响应与成本入库）。
 *
 * 用法（三件套 `npm run dev:all` 运行中）：
 *   npx tsx scripts/e2e-real-t1.ts
 *
 * 环境变量（读取根 `.env`，优先级 `REAL_PROVIDER_*` → `SCNET_*`）：
 *   - `PLATFORM_API_KEY`           写接口鉴权（阶段二必配）
 *   - `REAL_PROVIDER_API_KEY` 或 `SCNET_API_KEY`
 *   - `REAL_PROVIDER_BASE_URL` 或 `SCNET_BASE_URL`
 *   - `REAL_PROVIDER_MODEL_ID` 或 `SCNET_MODEL_ID`
 *   - `REAL_INPUT_PRICE_PER_1K` / `REAL_OUTPUT_PRICE_PER_1K`（可选，缺省使用参考单价以便核算 cost_target）
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(join(HERE, '..', '.env'));
} catch {
  // 无 .env 时沿用当前 shell 环境变量
}

const BASE = process.env['E2E_BASE'] ?? 'http://127.0.0.1:3000';
const PLATFORM_KEY = (process.env['PLATFORM_API_KEY'] ?? '').trim();

const PROVIDER_NAME = (process.env['REAL_PROVIDER_NAME'] ?? 'SCNet Token Plan').trim();
const REAL_BASE_URL = (
  process.env['REAL_PROVIDER_BASE_URL'] ??
  process.env['SCNET_BASE_URL'] ??
  ''
).trim();
const REAL_API_KEY = (
  process.env['REAL_PROVIDER_API_KEY'] ??
  process.env['SCNET_API_KEY'] ??
  ''
).trim();
const REAL_MODEL_ID = (
  process.env['REAL_PROVIDER_MODEL_ID'] ??
  process.env['SCNET_MODEL_ID'] ??
  ''
).trim();

const DEFAULT_INPUT_PRICE = 0.002;
const DEFAULT_OUTPUT_PRICE = 0.008;

function parsePrice(envName: string, fallback: number): { value: number; fromEnv: boolean } {
  const raw = (process.env[envName] ?? '').trim();
  if (raw === '') return { value: fallback, fromEnv: false };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`${envName} 必须是非负数字（当前：${raw}）`);
  }
  return { value: n, fromEnv: true };
}

async function j(path: string, init?: RequestInit): Promise<any> {
  const isWrite = (init?.method ?? 'GET').toUpperCase() !== 'GET';
  const authHeader = isWrite && PLATFORM_KEY !== '' ? { 'x-api-key': PLATFORM_KEY } : {};
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...authHeader,
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(`${init?.method ?? 'GET'} ${path} → ${String(res.status)}: ${JSON.stringify(body)}`);
  }
  return body;
}

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`断言失败：${msg}`);
  console.log(`  ✓ ${msg}`);
}

const REAL_CASES_JSONL = [
  JSON.stringify({
    case_key: 'real-t1-001',
    input: { query: '请只用一句简洁中文解释什么是回归测试（regression testing）。' },
    reference: { golden_answer: '回归测试用于验证代码修改未破坏既有功能。' },
  }),
  JSON.stringify({
    case_key: 'real-t1-002',
    input: { query: '请计算 17 * 23，并只返回一行结果，格式为：ANSWER=数字。' },
    reference: { golden_answer: 'ANSWER=391' },
  }),
].join('\n');

async function main(): Promise<void> {
  if (REAL_API_KEY === '' || REAL_BASE_URL === '' || REAL_MODEL_ID === '') {
    console.log(
      '[e2e-real-t1] 未检测到完整真实模型环境变量，需配置真实 Key 后运行：\n' +
        '  请在 .env 中配置以下任意一组变量：\n' +
        '    SCNET_BASE_URL / SCNET_API_KEY / SCNET_MODEL_ID\n' +
        '    或 REAL_PROVIDER_BASE_URL / REAL_PROVIDER_API_KEY / REAL_PROVIDER_MODEL_ID',
    );
    process.exitCode = 1;
    return;
  }

  if (PLATFORM_KEY === '') {
    console.log('[e2e-real-t1] 未检测到 PLATFORM_API_KEY，请在 .env 中配置后运行（写接口强制鉴权）。');
    process.exitCode = 1;
    return;
  }

  // 1. 确认平台服务可达
  try {
    await j('/api/providers');
  } catch (err) {
    throw new Error(`无法连接平台 ${BASE}，请先运行 npm run dev:all（详情：${(err as Error).message}）`);
  }
  console.log(`  ✓ 平台服务就绪：${BASE}`);

  // 2. 创建或复用真实 Provider（加密落库，绝不打印 apiKey 明文）
  const providers = (await j('/api/providers')) as {
    items: Array<{ id: string; name: string; baseUrl: string | null; isActive: boolean; apiKeyMasked: string }>;
  };
  let provider = providers.items.find((p) => p.name === PROVIDER_NAME);
  if (provider === undefined) {
    provider = await j('/api/providers', {
      method: 'POST',
      body: JSON.stringify({
        name: PROVIDER_NAME,
        kind: 'openai_compatible',
        baseUrl: REAL_BASE_URL,
        apiKey: REAL_API_KEY,
        maxConcurrency: 4,
      }),
    });
    console.log(`  ✓ 创建厂商「${PROVIDER_NAME}」(${provider!.id}, mask=${provider!.apiKeyMasked})`);
  } else {
    provider = await j(`/api/providers/${provider.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        baseUrl: REAL_BASE_URL,
        apiKey: REAL_API_KEY,
        isActive: true,
      }),
    });
    console.log(`  ✓ 复用并激活厂商「${PROVIDER_NAME}」(${provider!.id}, mask=${provider!.apiKeyMasked})`);
  }

  // 3. 录入单价（model_prices：成本口径唯一事实源）
  const inPrice = parsePrice('REAL_INPUT_PRICE_PER_1K', DEFAULT_INPUT_PRICE);
  const outPrice = parsePrice('REAL_OUTPUT_PRICE_PER_1K', DEFAULT_OUTPUT_PRICE);
  await j('/api/prices', {
    method: 'POST',
    body: JSON.stringify({
      modelProviderId: provider!.id,
      modelId: REAL_MODEL_ID,
      displayName: REAL_MODEL_ID,
      inputPricePer1k: inPrice.value,
      outputPricePer1k: outPrice.value,
      currency: 'CNY',
    }),
  });
  console.log(
    `  ✓ 已录入单价（${inPrice.fromEnv || outPrice.fromEnv ? 'env 配置' : '参考单价'}）：` +
      `input=${String(inPrice.value)} CNY/1K, output=${String(outPrice.value)} CNY/1K`,
  );

  // 4. 连通性探针（真实调用 /v1/models 与 /v1/chat/completions）
  const probe = (await j(`/api/providers/${provider!.id}/probe`, {
    method: 'POST',
    body: JSON.stringify({ modelId: REAL_MODEL_ID }),
  })) as { status: string; latencyMs: number | null; errorMessage: string | null };
  assert(
    probe.status === 'OK',
    `Provider 连通性探针通过（status=${probe.status}, latencyMs=${String(probe.latencyMs)}, error=${String(probe.errorMessage)}）`,
  );

  // 5. 创建或复用短名 T1 Target（兼顾 /runs 列宽约束）
  const targetName = 'scnet-t1';
  const targets = (await j('/api/targets?limit=50')) as {
    items: Array<{ id: string; name: string; currentVersion: { id: string } | null }>;
  };
  let target = targets.items.find((t) => t.name === targetName);
  if (target === undefined) {
    target = await j('/api/targets', {
      method: 'POST',
      body: JSON.stringify({
        name: targetName,
        config: {
          kind: 't1_prompt',
          modelProviderId: provider!.id,
          modelId: REAL_MODEL_ID,
          promptTemplate: '{{input}}',
          temperature: 0,
          maxTokens: 128,
        },
      }),
    });
    console.log(`  ✓ 创建 T1 目标 ${targetName}（version=${target!.currentVersion!.id}）`);
  } else {
    target = await j(`/api/targets/${target.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        config: {
          kind: 't1_prompt',
          modelProviderId: provider!.id,
          modelId: REAL_MODEL_ID,
          promptTemplate: '{{input}}',
          temperature: 0,
          maxTokens: 128,
        },
      }),
    });
    console.log(`  ✓ 更新 T1 目标 ${targetName}（version=${target!.currentVersion!.id}）`);
  }

  // 6. 创建或复用短名评测集并确保包含当前样本版本
  const dsName = 'T1 真栈验收集';
  const dsList = (await j('/api/datasets?limit=50')) as { items: Array<{ id: string; name: string }> };
  let dataset = dsList.items.find((d) => d.name === dsName);
  if (dataset === undefined) {
    dataset = await j('/api/datasets', {
      method: 'POST',
      body: JSON.stringify({ name: dsName, description: '真实大模型 T1 首跑验收集' }),
    });
  }
  const versionsRes = (await j(`/api/datasets/${dataset!.id}/versions`)) as {
    items: Array<{ id: string; versionNo: number }>;
  };
  let versionId = versionsRes.items[0]?.id;
  if (versionId === undefined) {
    const imported = await j(`/api/datasets/${dataset!.id}/imports`, {
      method: 'POST',
      body: JSON.stringify({ content: REAL_CASES_JSONL, format: 'jsonl', source: 'import' }),
    });
    versionId = imported.id as string;
    console.log(`  ✓ 导入评测样本生成 v${String(imported.versionNo)}（2 条真实问答）`);
  } else {
    console.log(`  ✓ 复用评测集「${dsName}」v${String(versionsRes.items[0]!.versionNo)}`);
  }

  // 7. preflight 校验
  const pre = await j(`/api/runs/preflight?datasetVersionId=${versionId!}&evaluatorKeys=regex`);
  assert(pre.canStart === true, `preflight 通过（blockers=${JSON.stringify(pre.blockers)}）`);

  // 8. 发起真实 Run 并轮询至终态
  const run = await j('/api/runs', {
    method: 'POST',
    body: JSON.stringify({
      name: 'T1 真实首跑',
      datasetVersionId: versionId,
      targetVersionId: target!.currentVersion!.id,
      concurrency: 2,
      evaluators: [
        {
          config: { key: 'regex', pattern: '391|回归|功能|测试', caseSensitive: false, shouldMatch: true },
          weight: 1,
        },
      ],
    }),
  });
  console.log(`  → 已发起真实 T1 Run: ${String(run.id)}（初始状态 ${String(run.status)}）`);

  let detail = run;
  for (let i = 0; i < 120 && (detail.status === 'PENDING' || detail.status === 'RUNNING'); i++) {
    await new Promise((r) => setTimeout(r, 1000));
    detail = await j(`/api/runs/${String(run.id)}`);
  }
  assert(
    detail.status === 'COMPLETED',
    `真实 T1 Run 进入终态 COMPLETED（实际 ${String(detail.status)}）`,
  );

  // 9. 拉取 Case 明细与逐条真实输出
  const cases = (await j(`/api/runs/${String(run.id)}/cases?limit=50&sortBy=caseKey&order=asc`)) as {
    items: Array<{ caseKey: string; status: string; score: number | null; tokensIn: number | null; tokensOut: number | null; latencyMs: number | null }>;
  };

  console.log('\n==================== 真实 T1 评测结果汇总 ====================');
  console.log(`run_id       = ${String(detail.id)}`);
  console.log(`model        = ${REAL_MODEL_ID} (${PROVIDER_NAME})`);
  console.log(`status       = ${String(detail.status)}`);
  console.log(`scoreOverall = ${String(detail.metrics.scoreOverall)}`);
  console.log(`tokens_in    = ${String(detail.metrics.tokensInTotal)}`);
  console.log(`tokens_out   = ${String(detail.metrics.tokensOutTotal)}`);
  console.log(`cost_target  = ${String(detail.metrics.costTarget)} CNY`);
  console.log(`cost_total   = ${String(detail.metrics.costTotal)} CNY`);
  console.log(`latency_p50  = ${String(detail.metrics.latencyP50Ms)} ms`);

  for (const item of cases.items) {
    const cDetail = (await j(
      `/api/runs/${String(run.id)}/cases/${encodeURIComponent(item.caseKey)}`,
    )) as {
      result: {
        status: string;
        score: number | null;
        tokensIn: number;
        tokensOut: number;
        costTarget: number;
        latencyMs: number | null;
        outputText: string | null;
      };
    };
    const r = cDetail.result;
    console.log('\n--- Case:', item.caseKey, '---');
    console.log('status     :', r.status, '| score:', r.score);
    console.log(
      'tokens     : in =',
      r.tokensIn,
      ', out =',
      r.tokensOut,
      '| costTarget =',
      r.costTarget,
      'CNY | latencyMs =',
      r.latencyMs,
    );
    console.log('output     :', r.outputText);
  }
  console.log('==============================================================');
}

main().catch((err: unknown) => {
  console.error('[e2e-real-t1] 失败：', err);
  process.exitCode = 1;
});
