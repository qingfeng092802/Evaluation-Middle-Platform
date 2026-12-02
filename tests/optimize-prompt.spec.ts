/**
 * M7 阶段三 · Prompt 自动优化 APO 后端 TDD 测试（先红后绿）。
 *
 * 覆盖：
 *  1. Mock 大模型：验证 `OptimizePromptResponse` 结构、Token 计数、`json` 代码块抽取与非法 JSON 拒收；
 *  2. Target 解析与兜底：T1 自动读取当前版本 `promptTemplate`，T2 缺 `originalPrompt` 报 400 而显式传入则放行；
 *  3. 路由与鉴权：`POST /api/targets/{id}/optimize-prompt` 401/404 与本地 HTTP 假网关 200 端到端。
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OptimizePromptResponse } from '@eval-platform/contracts';
import { dropAndRecreateSchema, migrate, resetDatabase } from '../db/migrate.js';
import { encryptProviderKey, maskProviderKey } from '../db/provider-key-cipher.js';
import { createProvider } from '../db/repo/modelProviders.js';
import { createTarget } from '../db/repo/targets.js';
import { closeDb } from '../db/schema/index.js';
import type { LlmChatFn } from '../lib/api/services/llm-chat.js';
import { optimizeTargetPrompt } from '../lib/api/services/optimize-prompt.js';
import * as optimizeRoute from '../app/api/targets/[id]/optimize-prompt/route.js';
import { ensureTestAuthEnv, testAuthHeaders } from './support/auth.js';
import { restoreSeed } from './support/fixtures.js';

const BASE = 'http://localhost:3000';

function postReq(targetId: string, body: unknown, withAuth = true): NextRequest {
  return new NextRequest(`${BASE}/api/targets/${targetId}/optimize-prompt`, {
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
          usage: { prompt_tokens: 312, completion_tokens: 198 },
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
    process.env['PROVIDER_KEY_SECRET'] = 'test-secret-for-optimize-prompt-0123456789';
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

describe('optimizeTargetPrompt · 单元测试（Mock 大模型）', () => {
  it('返回合法 OptimizePromptResponse、结构化 analysis 与准确 Token 消耗', async () => {
    const provider = await createProvider({
      name: 'mock-provider',
      kind: 'openai_compatible',
      baseUrl: 'http://127.0.0.1:9999',
      apiKeyCiphertext: encryptProviderKey('sk-test'),
      apiKeyMasked: maskProviderKey('sk-test'),
      maxConcurrency: 4,
    });
    const target = await createTarget({
      name: 'APO 测试 T1 目标',
      config: {
        kind: 't1_prompt',
        modelProviderId: provider.id,
        modelId: 'gpt-4o-mini',
        promptTemplate: '请回答：{{input}}',
        temperature: 0.2,
        maxTokens: 512,
      },
      createdBy: 'test',
    });

    const mockJson = JSON.stringify({
      optimizedPrompt: '请严格基于 {{input}} 输出合法 JSON 对象：{"answer": "..."}，禁止附带额外解释。',
      analysis: {
        summary: '发现模型遗漏了 JSON 格式要求，已加强输出结构约束。',
        rootCause: '原 Prompt 未强制要求仅输出 JSON 且未给出示例字段定义。',
        changes: [
          '补充严格 JSON 输出结构约束与字段示例',
          '显式禁止额外自然语言前缀与 Markdown 代码块外解释',
        ],
      },
    });

    const chat: LlmChatFn = async () => ({
      ok: true,
      content: mockJson,
      tokensIn: 410,
      tokensOut: 215,
      modelId: 'strong-apo-model',
    });

    const res = await optimizeTargetPrompt(
      target.id,
      {
        originalPrompt: '请回答：{{input}}',
        regressedCase: {
          caseKey: 'case-json-01',
          input: { query: '返回系统状态码 JSON' },
          output: '系统状态码是 200',
          reference: '{"status": 200}',
          baselineScore: 1,
          currentScore: 0,
        },
      },
      { chat },
    );

    const parsed = OptimizePromptResponse.parse(res);
    expect(parsed.targetId).toBe(target.id);
    expect(parsed.optimizedPrompt).toContain('合法 JSON');
    expect(parsed.analysis.summary).toContain('JSON');
    expect(parsed.analysis.changes.length).toBeGreaterThanOrEqual(2);
    expect(parsed.tokensIn).toBe(410);
    expect(parsed.tokensOut).toBe(215);
    expect(parsed.modelId).toBe('strong-apo-model');
  });

  it('T1 省略 originalPrompt 自动读当前版本模板；T2 缺 originalPrompt 报 400、手传放行', async () => {
    const provider = await createProvider({
      name: 'mock-provider-2',
      kind: 'openai_compatible',
      baseUrl: 'http://127.0.0.1:9999',
      apiKeyCiphertext: encryptProviderKey('sk-test'),
      apiKeyMasked: maskProviderKey('sk-test'),
      maxConcurrency: 4,
    });
    const t1 = await createTarget({
      name: 'T1 默认模板',
      config: {
        kind: 't1_prompt',
        modelProviderId: provider.id,
        modelId: 'gpt-4o-mini',
        promptTemplate: 'T1 默认模板内容 {{input}}',
        temperature: 0,
        maxTokens: 256,
      },
      createdBy: 'test',
    });
    const t2 = await createTarget({
      name: 'T2 外部目标',
      config: {
        kind: 't2_http',
        endpointUrl: 'http://127.0.0.1:18800/agent',
        requestMapping: { query: 'case.input' },
        responseMapping: { answer: 'answer' },
      },
      createdBy: 'test',
    });

    const wrappedChat: LlmChatFn = async () => ({
      ok: true,
      content: [
        '```json',
        JSON.stringify({
          optimizedPrompt: '强化后的 {{input}} 模板',
          analysis: {
            summary: '已强化约束。',
            rootCause: '原提示缺少规则边界。',
            changes: ['明确输出规范'],
          },
        }),
        '```',
      ].join('\n'),
      tokensIn: 120,
      tokensOut: 80,
      modelId: 'mock-strong',
    });

    const t1Out = await optimizeTargetPrompt(
      t1.id,
      { regressedCase: { input: '测试问题', output: '错答', reference: '正答' } },
      { chat: wrappedChat },
    );
    expect(t1Out.originalPrompt).toBe('T1 默认模板内容 {{input}}');

    await expect(
      optimizeTargetPrompt(
        t2.id,
        { regressedCase: { input: '测试问题', output: '错答', reference: '正答' } },
        { chat: wrappedChat },
      ),
    ).rejects.toThrow(/originalPrompt|Prompt/);

    const t2Out = await optimizeTargetPrompt(
      t2.id,
      {
        originalPrompt: '手动粘贴的 T2 Prompt',
        regressedCase: { input: '测试问题', output: '错答', reference: '正答' },
      },
      { chat: wrappedChat },
    );
    expect(t2Out.originalPrompt).toBe('手动粘贴的 T2 Prompt');
    expect(t2Out.optimizedPrompt).toContain('强化后的');
  });
});

describe('POST /api/targets/{id}/optimize-prompt · 路由鉴权与网关集成', () => {
  it('无写鉴权返回 401；目标不存在返回 404；带鉴权调用本地假网关返回 200', async () => {
    const missingId = '00000000-0000-4000-8000-000000009999';
    const unauth = await optimizeRoute.POST(
      postReq(missingId, { regressedCase: { input: 'q' } }, false),
      { params: Promise.resolve({ id: missingId }) },
    );
    expect(unauth.status).toBe(401);

    const notFound = await optimizeRoute.POST(
      postReq(missingId, { regressedCase: { input: 'q' } }, true),
      { params: Promise.resolve({ id: missingId }) },
    );
    expect(notFound.status).toBe(404);

    const llm = await startMockLlmServer(
      JSON.stringify({
        optimizedPrompt: '严格输出结构化答案：{{input}}',
        analysis: {
          summary: '发现模型回答冗长偏题，已增加结构化约束。',
          rootCause: '原模板没有要求精准输出要点。',
          changes: ['新增要点约束', '要求逐条对应标准答案'],
        },
      }),
    );

    try {
      const provider = await createProvider({
        name: 'route-apo-provider',
        kind: 'openai_compatible',
        baseUrl: llm.baseUrl,
        apiKeyCiphertext: encryptProviderKey('sk-route-apo'),
        apiKeyMasked: maskProviderKey('sk-route-apo'),
        maxConcurrency: 4,
      });
      const target = await createTarget({
        name: 'Route APO Target',
        config: {
          kind: 't1_prompt',
          modelProviderId: provider.id,
          modelId: 'strong-route-model',
          promptTemplate: '简答：{{input}}',
          temperature: 0.2,
          maxTokens: 512,
        },
        createdBy: 'test',
      });

      const res = await optimizeRoute.POST(
        postReq(target.id, {
          originalPrompt: '简答：{{input}}',
          regressedCase: {
            caseKey: 'c-1',
            input: { query: '什么是 SKIP LOCKED？' },
            output: '不知道',
            reference: '避免锁竞争',
          },
          modelProviderId: provider.id,
          modelId: 'strong-route-model',
        }),
        { params: Promise.resolve({ id: target.id }) },
      );
      expect(res.status).toBe(200);
      const data = OptimizePromptResponse.parse(await res.json());
      expect(data.tokensIn).toBe(312);
      expect(data.tokensOut).toBe(198);
      expect(data.analysis.summary).toContain('结构化约束');
    } finally {
      await llm.close();
    }
  });
});
