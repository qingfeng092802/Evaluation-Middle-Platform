/**
 * AI 合成评测集服务（M7 阶段一 · `POST /api/datasets/synthesize`）。
 *
 * 复用 `lib/gateway` 真实大模型通路与 `lib/import` 解析/校验器：
 * 1. 优先用指定 `modelProviderId`，其次平台活跃非 fixture 厂商，最后回退 `.env` `SCNET_*`；
 * 2. 要求模型输出结构化 JSON，抽取出问答对数组并逐条过 `DatasetCaseInput` 校验；
 * 3. 序列化为可被 `POST /api/datasets/imports/validate` 直接通过的 JSONL 字符串。
 */
import type { SynthesizeRequest, SynthesizeResponse } from '@eval-platform/contracts';
import {
  DatasetCaseInput,
  SynthesizeRequest as SynthesizeRequestSchema,
} from '@eval-platform/contracts';
import { listPricesByProvider } from '../../../db/repo/modelPrices.js';
import {
  getProviderForExecution,
  getProviderView,
  listProviderViews,
} from '../../../db/repo/modelProviders.js';
import { FIXTURE_PROVIDER } from '../../../db/seed/fixture-provider.js';
import { chatComplete, type ChatMessage } from '../../gateway/index.js';
import { chatTargetFromEnv } from '../../gateway/target.js';
import { toCaseInput, validateCaseInput } from '../../import/common.js';
import { parseJsonl } from '../../import/jsonl.js';
import { extractJsonText } from '../../operators/json-schema.js';
import { BadRequestError, GatewayUnavailableError, NotFoundError } from '../http.js';

export type SynthesizeChatOutcome =
  | {
      readonly ok: true;
      readonly content: string;
      readonly tokensIn: number;
      readonly tokensOut: number;
      readonly modelId: string;
    }
  | {
      readonly ok: false;
      readonly message: string;
    };

export type SynthesizeChat = (req: {
  readonly messages: readonly ChatMessage[];
  readonly temperature: number;
  readonly maxTokens: number;
  readonly jsonMode: boolean;
}) => Promise<SynthesizeChatOutcome>;

function pickEnvModelCredentials(overrideModelId?: string): {
  baseUrl: string;
  apiKey: string;
  modelId: string;
} | null {
  const baseUrl = (
    process.env['SCNET_BASE_URL'] ??
    process.env['REAL_PROVIDER_BASE_URL'] ??
    ''
  ).trim();
  const apiKey = (
    process.env['SCNET_API_KEY'] ??
    process.env['REAL_PROVIDER_API_KEY'] ??
    ''
  ).trim();
  const modelId = (
    overrideModelId ??
    process.env['SCNET_MODEL_ID'] ??
    process.env['REAL_PROVIDER_MODEL_ID'] ??
    ''
  ).trim();
  if (baseUrl === '' || apiKey === '' || modelId === '') return null;
  return { baseUrl, apiKey, modelId };
}

function makeGatewayChat(opts: {
  baseUrl: string;
  apiKey: string;
  modelId: string;
}): SynthesizeChat {
  return async (req) => {
    const target = chatTargetFromEnv({ baseUrl: opts.baseUrl, apiKey: opts.apiKey });
    let outcome = await chatComplete({
      ...target,
      model: opts.modelId,
      messages: req.messages,
      temperature: req.temperature,
      maxTokens: req.maxTokens,
      ...(req.jsonMode ? { extraParams: { response_format: { type: 'json_object' } } } : {}),
    });

    // 部分 OpenAI 兼容网关不支持 response_format=json_object 返回 400 时，降级不带该参数重发一次
    if (!outcome.ok && req.jsonMode && outcome.message.includes('网关返回 400')) {
      outcome = await chatComplete({
        ...target,
        model: opts.modelId,
        messages: req.messages,
        temperature: req.temperature,
        maxTokens: req.maxTokens,
      });
    }

    if (!outcome.ok) {
      return { ok: false, message: outcome.message };
    }
    return {
      ok: true,
      content: outcome.content,
      tokensIn: outcome.tokensIn,
      tokensOut: outcome.tokensOut,
      modelId: opts.modelId,
    };
  };
}

async function resolveSynthesizeChat(body: SynthesizeRequest): Promise<SynthesizeChat> {
  if (body.modelProviderId !== undefined) {
    const view = await getProviderView(body.modelProviderId);
    if (!view) throw new NotFoundError('指定的模型厂商不存在');
    const exec = await getProviderForExecution(body.modelProviderId);
    if (!exec) throw new BadRequestError('指定模型厂商未启用或缺少 baseUrl');

    const prices = await listPricesByProvider(exec.id);
    const modelId = (
      body.modelId ??
      prices[0]?.modelId ??
      process.env['SCNET_MODEL_ID'] ??
      'gpt-4o-mini'
    ).trim();
    return makeGatewayChat({ baseUrl: exec.baseUrl, apiKey: exec.apiKey, modelId });
  }

  const providers = await listProviderViews();
  const active = providers.find(
    (p) => p.isActive && p.name !== FIXTURE_PROVIDER.name && p.baseUrl !== null,
  );
  if (active) {
    const exec = await getProviderForExecution(active.id);
    if (exec) {
      const prices = await listPricesByProvider(exec.id);
      const modelId = (
        body.modelId ??
        prices[0]?.modelId ??
        process.env['SCNET_MODEL_ID'] ??
        ''
      ).trim();
      if (modelId !== '') {
        return makeGatewayChat({ baseUrl: exec.baseUrl, apiKey: exec.apiKey, modelId });
      }
    }
  }

  const fromEnv = pickEnvModelCredentials(body.modelId);
  if (fromEnv) {
    return makeGatewayChat(fromEnv);
  }

  throw new GatewayUnavailableError(
    '未配置可用大模型：请在 .env 配置 SCNET_* 凭据或启用非 fixture 模型厂商',
  );
}

function buildSynthesizeMessages(context: string, count: number): ChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        '你是企业级 AI 评测中台的数据集合成专家。',
        '请严格基于用户提供的行业背景、岗位 JD 或 RAG 知识上下文，生成高区分度的评测问答对。',
        '你必须只返回合法 JSON 对象，禁止输出任何额外说明或 Markdown 废话，格式如下：',
        '{"items":[{"case_key":"syn-001","input":{"query":"具体评测问题"},"reference":{"golden_answer":"准确且可核查的标准参考答案"},"metadata":{"category":"领域标签"}}]}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `请根据以下参考内容生成 ${String(count)} 条高质量评测样本（必须严格围绕原文事实，不得凭空捏造关键参数）：`,
        '',
        context,
      ].join('\n'),
    },
  ];
}

function unwrapItems(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (parsed !== null && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const candidate = obj['items'] ?? obj['cases'] ?? obj['data'];
    if (Array.isArray(candidate)) return candidate;
  }
  throw new GatewayUnavailableError('大模型未返回 JSON 数组或包含 items 数组的对象');
}

function normalizeSynthesizedItem(rawItem: unknown, idx: number): Record<string, unknown> {
  if (rawItem === null || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
    throw new GatewayUnavailableError(`合成第 ${String(idx + 1)} 条样本不是 JSON 对象`);
  }
  const obj = { ...(rawItem as Record<string, unknown>) };
  const rawKey = obj['case_key'] ?? obj['caseKey'];
  const caseKey =
    typeof rawKey === 'string' && rawKey.trim() !== ''
      ? rawKey.trim()
      : `syn-${String(idx + 1).padStart(3, '0')}`;

  const inputRaw = obj['input'];
  const queryFallback = typeof obj['query'] === 'string' ? obj['query'] : undefined;
  const input =
    inputRaw !== null && typeof inputRaw === 'object' && !Array.isArray(inputRaw)
      ? (inputRaw as Record<string, unknown>)
      : queryFallback !== undefined
        ? { query: queryFallback }
        : undefined;

  const refRaw = obj['reference'];
  const answerFallback =
    typeof obj['golden_answer'] === 'string'
      ? obj['golden_answer']
      : typeof obj['answer'] === 'string'
        ? obj['answer']
        : undefined;
  const reference =
    refRaw !== null && typeof refRaw === 'object' && !Array.isArray(refRaw)
      ? (refRaw as Record<string, unknown>)
      : answerFallback !== undefined
        ? { golden_answer: answerFallback }
        : undefined;

  const normalized: Record<string, unknown> = {
    case_key: caseKey,
    input,
    ...(reference === undefined ? {} : { reference }),
    ...(obj['retrieval'] === undefined ? {} : { retrieval: obj['retrieval'] }),
    ...(obj['metadata'] === undefined ? {} : { metadata: obj['metadata'] }),
  };

  const { issues } = validateCaseInput(normalized);
  if (issues.length > 0) {
    throw new GatewayUnavailableError(
      `合成第 ${String(idx + 1)} 条样本未通过格式校验：${issues[0]?.message ?? '字段缺失'}`,
    );
  }
  DatasetCaseInput.parse(toCaseInput(normalized));
  return normalized;
}

/** 执行合成任务，返回经 Platform 导入解析器验证通过的 JSONL 字符串与用量统计。 */
export async function synthesizeDatasetCases(
  raw: unknown,
  deps?: { readonly chat?: SynthesizeChat },
): Promise<SynthesizeResponse> {
  const body = SynthesizeRequestSchema.parse(raw);
  const chat = deps?.chat ?? (await resolveSynthesizeChat(body));

  const outcome = await chat({
    messages: buildSynthesizeMessages(body.context, body.count),
    temperature: 0.3,
    maxTokens: Math.min(4096, Math.max(1024, body.count * 320)),
    jsonMode: true,
  });

  if (!outcome.ok) {
    throw new GatewayUnavailableError(`合成题目失败：${outcome.message}`);
  }

  const extracted = extractJsonText(outcome.content) ?? outcome.content.trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted);
  } catch (err) {
    throw new GatewayUnavailableError(`大模型输出不是合法 JSON：${(err as Error).message}`);
  }

  const items = unwrapItems(parsed);
  if (items.length === 0) {
    throw new GatewayUnavailableError('大模型返回的题目数组为空');
  }

  const lines = items
    .slice(0, body.count)
    .map((item, idx) => JSON.stringify(normalizeSynthesizedItem(item, idx)));
  const jsonl = lines.join('\n');

  const check = parseJsonl(jsonl);
  if (!check.report.canCommit || check.cases.length === 0) {
    throw new GatewayUnavailableError(
      `合成 JSONL 未通过导入校验：${check.report.issues[0]?.message ?? '未知错误'}`,
    );
  }

  return {
    jsonl,
    count: check.cases.length,
    modelId: outcome.modelId,
    tokensIn: outcome.tokensIn,
    tokensOut: outcome.tokensOut,
  };
}
