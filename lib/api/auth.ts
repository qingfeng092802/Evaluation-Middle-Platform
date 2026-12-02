/**
 * 双 Key + HttpOnly 会话 Cookie 鉴权内核（Edge Runtime 与 Node.js 通用）。
 *
 * 硬约束：
 *  1. 只使用 Web 标准 API（`crypto.subtle` / `TextEncoder`），不依赖 `node:*` 模块，
 *     以便 Next.js Edge Middleware（`middleware.ts`）与 Node Route Handler 共用唯一实现。
 *  2. 恒定时间比对（SHA-256 归一化后全字节 XOR 累计），防止时序攻击与长度泄露。
 *  3. 未配置密钥时一律 fail-closed（返回 `null` → 401），绝不默认放行。
 *  4. 彻底忽略客户端传入的 `x-role` 请求头；角色仅从校验通过的 Key 或签名 Cookie 映射。
 */

export type AuthRole = 'A' | 'B';

export const SESSION_COOKIE_NAME = 'eval_session';
export const SESSION_TTL_SECONDS = 12 * 60 * 60;

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const encoder = new TextEncoder();

interface SessionPayload {
  readonly role: AuthRole;
  readonly exp: number;
}

function getConfiguredKeys(): { readonly keyA: string; readonly keyB: string } {
  const keyA = (process.env['PLATFORM_API_KEY'] ?? '').trim();
  const keyB = (process.env['PLATFORM_ADMIN_KEY'] ?? '').trim();
  return { keyA, keyB };
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(value));
  return new Uint8Array(digest);
}

/** 常量时间字符串比对：先经 SHA-256 归一化为 32 字节，消除长度分支与早退时序差。 */
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  if (a.length === 0 || b.length === 0) return false;
  const [da, db] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  let diff = 0;
  for (let i = 0; i < da.length; i++) {
    diff |= (da[i] ?? 0) ^ (db[i] ?? 0);
  }
  return diff === 0;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padLen = (4 - (input.length % 4)) % 4;
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  try {
    const binary = atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

async function deriveCookieSigningKey(keyA: string, keyB: string): Promise<CryptoKey> {
  const seed = await sha256Bytes(`eval-session-v1\0${keyA}\0${keyB}`);
  const rawSeed = new Uint8Array(seed);
  return globalThis.crypto.subtle.importKey(
    'raw',
    rawSeed,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

async function signPayload(payloadB64: string, keyA: string, keyB: string): Promise<string> {
  const hmacKey = await deriveCookieSigningKey(keyA, keyB);
  const sig = await globalThis.crypto.subtle.sign('HMAC', hmacKey, encoder.encode(payloadB64));
  return toBase64Url(new Uint8Array(sig));
}

/** 校验 `x-api-key` 明文；始终跑完两把 Key 的恒定时间比对，避免透露角色分支。 */
export async function resolveApiKeyRole(rawKey: string | null): Promise<AuthRole | null> {
  if (rawKey === null) return null;
  const candidate = rawKey.trim();
  const { keyA, keyB } = getConfiguredKeys();
  if (candidate === '' || (keyA === '' && keyB === '')) return null;

  const [matchB, matchA] = await Promise.all([
    keyB !== '' ? constantTimeEqual(candidate, keyB) : Promise.resolve(false),
    keyA !== '' ? constantTimeEqual(candidate, keyA) : Promise.resolve(false),
  ]);

  if (matchB) return 'B';
  if (matchA) return 'A';
  return null;
}

/** 为已验明身份的角色签发服务端签名会话 Cookie 值（绑定当前密钥配置）。 */
export async function issueSessionCookieValue(role: AuthRole): Promise<string> {
  const { keyA, keyB } = getConfiguredKeys();
  if ((role === 'A' && keyA === '') || (role === 'B' && keyB === '')) {
    throw new Error(`未配置 ROLE-${role} 对应的环境变量 Key，拒绝签发会话 Cookie`);
  }
  const payload: SessionPayload = {
    role,
    exp: Date.now() + SESSION_TTL_SECONDS * 1000,
  };
  const payloadB64 = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const sigB64 = await signPayload(payloadB64, keyA, keyB);
  return `${payloadB64}.${sigB64}`;
}

export async function verifySessionToken(token: string | null): Promise<AuthRole | null> {
  if (token === null || token === '') return null;
  const { keyA, keyB } = getConfiguredKeys();
  if (keyA === '' && keyB === '') return null;

  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (payloadB64 === undefined || sigB64 === undefined || payloadB64 === '' || sigB64 === '') {
    return null;
  }

  const expectedSig = await signPayload(payloadB64, keyA, keyB);
  if (!(await constantTimeEqual(sigB64, expectedSig))) return null;

  const rawBytes = fromBase64Url(payloadB64);
  if (rawBytes === null) return null;

  try {
    const parsed = JSON.parse(new TextDecoder().decode(rawBytes)) as Partial<SessionPayload>;
    if (parsed.role !== 'A' && parsed.role !== 'B') return null;
    if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || parsed.exp <= Date.now()) {
      return null;
    }
    if (parsed.role === 'B' && keyB === '') return null;
    if (parsed.role === 'A' && keyA === '') return null;
    return parsed.role;
  } catch {
    return null;
  }
}

function readCookieValue(cookieHeader: string | null, name: string): string | null {
  if (cookieHeader === null || cookieHeader === '') return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const k = pair.slice(0, eq).trim();
    if (k !== name) continue;
    const v = pair.slice(eq + 1).trim();
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  }
  return null;
}

/**
 * 解析请求的已认证角色（`'A' | 'B' | null`）。
 *
 * 优先级：
 *  - 若请求头显式携带 `x-api-key`：仅验证该 Key（错误即返回 `null`，绝不回退 Cookie）；
 *  - 否则校验 HttpOnly 会话 Cookie（`eval_session`）。
 *  - 绝不读取 `x-role` 请求头。
 */
export async function resolveAuthenticatedRole(
  req: Pick<Request, 'headers'>,
): Promise<AuthRole | null> {
  const headerKey = req.headers.get('x-api-key');
  if (headerKey !== null) {
    return resolveApiKeyRole(headerKey);
  }
  const cookieToken = readCookieValue(req.headers.get('cookie'), SESSION_COOKIE_NAME);
  return verifySessionToken(cookieToken);
}

export function isWriteMethod(method: string): boolean {
  return WRITE_METHODS.has(method.toUpperCase());
}

/** 自带独立验签或匿名异常上报的公开端点：不走 API Key / Session Cookie。 */
export function isAuthBypassApiPath(pathname: string): boolean {
  return (
    pathname === '/api/integrations/github/webhook' ||
    pathname.startsWith('/api/gates/results/') ||
    pathname === '/api/telemetry/errors'
  );
}
