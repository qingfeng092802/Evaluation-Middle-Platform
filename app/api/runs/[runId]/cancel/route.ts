/**
 * `POST /api/runs/{runId}/cancel` · 中止评测（`US-014`）。
 *
 * 仅置取消请求位（`cancel_requested_at` 与 `cancel_requested`），不回滚已完成 Case；
 * worker 在每条 Case 执行前检查后中断剩余队列并置 `CANCELLED`。
 * 终态不可再中止，返回 409 `CONFLICT`。
 */
import type { NextRequest } from 'next/server';
import { EvalRun } from '@eval-platform/contracts';
import { handle, ok, readJson, requireAuthenticatedRole } from '@/lib/api/http';
import { cancelRun } from '@/lib/api/services/runs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ runId: string }> },
): Promise<Response> {
  return handle(async () => {
    await requireAuthenticatedRole(req);
    const { runId } = await ctx.params;
    const updated = await cancelRun(runId, await readJson(req));
    return ok(EvalRun, updated, 202);
  });
}
