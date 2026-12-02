-- 0028 · eval_case_results 增加 Agent Trace 列（M7 阶段二）
-- 事实源：docs/facts/database-schema.md §2.11 + M7 阶段二契约
-- 约束：仅新增可空 trace jsonb 列，不修改既有行，兼容 0016 不可变触发器。

ALTER TABLE eval_case_results
  ADD COLUMN trace jsonb;
