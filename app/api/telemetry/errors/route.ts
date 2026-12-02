import type { NextRequest } from 'next/server';
import {
  FrontendErrorReportRequest,
  FrontendErrorReportResponse,
} from '@eval-platform/contracts';
import { BadRequestError, handle, ok } from '@/lib/api/http';
import { redactSensitiveText } from '@/lib/telemetry/sanitize';
import { insertFrontendError } from '@/db/repo/frontendErrors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_TELEMETRY_BODY_BYTES = 16 * 1024;

/**
 * `POST /api/telemetry/errors` —— 前端全局 ErrorBoundary 静默上报入口。
 *
 * - 由后端服务侧写入 `frontend_error_logs`，落库前执行凭据字段脱敏与长度截断；
 * - 响应仅返回 `{ accepted: true, errorId }`，绝不回传堆栈或内部错误明细；
 * - 不提供未鉴权的公开读取接口。
 */
export async function POST(req: NextRequest): Promise<Response> {
  return handle(async () => {
    const rawText = await req.text();
    if (Buffer.byteLength(rawText, 'utf8') > MAX_TELEMETRY_BODY_BYTES) {
      throw new BadRequestError('错误上报体积超限（上限 16KB）');
    }
    if (rawText.trim() === '') {
      throw new BadRequestError('请求体不能为空');
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText) as unknown;
    } catch {
      throw new BadRequestError('请求体不是合法 JSON');
    }

    const parsed = FrontendErrorReportRequest.parse(rawJson);
    const userAgentRaw = req.headers.get('user-agent');

    const errorId = await insertFrontendError({
      message: redactSensitiveText(parsed.message, 2000),
      stack:
        parsed.stack === undefined || parsed.stack === null
          ? null
          : redactSensitiveText(parsed.stack, 8000),
      componentStack:
        parsed.componentStack === undefined || parsed.componentStack === null
          ? null
          : redactSensitiveText(parsed.componentStack, 4000),
      pathname: parsed.pathname.slice(0, 512),
      digest:
        parsed.digest === undefined || parsed.digest === null
          ? null
          : parsed.digest.slice(0, 128),
      userAgent:
        userAgentRaw === null ? null : redactSensitiveText(userAgentRaw, 512),
    });

    return ok(FrontendErrorReportResponse, { accepted: true, errorId }, 201);
  }, { method: req.method });
}
