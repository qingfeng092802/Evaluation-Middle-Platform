import { NextResponse, type NextRequest } from 'next/server';
import {
  isAuthBypassApiPath,
  isWriteMethod,
  resolveAuthenticatedRole,
} from '@/lib/api/auth';

export const config = {
  matcher: ['/api/:path*'],
};

/**
 * 全站 API 写操作鉴权代理（Next.js 16 `proxy.ts`，阶段二安全防线）。
 *
 * 规则：
 *  1. `GET` / `HEAD` / `OPTIONS` 默认放行（`/api/gates/results/*` 由路由内验 `X-Callback-Token`）；
 *  2. 白名单写路径 `/api/integrations/github/webhook`（HMAC-SHA256）与 `/api/gates/results/*` 放行；
 *  3. 其余所有 `/api/*` 写操作（`POST`/`PUT`/`PATCH`/`DELETE`）必须通过 `x-api-key` 或有效
 *     `HttpOnly` 会话 Cookie 校验；未配置 Key 或校验失败均 fail-closed 返回标准 401 信封。
 */
export async function proxy(req: NextRequest): Promise<Response> {
  if (!isWriteMethod(req.method)) {
    return NextResponse.next();
  }

  const { pathname } = req.nextUrl;
  if (isAuthBypassApiPath(pathname)) {
    return NextResponse.next();
  }

  const role = await resolveAuthenticatedRole(req);
  if (role === null) {
    return NextResponse.json(
      {
        error: {
          code: 'UNAUTHORIZED',
          message: '未授权：请提供有效 x-api-key 或先完成 Key 解锁',
          requestId: globalThis.crypto.randomUUID(),
        },
      },
      { status: 401 },
    );
  }

  return NextResponse.next();
}
