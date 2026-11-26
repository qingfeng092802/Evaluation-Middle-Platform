/**
 * 测试鉴权辅助（零后门，真实走 `PLATFORM_API_KEY` / `PLATFORM_ADMIN_KEY`）。
 *
 * 从仓库根 `.env` 读取已配置的双 Key（仅补缺，绝不改写 `DATABASE_URL`）；
 * 若无 `.env`（例如纯 CI），则生成进程内一次性随机测试密钥写入环境变量。
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
let initialized = false;
let fallbackKeys: { keyA: string; keyB: string } | null = null;

function parseEnvKeys(): { keyA?: string; keyB?: string } {
  const envPath = resolve(ROOT, '.env');
  if (!existsSync(envPath)) return {};
  const lines = readFileSync(envPath, 'utf8').split(/\r?\n/);
  const out: { keyA?: string; keyB?: string } = {};
  for (const raw of lines) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim();
    if (k === 'PLATFORM_API_KEY' && v !== '') out.keyA = v;
    if (k === 'PLATFORM_ADMIN_KEY' && v !== '') out.keyB = v;
  }
  return out;
}

export function ensureTestAuthEnv(): { readonly keyA: string; readonly keyB: string } {
  if (!initialized) {
    const fromFile = parseEnvKeys();
    if ((process.env['PLATFORM_API_KEY'] ?? '').trim() === '') {
      process.env['PLATFORM_API_KEY'] =
        fromFile.keyA ?? (fallbackKeys ??= { keyA: randomBytes(24).toString('hex'), keyB: randomBytes(24).toString('hex') }).keyA;
    }
    if ((process.env['PLATFORM_ADMIN_KEY'] ?? '').trim() === '') {
      process.env['PLATFORM_ADMIN_KEY'] =
        fromFile.keyB ?? (fallbackKeys ??= { keyA: randomBytes(24).toString('hex'), keyB: randomBytes(24).toString('hex') }).keyB;
    }
    initialized = true;
  }

  return {
    keyA: process.env['PLATFORM_API_KEY'] ?? '',
    keyB: process.env['PLATFORM_ADMIN_KEY'] ?? '',
  };
}

export function testAuthHeaders(role: 'A' | 'B' = 'A'): Record<string, string> {
  const { keyA, keyB } = ensureTestAuthEnv();
  return { 'x-api-key': role === 'B' ? keyB : keyA };
}
