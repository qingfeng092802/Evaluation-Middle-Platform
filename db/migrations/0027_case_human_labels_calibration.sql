-- 0027 · case_human_labels 扩展校准维度（M7 阶段一，保持只增不改）
-- 事实源：docs/facts/database-schema.md §2.15 + M7 阶段一校准契约
-- 约束：不修改既有 label / severity / note 列及其 CHECK；
--       新增列均允许 NULL，以兼容 T-19 ~ T-22 既有用例插入语句。

ALTER TABLE case_human_labels
  ADD COLUMN eval_run_id uuid REFERENCES eval_runs (id) ON DELETE CASCADE,
  ADD COLUMN case_key    text,
  ADD COLUMN verdict     text;

ALTER TABLE case_human_labels
  ADD CONSTRAINT ck_case_human_labels_case_key_not_blank CHECK (
    case_key IS NULL OR length(btrim(case_key)) > 0
  ),
  ADD CONSTRAINT ck_case_human_labels_verdict CHECK (
    verdict IS NULL OR verdict IN ('good', 'bad')
  );

-- 支撑按 run 快速提取每条 Case 最新有效人工判定（DISTINCT ON / LATERAL）
CREATE INDEX ix_case_human_labels_run_result
  ON case_human_labels (eval_run_id, eval_case_result_id, labeled_at DESC, id DESC);
