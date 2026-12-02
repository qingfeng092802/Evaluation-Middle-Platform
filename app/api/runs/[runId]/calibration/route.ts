/**
 * `GET /api/runs/{runId}/calibration`（M7 阶段一 · `PG-03`）。
 *
 * 计算当前运行的人机一致性 Cohen's Kappa 系数（人工 good/bad vs 机评 score >= 0.6）。
 */
import type { NextRequest } from 'next/server';
import { RunCalibrationResponse } from '@eval-platform/contracts';
import { handle, ok } from '@/lib/api/http';
import { getRunCalibration } from '@/lib/api/services/runs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ runId: string }> },
): Promise<Response> {
  return handle(async () => {
    const { runId } = await ctx.params;
    return ok(RunCalibrationResponse, await getRunCalibration(runId));
  });
}
