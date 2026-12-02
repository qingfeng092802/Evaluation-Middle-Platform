/**
 * 共享大模型网关调用解析器（供 M7 阶段一 AI 合成与阶段三 APO 共用，避免重复解析逻辑）。
 *
 * 优先级：
 *  1. 显式指定 `modelProviderId`；
 *  2. `preferStrongEnvModel` 时先检查 `.env` 强模型专用覆盖（`APO_*` / `STRONG_MODEL_ID` / `SCNET_STRONG_MODEL_ID`）；
 *  3. 平台活跃的非 fixture 模型厂商；
 *  4. `.env` 中的 `SCNET_*` / `REAL_PROVIDER_*` 凭据。
 */
import { listPricesByProvider } from '../../../db/repo/modelPrices.js';
import {
  getProviderForExecution,
  getProviderView,
  listProviderViews,
} from '../../../db/repo/modelProviders.js';
import { FIXTURE_PROVIDER } from '../../../db/seed/fixture-provider.js';
import { chatComplete, type ChatMessage } from '../../gateway/index.js';
import { chatTargetFromEnv } from '../../gateway/target.js';
import { BadRequestError, GatewayUnavailableError, NotFoundError } from '../http.js';

export type LlmChatOutcome =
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

export type LlmChatFn = (req: {
  readonly messages: readonly ChatMessage[];
  readonly temperature: number;
  readonly maxTokens: number;
  readonly jsonMode: boolean;
}) => Promise<LlmChatOutcome>;

function pickStrongEnvModelId(overrideModelId?: string): string {
  return (
    overrideModelId ??
    process.env['APO_MODEL_ID'] ??
    process.env['SCNET_STRONG_MODEL_ID'] ??
    process.env['STRONG_MODEL_ID'] ??
    process.env['SCNET_MODEL_ID'] ??
    process.env['REAL_PROVIDER_MODEL_ID'] ??
    ''
  ).trim();
}

function pickEnvModelCredentials(opts: {
  overrideModelId?: string | undefined;
  preferStrongEnvModel?: boolean | undefined;
}): {
  baseUrl: string;
  apiKey: string;
  modelId: string;
} | null {
  const baseUrl = (
    (opts.preferStrongEnvModel ? process.env['APO_BASE_URL'] : undefined) ??
    process.env['SCNET_BASE_URL'] ??
    process.env['REAL_PROVIDER_BASE_URL'] ??
    ''
  ).trim();
  const apiKey = (
    (opts.preferStrongEnvModel ? process.env['APO_API_KEY'] : undefined) ??
    process.env['SCNET_API_KEY'] ??
    process.env['REAL_PROVIDER_API_KEY'] ??
    ''
  ).trim();
  const modelId = opts.preferStrongEnvModel
    ? pickStrongEnvModelId(opts.overrideModelId)
    : (
        opts.overrideModelId ??
        process.env['SCNET_MODEL_ID'] ??
        process.env['REAL_PROVIDER_MODEL_ID'] ??
        ''
      ).trim();
  if (baseUrl === '' || apiKey === '' || modelId === '') return null;
  return { baseUrl, apiKey, modelId };
}

export function makeGatewayLlmChat(opts: {
  baseUrl: string;
  apiKey: string;
  modelId: string;
}): LlmChatFn {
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

export async function resolvePlatformLlmChat(opts: {
  modelProviderId?: string | undefined;
  modelId?: string | undefined;
  preferStrongEnvModel?: boolean | undefined;
}): Promise<LlmChatFn> {
  if (opts.modelProviderId !== undefined) {
    const view = await getProviderView(opts.modelProviderId);
    if (!view) throw new NotFoundError('指定的模型厂商不存在');
    const exec = await getProviderForExecution(opts.modelProviderId);
    if (!exec) throw new BadRequestError('指定模型厂商未启用或缺少 baseUrl');

    const prices = await listPricesByProvider(exec.id);
    const modelId = (
      opts.modelId ??
      prices[0]?.modelId ??
      process.env['SCNET_MODEL_ID'] ??
      'gpt-4o-mini'
    ).trim();
    return makeGatewayLlmChat({ baseUrl: exec.baseUrl, apiKey: exec.apiKey, modelId });
  }

  // 若显式配了 APO_BASE_URL + APO_API_KEY + APO_MODEL_ID 强模型直连，优先采用
  if (
    opts.preferStrongEnvModel &&
    process.env['APO_BASE_URL']?.trim() &&
    process.env['APO_API_KEY']?.trim()
  ) {
    const strongEnv = pickEnvModelCredentials({
      overrideModelId: opts.modelId,
      preferStrongEnvModel: true,
    });
    if (strongEnv) return makeGatewayLlmChat(strongEnv);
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
        opts.modelId ??
        (opts.preferStrongEnvModel ? pickStrongEnvModelId() : undefined) ??
        prices[0]?.modelId ??
        process.env['SCNET_MODEL_ID'] ??
        ''
      ).trim();
      if (modelId !== '') {
        return makeGatewayLlmChat({ baseUrl: exec.baseUrl, apiKey: exec.apiKey, modelId });
      }
    }
  }

  const fromEnv = pickEnvModelCredentials({
    overrideModelId: opts.modelId,
    preferStrongEnvModel: opts.preferStrongEnvModel,
  });
  if (fromEnv) {
    return makeGatewayLlmChat(fromEnv);
  }

  throw new GatewayUnavailableError(
    '未配置可用大模型：请在 .env 配置 SCNET_* 凭据或启用非 fixture 模型厂商',
  );
}
