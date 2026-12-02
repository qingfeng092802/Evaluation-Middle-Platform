/**
 * `POST /api/targets/{id}/optimize-prompt`（M7 阶段三 · APO Prompt 自动优化）。
 */
import type { NextRequest } from 'next/server';
import { OptimizePromptResponse } from '@eval-platform/contracts';
import { handle, ok, readJson, requireAuthenticatedRole } from '@/lib/api/http';
import { optimizeTargetPrompt } from '@/lib/api/services/optimize-prompt';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle(async () => {
    await requireAuthenticatedRole(req);
    const { id } = await ctx.params;
    return ok(OptimizePromptResponse, await optimizeTargetPrompt(id, await readJson(req)));
  });
}
