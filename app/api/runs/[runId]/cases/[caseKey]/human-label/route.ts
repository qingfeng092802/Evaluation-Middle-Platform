/**
 * `POST /api/runs/{runId}/cases/{caseKey}/human-label`（M7 阶段一 · `PG-03` / `PG-04`）。
 *
 * 写入人工盲评判定（good / bad），严格遵循 `case_human_labels` 只增不改约束（0015 + 0027）。
 */
import type { NextRequest } from 'next/server';
import { CaseHumanLabel } from '@eval-platform/contracts';
import { handle, ok, readJson, requireAuthenticatedRole } from '@/lib/api/http';
import { labelRunCase } from '@/lib/api/services/runs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ runId: string; caseKey: string }> },
): Promise<Response> {
  return handle(async () => {
    await requireAuthenticatedRole(req);
    const { runId, caseKey } = await ctx.params;
    const body = await readJson(req);
    return ok(CaseHumanLabel, await labelRunCase(runId, decodeURIComponent(caseKey), body), 201);
  });
}
