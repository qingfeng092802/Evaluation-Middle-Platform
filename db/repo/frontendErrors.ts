/**
 * 前端异常监控日志仓储（仅提供服务侧写入接口，绝不向终端用户暴露查询）。
 */
import { getPool } from '../schema/index.js';

export interface InsertFrontendErrorInput {
  readonly message: string;
  readonly stack: string | null;
  readonly componentStack: string | null;
  readonly pathname: string;
  readonly digest: string | null;
  readonly userAgent: string | null;
}

/** 写入一条前端错误记录并返回服务端生成的 UUID。 */
export async function insertFrontendError(input: InsertFrontendErrorInput): Promise<string> {
  const res = await getPool().query<{ id: string }>(
    `INSERT INTO frontend_error_logs
       (message, stack, component_stack, pathname, digest, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [
      input.message,
      input.stack,
      input.componentStack,
      input.pathname,
      input.digest,
      input.userAgent,
    ],
  );
  const row = res.rows[0];
  if (row === undefined) {
    throw new Error('插入 frontend_error_logs 未返回 id');
  }
  return row.id;
}
