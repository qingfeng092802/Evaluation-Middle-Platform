DROP INDEX IF EXISTS ix_case_human_labels_run_result;
ALTER TABLE case_human_labels DROP CONSTRAINT IF EXISTS ck_case_human_labels_verdict;
ALTER TABLE case_human_labels DROP CONSTRAINT IF EXISTS ck_case_human_labels_case_key_not_blank;
ALTER TABLE case_human_labels DROP COLUMN IF EXISTS verdict;
ALTER TABLE case_human_labels DROP COLUMN IF EXISTS case_key;
ALTER TABLE case_human_labels DROP COLUMN IF EXISTS eval_run_id;
