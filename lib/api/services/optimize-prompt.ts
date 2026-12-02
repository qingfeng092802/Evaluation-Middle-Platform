/**
 * M7 阶段三 · Prompt 自动优化 APO 服务（`POST /api/targets/{id}/optimize-prompt`）。
 */
import type {
  OptimizePromptAnalysis,
  OptimizePromptRequest,
  OptimizePromptResponse,
} from '@eval-platform/contracts';
import {
  OptimizePromptAnalysis as OptimizePromptAnalysisSchema,
  OptimizePromptRequest as OptimizePromptRequestSchema,
  OptimizePromptResponse as OptimizePromptResponseSchema,
  Uuid,
} from '@eval-platform/contracts';
import { type ChatMessage } from '../../gateway/index.js';
import { extractJsonText } from '../../operators/json-schema.js';
import { BadRequestError, GatewayUnavailableError } from '../http.js';
import { resolvePlatformLlmChat, type LlmChatFn } from './llm-chat.js';
import { getTargetOrThrow } from './targets.js';

function formatInputPayload(input: OptimizePromptRequest['regressedCase']['input']): string {
  return typeof input === 'string' ? input : JSON.stringify(input, null, 2);
}

function buildOptimizeMessages(
  originalPrompt: string,
  regressed: OptimizePromptRequest['regressedCase'],
): ChatMessage[] {
  const details = [
    `【当前 Prompt】\n${originalPrompt}`,
    '',
    `【退化样本${regressed.caseKey ? ` (${regressed.caseKey})` : ''}】`,
    `- 输入：\n${formatInputPayload(regressed.input)}`,
    `- 当前输出：\n${regressed.output ?? '（无输出）'}`,
    ...(regressed.baselineOutput !== undefined && regressed.baselineOutput !== null
      ? [`- 基线参照输出：\n${regressed.baselineOutput}`]
      : []),
    `- 标准参考答案：\n${regressed.reference ?? '（未提供参考答案）'}`,
    ...(regressed.baselineScore !== undefined || regressed.currentScore !== undefined
      ? [
          `- 得分变化：基线 ${String(regressed.baselineScore ?? '—')} -> 当前 ${String(regressed.currentScore ?? '—')}`,
        ]
      : []),
  ].join('\n');

  return [
    {
      role: 'system',
      content: [
        '你是一名资深的企业级 Prompt 工程师，负责根据评测退化 Badcase 精准诊断 Prompt 缺陷并给出可直接投产的改进版本。',
        '优化要求：',
        '1. 保留原 Prompt 中所有模板变量占位符（例如 {{input}}、{{context}} 等）；',
        '2. 针对输出与标准答案之间的偏差，增加明确的格式、边界或逻辑约束；',
        '3. 只返回合法 JSON 对象，禁止输出任何 Markdown 外层解释，格式严格如下：',
        '{"optimizedPrompt":"改进后的完整 Prompt","analysis":{"summary":"一句话核心总结，如：发现模型遗漏了 JSON 格式要求，已加强约束。","rootCause":"退化根本原因诊断","changes":["具体改动点 1","具体改动点 2"]}}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: details,
    },
  ];
}

function parseOptimizeOutput(content: string): {
  optimizedPrompt: string;
  analysis: OptimizePromptAnalysis;
} {
  const extracted = extractJsonText(content) ?? content.trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted);
  } catch (err) {
    throw new GatewayUnavailableError(`大模型未返回合法 JSON：${(err as Error).message}`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new GatewayUnavailableError('大模型返回的优化结果不是 JSON 对象');
  }

  const obj = parsed as Record<string, unknown>;
  const optimizedPromptRaw =
    obj['optimizedPrompt'] ?? obj['optimized_prompt'] ?? obj['prompt'];
  if (typeof optimizedPromptRaw !== 'string' || optimizedPromptRaw.trim() === '') {
    throw new GatewayUnavailableError('大模型返回缺少有效的 optimizedPrompt 字段');
  }

  const rawAnalysis = obj['analysis'];
  let analysis: OptimizePromptAnalysis;
  if (typeof rawAnalysis === 'string' && rawAnalysis.trim() !== '') {
    analysis = OptimizePromptAnalysisSchema.parse({
      summary: rawAnalysis.trim(),
      rootCause: rawAnalysis.trim(),
      changes: [rawAnalysis.trim()],
    });
  } else if (typeof rawAnalysis === 'object' && rawAnalysis !== null && !Array.isArray(rawAnalysis)) {
    const a = rawAnalysis as Record<string, unknown>;
    const summary =
      typeof a['summary'] === 'string' && a['summary'].trim() !== ''
        ? a['summary'].trim()
        : typeof a['rootCause'] === 'string' && a['rootCause'].trim() !== ''
          ? a['rootCause'].trim()
          : '已根据退化样本优化约束';
    const rootCause =
      typeof a['rootCause'] === 'string' && a['rootCause'].trim() !== ''
        ? a['rootCause'].trim()
        : summary;
    const rawChanges = Array.isArray(a['changes'])
      ? a['changes'].filter((item): item is string => typeof item === 'string' && item.trim() !== '')
      : [];
    const changes = rawChanges.length > 0 ? rawChanges : [summary];
    analysis = OptimizePromptAnalysisSchema.parse({ summary, rootCause, changes });
  } else {
    throw new GatewayUnavailableError('大模型返回缺少有效的结构化 analysis 字段');
  }

  return {
    optimizedPrompt: optimizedPromptRaw.trim(),
    analysis,
  };
}

export async function optimizeTargetPrompt(
  targetIdRaw: string,
  rawBody: unknown,
  deps?: { readonly chat?: LlmChatFn },
): Promise<OptimizePromptResponse> {
  const targetId = Uuid.parse(targetIdRaw);
  const body = OptimizePromptRequestSchema.parse(rawBody);
  const target = await getTargetOrThrow(targetId);

  const versionPrompt =
    target.currentVersion?.config.kind === 't1_prompt'
      ? target.currentVersion.config.promptTemplate
      : undefined;
  const originalPrompt = (body.originalPrompt ?? versionPrompt ?? '').trim();
  if (originalPrompt === '') {
    throw new BadRequestError('当前 Target 未配置 Prompt 模板，请手动提供 originalPrompt');
  }

  const chat =
    deps?.chat ??
    (await resolvePlatformLlmChat({
      modelProviderId: body.modelProviderId,
      modelId: body.modelId,
      preferStrongEnvModel: true,
    }));

  const outcome = await chat({
    messages: buildOptimizeMessages(originalPrompt, body.regressedCase),
    temperature: 0.2,
    maxTokens: 2048,
    jsonMode: true,
  });

  if (!outcome.ok) {
    throw new GatewayUnavailableError(`Prompt 自动优化失败：${outcome.message}`);
  }

  const { optimizedPrompt, analysis } = parseOptimizeOutput(outcome.content);

  return OptimizePromptResponseSchema.parse({
    targetId: target.id,
    originalPrompt,
    optimizedPrompt,
    analysis,
    modelId: outcome.modelId,
    tokensIn: outcome.tokensIn,
    tokensOut: outcome.tokensOut,
  });
}
