/**
 * 仓储 · `case_human_labels`（只增不改人工盲评记录，0015 + 0027）。
 *
 * 严格遵循不可变约束：每次打标追加新行（绝不 UPDATE/DELETE），
 * 查询当前判定与校准时按 `(eval_case_result_id)` 取 `labeled_at DESC, id DESC` 最新一条。
 */
import type {
  CaseHumanLabel,
  CaseResultStatus,
  HumanLabelSeverity,
  HumanLabelValue,
} from '@eval-platform/contracts';
import { iso, numOrNull, query, queryOne } from './_client.js';

interface HumanLabelRow {
  id: string;
  eval_run_id: string | null;
  eval_case_result_id: string;
  case_key: string | null;
  label: string;
  verdict: string | null;
  severity: string | null;
  note: string | null;
  labeled_by: string;
  labeled_at: Date;
}

function toHumanLabelView(
  r: HumanLabelRow,
  fallbackRunId?: string,
  fallbackCaseKey?: string,
): CaseHumanLabel {
  const verdict = (r.verdict ?? (r.label === 'good' || r.label === 'bad' ? r.label : null)) as
    | HumanLabelValue
    | null;
  if (verdict !== 'good' && verdict !== 'bad') {
    throw new Error(`标注行 ${r.id} 缺少有效的 good/bad 判定`);
  }
  return {
    id: r.id,
    evalRunId: r.eval_run_id ?? fallbackRunId ?? '',
    evalCaseResultId: r.eval_case_result_id,
    caseKey: r.case_key ?? fallbackCaseKey ?? '',
    label: verdict,
    note: r.note,
    severity: (r.severity as HumanLabelSeverity | null) ?? null,
    labeledBy: r.labeled_by,
    labeledAt: iso(r.labeled_at),
  };
}

/** 追加插入一条人工盲评记录，同时写齐 0027 新增的 `eval_run_id` / `case_key` / `verdict`。 */
export async function insertHumanLabel(p: {
  evalRunId: string;
  evalCaseResultId: string;
  caseKey: string;
  label: HumanLabelValue;
  note?: string | undefined;
  severity?: HumanLabelSeverity | undefined;
  labeledBy: string;
}): Promise<CaseHumanLabel> {
  const row = await queryOne<HumanLabelRow>(
    `INSERT INTO case_human_labels
       (eval_run_id, eval_case_result_id, case_key, label, verdict, severity, note, labeled_by)
     VALUES ($1, $2, $3, $4, $4, $5, $6, $7)
     RETURNING id, eval_run_id, eval_case_result_id, case_key, label, verdict, severity, note, labeled_by, labeled_at`,
    [
      p.evalRunId,
      p.evalCaseResultId,
      p.caseKey,
      p.label,
      p.severity ?? null,
      p.note ?? null,
      p.labeledBy,
    ],
  );
  if (!row) throw new Error('insertHumanLabel 未返回插入行');
  return toHumanLabelView(row, p.evalRunId, p.caseKey);
}

/** 取某条 CaseResult 最新一次有效 good/bad 标注；不存在返回 null。 */
export async function getLatestHumanLabelForCaseResult(
  evalCaseResultId: string,
  runId: string,
  caseKey: string,
): Promise<CaseHumanLabel | null> {
  const row = await queryOne<HumanLabelRow>(
    `SELECT id, eval_run_id, eval_case_result_id, case_key, label, verdict, severity, note, labeled_by, labeled_at
       FROM case_human_labels
      WHERE eval_case_result_id = $1
        AND COALESCE(verdict, CASE WHEN label IN ('good', 'bad') THEN label END) IN ('good', 'bad')
      ORDER BY labeled_at DESC, id DESC
      LIMIT 1`,
    [evalCaseResultId],
  );
  return row ? toHumanLabelView(row, runId, caseKey) : null;
}

export interface RunCalibrationRow {
  readonly caseKey: string;
  readonly status: CaseResultStatus;
  readonly score: number | null;
  readonly humanLabel: HumanLabelValue | null;
}

/** 单次查询取回指定 run 下所有 Case 的机评分与各自最新人工判定。 */
export async function listRunCalibrationInputs(runId: string): Promise<RunCalibrationRow[]> {
  const rows = await query<{
    case_key: string;
    status: string;
    score: string | null;
    human_label: string | null;
  }>(
    `SELECT r.case_key,
            r.status,
            r.score::text AS score,
            latest.verdict AS human_label
       FROM eval_case_results r
       LEFT JOIN LATERAL (
         SELECT COALESCE(l.verdict, CASE WHEN l.label IN ('good', 'bad') THEN l.label END) AS verdict
           FROM case_human_labels l
          WHERE l.eval_case_result_id = r.id
            AND COALESCE(l.verdict, CASE WHEN l.label IN ('good', 'bad') THEN l.label END) IN ('good', 'bad')
          ORDER BY l.labeled_at DESC, l.id DESC
          LIMIT 1
       ) latest ON true
      WHERE r.eval_run_id = $1
      ORDER BY r.case_key ASC`,
    [runId],
  );

  return rows.map((r) => ({
    caseKey: r.case_key,
    status: r.status as CaseResultStatus,
    score: numOrNull(r.score),
    humanLabel:
      r.human_label === 'good' || r.human_label === 'bad'
        ? (r.human_label as HumanLabelValue)
        : null,
  }));
}
