/**
 * Drizzle 镜像 · 前端崩溃异常落库日志（`frontend_error_logs`，0029）。
 */
import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const frontendErrorLogs = pgTable(
  'frontend_error_logs',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    message: text('message').notNull(),
    stack: text('stack'),
    componentStack: text('component_stack'),
    pathname: text('pathname').notNull().default('/'),
    digest: text('digest'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    ckMessageNotBlank: check(
      'ck_frontend_error_logs_message_not_blank',
      sql`length(btrim(${t.message})) > 0`,
    ),
    ixCreatedAt: index('ix_frontend_error_logs_created_at').on(t.createdAt.desc()),
  }),
);
