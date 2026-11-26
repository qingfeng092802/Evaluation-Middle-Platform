/**
 * 客户端鉴权状态与请求头安全单测（替代旧 `X-Role` 模拟）。
 *
 * 锁死三件事：
 *  1. `lib/ui/client.ts` 不再向任何请求注入 `x-role` 头，默认携带 `credentials: 'same-origin'`；
 *  2. `unlockWithKey` 通过 `POST /api/auth/session`（`x-api-key` 头）换取角色并通知订阅者；
 *  3. `lockSession` / `refreshSessionRole` 走真实服务端接口同步，不再读/写 `localStorage`。
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  getSessionRole,
  lockSession,
  refreshSessionRole,
  resetSessionRoleState,
  subscribeRole,
  unlockWithKey,
} from '../lib/ui/role.js';
import { apiGet, apiPost } from '../lib/ui/client.js';

const OK = z.object({ ok: z.boolean() });

beforeEach(() => {
  resetSessionRoleState();
});

describe('session role 状态机（无 localStorage 伪造）', () => {
  it('默认未解锁（null）', () => {
    expect(getSessionRole()).toBeNull();
  });

  it('unlockWithKey 调 POST /api/auth/session 带 x-api-key，成功后更新状态并通知订阅者', async () => {
    const seen: Array<'A' | 'B' | null> = [];
    const off = subscribeRole(() => seen.push(getSessionRole()));
    let capturedHeaders: Record<string, string> | undefined;
    let capturedUrl = '';
    const fakeFetch = ((url: string | URL, init: RequestInit) => {
      capturedUrl = String(url);
      capturedHeaders = init.headers as Record<string, string>;
      return Promise.resolve(
        new Response(JSON.stringify({ authenticated: true, role: 'B' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }) as unknown as typeof fetch;

    const role = await unlockWithKey('admin-key-sample', { fetchImpl: fakeFetch });
    expect(role).toBe('B');
    expect(capturedUrl).toBe('/api/auth/session');
    expect(capturedHeaders?.['x-api-key']).toBe('admin-key-sample');
    expect(capturedHeaders?.['x-role']).toBeUndefined();
    expect(getSessionRole()).toBe('B');
    expect(seen).toEqual(['B']);

    off();
  });

  it('lockSession 调 DELETE /api/auth/session 并回到未解锁态', async () => {
    const fakeUnlock = (() =>
      Promise.resolve(
        new Response(JSON.stringify({ authenticated: true, role: 'A' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )) as unknown as typeof fetch;
    await unlockWithKey('a-key', { fetchImpl: fakeUnlock });
    expect(getSessionRole()).toBe('A');

    let methodUsed = '';
    const fakeLock = ((_url: string | URL, init: RequestInit) => {
      methodUsed = init.method ?? '';
      return Promise.resolve(
        new Response(JSON.stringify({ authenticated: false, role: null }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }) as unknown as typeof fetch;
    await lockSession({ fetchImpl: fakeLock });
    expect(methodUsed).toBe('DELETE');
    expect(getSessionRole()).toBeNull();
  });

  it('refreshSessionRole 同步 GET /api/auth/session 的服务端角色', async () => {
    const fakeGet = (() =>
      Promise.resolve(
        new Response(JSON.stringify({ authenticated: true, role: 'A' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )) as unknown as typeof fetch;
    const role = await refreshSessionRole({ fetchImpl: fakeGet });
    expect(role).toBe('A');
    expect(getSessionRole()).toBe('A');
  });
});

describe('client 请求头安全防线', () => {
  function fakeCapture(captured: { headers?: unknown; credentials?: unknown }): typeof fetch {
    return ((_url: string | URL, init: RequestInit) => {
      captured.headers = init.headers;
      captured.credentials = init.credentials;
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }) as unknown as typeof fetch;
  }

  it('GET 与 POST 都不发送 x-role 头，并显式带 credentials=same-origin', async () => {
    const getCap: { headers?: unknown; credentials?: unknown } = {};
    await apiGet(OK, '/api/x', { fetchImpl: fakeCapture(getCap) });
    expect((getCap.headers as Record<string, string>)['x-role']).toBeUndefined();
    expect(getCap.credentials).toBe('same-origin');

    const postCap: { headers?: unknown; credentials?: unknown } = {};
    await apiPost(OK, '/api/x', { foo: 1 }, { fetchImpl: fakeCapture(postCap) });
    expect((postCap.headers as Record<string, string>)['x-role']).toBeUndefined();
    expect(postCap.credentials).toBe('same-origin');
  });
});
