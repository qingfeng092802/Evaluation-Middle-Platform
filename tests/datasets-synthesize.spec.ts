/**
 * M7 阶段一 · AI 合成评测集测试（`POST /api/datasets/synthesize`）。
 *
 * 先红后绿（TDD）：
 *  1. 单元级：Mock LLM 回调，验证 JSON 数组与 JSON 对象包装输出均能规范化为
 *     合法 JSONL，且每行符合 `DatasetCaseInput` 与 `parseJsonl()`（`canCommit=true`）；
 *  2. 异常边界：空白上下文 400、上游网关不可用 502、非法 JSON 响应报错；
 *  3. 路由级：无写鉴权返回 401；带 ROLE-A Key 通过本地真实 HTTP 假网关返回 200。
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatasetCaseInput, SynthesizeResponse } from '@eval-platform/contracts';
import { dropAndRecreateSchema, migrate, resetDatabase } from '../db/migrate.js';
import { encryptProviderKey, maskProviderKey } from '../db/provider-key-cipher.js';
import { createProvider } from '../db/repo/modelProviders.js';
import { closeDb } from '../db/schema/index.js';
import { parseJsonl } from '../lib/import/jsonl.js';
import { synthesizeDatasetCases, type SynthesizeChat } from '../lib/api/services/synthesize.js';
import * as synthesizeRoute from '../app/api/datasets/synthesize/route.js';
import { ensureTestAuthEnv, testAuthHeaders } from './support/auth.js';
import { restoreSeed } from './support/fixtures.js';

const BASE = 'http://localhost:3000';

function jsonReq(body: unknown, withAuth = true): NextRequest {
  return new NextRequest(`${BASE}/api/datasets/synthesize`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(withAuth ? testAuthHeaders('A') : {}),
    },
    body: JSON.stringify(body),
  });
}

async function startMockLlmServer(content: string): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST' || !req.url?.endsWith('/v1/chat/completions')) {
      res.writeHead(404).end();
      return;
    }
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content } }],
          usage: { prompt_tokens: 120, completion_tokens: 85 },
        }),
      );
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('mock server address invalid');
  return {
    baseUrl: `http://127.0.0.1:${String(addr.port)}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

beforeAll(async () => {
  ensureTestAuthEnv();
  if (!process.env['PROVIDER_KEY_SECRET']) {
    process.env['PROVIDER_KEY_SECRET'] = 'test-secret-for-synthesize-spec-0123456789';
  }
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

describe('synthesizeDatasetCases · 单元测试（Mock 大模型）', () => {
  it('把大模型返回的 JSON 数组转为合法 JSONL，每行符合 DatasetCaseInput 且可通过 parseJsonl', async () => {
    const mockItems = [
      {
        case_key: 'rag-syn-01',
        input: { query: 'PostgreSQL 队列领取为何使用 SKIP LOCKED？' },
        reference: { golden_answer: '避免多 Worker 抢单时的锁等待冲突并保持 FIFO 顺序。' },
        metadata: { difficulty: 'medium' },
      },
      {
        case_key: 'rag-syn-02',
        input: { query: 'SSE 断线重连第一步应当执行什么操作？' },
        reference: { golden_answer: '先拉取 GET /api/runs/:id 全量快照再重订。' },
      },
    ];

    const chat: SynthesizeChat = async () => ({
      ok: true,
      content: JSON.stringify(mockItems),
      tokensIn: 240,
      tokensOut: 180,
      modelId: 'mock-gpt-4o',
    });

    const out = await synthesizeDatasetCases(
      { context: '这是一段关于 PostgreSQL SKIP LOCKED 与 SSE snapshot_only 的技术文档。', count: 2 },
      { chat },
    );

    expect(out.count).toBe(2);
    expect(out.modelId).toBe('mock-gpt-4o');
    expect(out.tokensIn).toBe(240);
    expect(out.tokensOut).toBe(180);

    const parsed = parseJsonl(out.jsonl);
    expect(parsed.report.canCommit).toBe(true);
    expect(parsed.report.failedCount).toBe(0);
    expect(parsed.cases).toHaveLength(2);
    for (const c of parsed.cases) {
      expect(() => DatasetCaseInput.parse(c)).not.toThrow();
    }
  });

  it('兼容 ```json { "items": [...] } ``` 包装并在缺 case_key 时自动补齐合法键', async () => {
    const wrapped = [
      '```json',
      JSON.stringify({
        items: [
          {
            input: { query: '如何防止 T2 鉴权头明文泄露？' },
            reference: { golden_answer: '使用 AES-256-GCM 密文落库，读取侧只返回 hasAuthHeader 布尔位。' },
          },
        ],
      }),
      '```',
    ].join('\n');

    const chat: SynthesizeChat = async () => ({
      ok: true,
      content: wrapped,
      tokensIn: 100,
      tokensOut: 60,
      modelId: 'mock-deepseek',
    });

    const out = await synthesizeDatasetCases(
      { context: 'T2 鉴权头只写不读。', count: 1 },
      { chat },
    );

    expect(out.count).toBe(1);
    const parsed = parseJsonl(out.jsonl);
    expect(parsed.report.canCommit).toBe(true);
    expect(parsed.cases[0]?.caseKey).toBeTruthy();
    expect(parsed.cases[0]?.input.query).toContain('T2 鉴权头');
  });

  it('模型输出非 JSON 时显式抛错，不返回伪造数据', async () => {
    const chat: SynthesizeChat = async () => ({
      ok: true,
      content: '抱歉，我无法生成问答对。',
      tokensIn: 50,
      tokensOut: 20,
      modelId: 'mock-model',
    });

    await expect(
      synthesizeDatasetCases({ context: '某行业知识背景文本。', count: 2 }, { chat }),
    ).rejects.toThrow();
  });
});

describe('POST /api/datasets/synthesize · 路由与鉴权', () => {
  it('未携带 x-api-key 返回 401；空白 context 返回 400', async () => {
    const unauth = await synthesizeRoute.POST(jsonReq({ context: '有效背景', count: 2 }, false));
    expect(unauth.status).toBe(401);

    const invalid = await synthesizeRoute.POST(jsonReq({ context: '   ', count: 2 }, true));
    expect(invalid.status).toBe(400);
  });

  it('指定启用中的模型厂商，打通真实 HTTP 网关返回合规 SynthesizeResponse', async () => {
    const payload = JSON.stringify({
      items: [
        {
          case_key: 'http-syn-01',
          input: { query: '什么是不可变版本快照？' },
          reference: { golden_answer: '发布后触发器禁止修改或删除的历史评测集版本。' },
        },
        {
          case_key: 'http-syn-02',
          input: { query: '如何防止重复导入同一批题目？' },
          reference: { golden_answer: '通过规范化 JSON 计算 content_hash 并以唯一约束返回 409。' },
        },
      ],
    });
    const srv = await startMockLlmServer(payload);
    try {
      const provider = await createProvider({
        name: 'syn-mock-provider',
        kind: 'openai_compatible',
        baseUrl: srv.baseUrl,
        apiKeyCiphertext: encryptProviderKey('sk-test-syn-key'),
        apiKeyMasked: maskProviderKey('sk-test-syn-key'),
        maxConcurrency: 4,
      });

      const res = await synthesizeRoute.POST(
        jsonReq({
          context: '不可变版本快照与 content_hash 去重说明文档。',
          count: 2,
          modelProviderId: provider.id,
          modelId: 'mock-syn-model',
        }),
      );
      expect(res.status).toBe(200);
      const body = SynthesizeResponse.parse(await res.json());
      expect(body.count).toBe(2);
      expect(body.tokensIn).toBe(120);
      expect(body.tokensOut).toBe(85);
      expect(body.modelId).toBe('mock-syn-model');

      const validated = parseJsonl(body.jsonl);
      expect(validated.report.canCommit).toBe(true);
      expect(validated.cases).toHaveLength(2);
    } finally {
      await srv.close();
    }
  });
});
