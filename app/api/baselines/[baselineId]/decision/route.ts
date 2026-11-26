/**
 * `POST /api/baselines/{baselineId}/decision` · 确认 / 驳回（`US-020`，仅 ROLE-B）。
 *
 * ## 角色约定（阶段二安全加固）
 * 角色由服务端校验 `x-api-key` 或 HttpOnly 会话 Cookie 映射（不再信任 `X-Role` 请求头）。
 * 本路由**仅 ROLE-B**（`PLATFORM_ADMIN_KEY`）：未认证 → 401 `UNAUTHORIZED`；
 * 非 B（含 ROLE-A 与伪造 `X-Role: B`）→ 403 `FORBIDDEN`。
 *
 * ## 流转与冲突（数据库当裁判，仓储/路由层不重复实现）
 * - `trg_baselines_guard`（0016）：已裁定（CONFIRMED/REJECTED）的行不可 re-decide，
 *   触发器 RAISE 由 `handle()` 统一翻译成 409 `IMMUTABLE_VIOLATION`；
 * - 确认时同集已有 CONFIRMED → `ux_baselines_one_confirmed` 唯一冲突 →
 *   409 `CONFLICT`（双基线拦截，`BL-1`）；
 * - `note` 语义（裁定 2）：payload 携带 `note` 则覆盖，未携带则保留提名理由；
 * - 基线不存在 → 404（openapi 响应清单未穷举，与 `providers/{id}` 等详情路由同约定）。
 */
import type { NextRequest } from 'next/server';
import { Baseline } from '@eval-platform/contracts';
import { handle, ok, readJson, requireAuthenticatedRole } from '@/lib/api/http';
import { decideBaseline } from '@/lib/api/services/baselines';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ baselineId: string }> },
): Promise<Response> {
  return handle(async () => {
    await requireAuthenticatedRole(req, 'B');
    const { baselineId } = await ctx.params;
    return ok(Baseline, await decideBaseline(baselineId, await readJson(req)));
  });
}
