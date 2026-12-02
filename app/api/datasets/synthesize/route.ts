/**
 * `POST /api/datasets/synthesize`（M7 阶段一 · `PG-05`）。
 *
 * 接收一段行业背景/岗位 JD/RAG 上下文，调用真实大模型生成结构化问答对 JSONL 与 token 统计。
 */
import type { NextRequest } from 'next/server';
import { SynthesizeResponse } from '@eval-platform/contracts';
import { handle, ok, readJson, requireAuthenticatedRole } from '@/lib/api/http';
import { synthesizeDatasetCases } from '@/lib/api/services/synthesize';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest): Promise<Response> {
  return handle(async () => {
    await requireAuthenticatedRole(req);
    const body = await readJson(req);
    return ok(SynthesizeResponse, await synthesizeDatasetCases(body));
  });
}
