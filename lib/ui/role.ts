/**
 * 服务端鉴权会话状态同步（替代旧 MVP `X-Role` 本地伪造）。
 *
 * 硬约束：
 *  - 真实角色来自服务端 `HttpOnly` Cookie（`GET /api/auth/session` / `POST /api/auth/session`），
 *    不再读取/写入 `localStorage`，也不允许客户端无密钥切换角色。
 *  - 未解锁时角色为 `null`（只读视图，写接口返回 401）。
 */
import { z } from 'zod';
import { apiDelete, apiGet, apiPost, type ClientOptions } from './client.js';

export type PlatformRole = 'A' | 'B';
export type SessionRole = PlatformRole | null;

const SessionStateSchema = z.object({
  authenticated: z.boolean(),
  role: z.enum(['A', 'B']).nullable(),
});

let current: SessionRole = null;
const listeners = new Set<() => void>();

function updateRole(next: SessionRole): void {
  if (current === next) return;
  current = next;
  for (const fn of listeners) fn();
}

export function getSessionRole(): SessionRole {
  return current;
}

export function subscribeRole(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** 仅用于测试重置内存态；生产代码只能通过 `unlockWithKey` / `lockSession` / `refreshSessionRole` 更新。 */
export function resetSessionRoleState(): void {
  updateRole(null);
}

export async function refreshSessionRole(options?: ClientOptions): Promise<SessionRole> {
  try {
    const res = await apiGet(SessionStateSchema, '/api/auth/session', options);
    const next = res.authenticated ? res.role : null;
    updateRole(next);
    return next;
  } catch {
    return current;
  }
}

export async function unlockWithKey(
  apiKey: string,
  options?: ClientOptions,
): Promise<PlatformRole> {
  const res = await apiPost(SessionStateSchema, '/api/auth/session', {}, {
    ...options,
    headers: {
      ...(options?.headers ?? {}),
      'x-api-key': apiKey.trim(),
    },
  });
  if (!res.authenticated || res.role === null) {
    throw new Error('解锁失败：未获得有效会话角色');
  }
  updateRole(res.role);
  return res.role;
}

export async function lockSession(options?: ClientOptions): Promise<void> {
  try {
    await apiDelete(SessionStateSchema, '/api/auth/session', options);
  } finally {
    updateRole(null);
  }
}
