/**
 * `tool_sequence_match` 算子（M7 阶段二）。
 *
 * 规则：
 *  - 若端点未返回 Agent Trace（`ctx.trace === null` / `undefined`），返回 `score: null`、
 *    `passed: null`（表示未配置/不适用，由 `composeCaseScore` 从总分分母跳过，不冒充 0 分）；
 *  - 否则抽取实际轨迹中 `type === 'tool_call'` 且 `status === 'success'` 的工具名称序列，
 *    按出现顺序校验是否包含 `expectedTools` 预期子序列（命中返回 1.0，否则返回 0.0）。
 */
import type {
  OperatorContext,
  OperatorScore,
  ToolSequenceMatchConfig,
} from '@eval-platform/contracts';
import { type ConfigurableOperator } from './shared.js';

function isSubsequence(actual: readonly string[], expected: readonly string[]): boolean {
  let j = 0;
  for (let i = 0; i < actual.length && j < expected.length; i += 1) {
    if (actual[i] === expected[j]) {
      j += 1;
    }
  }
  return j === expected.length;
}

export const toolSequenceMatchOperator: ConfigurableOperator<ToolSequenceMatchConfig> = {
  key: 'tool_sequence_match',
  kind: 'rule',
  requiresRetrieval: false,

  async score(
    ctx: OperatorContext,
    config: ToolSequenceMatchConfig,
  ): Promise<OperatorScore> {
    const base = {
      key: 'tool_sequence_match',
      kind: 'rule' as const,
      passed: null,
      threshold: null,
      weight: 1,
    };

    if (ctx.trace === null || ctx.trace === undefined) {
      return {
        ...base,
        score: null,
        reason: '未返回 Agent Trace，工具序列校验未启用（未配置）',
      };
    }

    const succeededTools: string[] = [];
    for (const step of ctx.trace) {
      if (step.type === 'tool_call' && step.status === 'success') {
        succeededTools.push(step.toolName);
      }
    }

    const matched = isSubsequence(succeededTools, config.expectedTools);
    return {
      ...base,
      score: matched ? 1 : 0,
      reason: matched
        ? `成功工具调用序列命中预期 [${config.expectedTools.join(', ')}]（共 ${succeededTools.length} 步成功）`
        : `预期工具子序列 [${config.expectedTools.join(', ')}]，实际成功序列 [${succeededTools.join(', ')}]`,
    };
  },
};
