import { NextResponse, type NextRequest } from 'next/server';
import { MetricsJsonResponse } from '@eval-platform/contracts';
import { constantTimeEqual } from '@/lib/api/auth';
import { handle, ok, UnauthorizedError } from '@/lib/api/http';
import { collectMetricsJson, renderPrometheusMetrics } from '@/lib/metrics/index';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * `GET /api/metrics` —— Prometheus 指标与结构化 JSON 双格式导出端点。
 *
 * - 无需双 Key 写鉴权（GET 默认放行）；若环境变量 `METRICS_BEARER_TOKEN` 非空，
 *   则强制要求请求头携带匹配的 `Authorization: Bearer <token>`。
 * - 默认返回 Prometheus `text/plain; version=0.0.4; charset=utf-8`；
 *   当 `Accept` 请求头包含 `application/json` 时返回结构化 JSON 快照。
 */
export async function GET(req: NextRequest): Promise<Response> {
  return handle(async () => {
    const expectedToken = (process.env['METRICS_BEARER_TOKEN'] ?? '').trim();
    if (expectedToken !== '') {
      const authHeader = req.headers.get('authorization') ?? '';
      const matched = /^Bearer\s+(.+)$/i.exec(authHeader);
      const candidate = matched?.[1]?.trim() ?? '';
      if (candidate === '' || !(await constantTimeEqual(candidate, expectedToken))) {
        throw new UnauthorizedError('未授权：缺少或无效的 METRICS_BEARER_TOKEN');
      }
    }

    const accept = (req.headers.get('accept') ?? '').toLowerCase();
    if (accept.includes('application/json')) {
      const snapshot = await collectMetricsJson();
      return ok(MetricsJsonResponse, snapshot);
    }

    const { body, contentType } = await renderPrometheusMetrics();
    return new NextResponse(body, {
      status: 200,
      headers: {
        'content-type': contentType,
        'cache-control': 'no-store',
      },
    });
  }, { method: req.method });
}
