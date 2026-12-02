-- 0029 · 前端异常监控落地日志表（阶段二可观测性）
-- 用途：仅由后端服务层通过 POST /api/telemetry/errors 写入，不向终端用户暴露查询。

CREATE TABLE IF NOT EXISTS frontend_error_logs (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  message         text        NOT NULL,
  stack           text,
  component_stack text,
  pathname        text        NOT NULL DEFAULT '/',
  digest          text,
  user_agent      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_frontend_error_logs_message_not_blank CHECK (length(btrim(message)) > 0)
);

CREATE INDEX IF NOT EXISTS ix_frontend_error_logs_created_at
  ON frontend_error_logs (created_at DESC);
