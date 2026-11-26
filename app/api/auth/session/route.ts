/**
 * `GET/POST/DELETE /api/auth/session` —— 顶栏 Key 解锁会话接口（HttpOnly Cookie）。
 *
 * - `GET`   ：只读查询当前会话角色（不泄露密钥；未解锁返回 `{ authenticated: false, role: null }`）。
 * - `POST`  ：经 `middleware.ts` 与 `requireAuthenticatedRole` 校验 `x-api-key` 后签发
 *             `HttpOnly` + `SameSite=Lax` HMAC 签名 Cookie（不信任任何 `x-role` 头）。
 * - `DELETE`：校验会话后吊销 Cookie（恢复未解锁态）。
 */
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  issueSessionCookieValue,
  resolveAuthenticatedRole,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
} from '@/lib/api/auth';
import { handle, ok, requireAuthenticatedRole } from '@/lib/api/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SessionState = z.object({
  authenticated: z.boolean(),
  role: z.enum(['A', 'B']).nullable(),
});

export async function GET(req: NextRequest): Promise<Response> {
  return handle(async () => {
    const role = await resolveAuthenticatedRole(req);
    return ok(SessionState, { authenticated: role !== null, role });
  });
}

export async function POST(req: NextRequest): Promise<Response> {
  return handle(async () => {
    const role = await requireAuthenticatedRole(req);
    const token = await issueSessionCookieValue(role);
    const res = ok(SessionState, { authenticated: true, role });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_TTL_SECONDS,
      secure: req.nextUrl.protocol === 'https:',
    });
    return res;
  });
}

export async function DELETE(req: NextRequest): Promise<Response> {
  return handle(async () => {
    await requireAuthenticatedRole(req);
    const res = ok(SessionState, { authenticated: false, role: null });
    res.cookies.set(SESSION_COOKIE_NAME, '', {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
      secure: req.nextUrl.protocol === 'https:',
    });
    return res;
  });
}
