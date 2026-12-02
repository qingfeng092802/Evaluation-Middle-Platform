/**
 * 人工盲评与人机一致性校准（Cohen's Kappa）纯函数核。
 *
 * 刻意独立在纯 TS 模块（零 DB/网络依赖），确保单测毫秒级锁死数学边界：
 *  - 零样本（N=0）⇒ INSUFFICIENT_DATA，kappa=null；
 *  - 零方差（1 - Pe == 0）⇒ ZERO_VARIANCE，kappa=null，绝不返回 NaN / Infinity；
 *  - 机评正类判定统一以 `score >= threshold`（默认 0.6）。
 */
import type {
  CalibrationConfusionMatrix,
  CalibrationStatus,
  HumanLabelValue,
} from '@eval-platform/contracts';

export const DEFAULT_CALIBRATION_THRESHOLD = 0.6;

export interface CalibrationPair {
  readonly score: number;
  readonly humanLabel: HumanLabelValue;
}

export interface KappaResult {
  readonly status: CalibrationStatus;
  readonly kappa: number | null;
  readonly observedAgreement: number | null;
  readonly expectedAgreement: number | null;
  readonly labeledCount: number;
  readonly confusionMatrix: CalibrationConfusionMatrix;
}

function round6(value: number): number {
  return Number(value.toFixed(6));
}

/** 计算二分类 Cohen's Kappa（人工 good/bad vs 机评 score >= threshold）。 */
export function computeCohensKappa(
  pairs: readonly CalibrationPair[],
  threshold: number = DEFAULT_CALIBRATION_THRESHOLD,
): KappaResult {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;

  for (const p of pairs) {
    const humanPos = p.humanLabel === 'good';
    const machinePos = p.score >= threshold;
    if (humanPos && machinePos) tp += 1;
    else if (!humanPos && machinePos) fp += 1;
    else if (humanPos && !machinePos) fn += 1;
    else tn += 1;
  }

  const n = tp + fp + fn + tn;
  const confusionMatrix: CalibrationConfusionMatrix = { tp, fp, fn, tn };

  if (n === 0) {
    return {
      status: 'INSUFFICIENT_DATA',
      kappa: null,
      observedAgreement: null,
      expectedAgreement: null,
      labeledCount: 0,
      confusionMatrix,
    };
  }

  const po = (tp + tn) / n;
  const pe = ((tp + fp) * (tp + fn) + (fn + tn) * (fp + tn)) / (n * n);
  const denom = 1 - pe;

  if (Math.abs(denom) < 1e-12) {
    return {
      status: 'ZERO_VARIANCE',
      kappa: null,
      observedAgreement: round6(po),
      expectedAgreement: round6(pe),
      labeledCount: n,
      confusionMatrix,
    };
  }

  const rawKappa = (po - pe) / denom;
  const clampedKappa = Math.max(-1, Math.min(1, round6(rawKappa)));

  return {
    status: 'COMPUTED',
    kappa: clampedKappa,
    observedAgreement: round6(po),
    expectedAgreement: round6(pe),
    labeledCount: n,
    confusionMatrix,
  };
}
