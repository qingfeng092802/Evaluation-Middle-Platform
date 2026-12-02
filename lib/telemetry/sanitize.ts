/**
 * 前端异常上报内容脱敏（防凭据/令牌意外写入服务端日志）。
 */

const SECRET_PATTERNS: readonly RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi,
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\bghp_[A-Za-z0-9]{10,}\b/g,
  /\b(?:x-api-key|api[_-]?key|authorization)\s*[:=]\s*["']?[^\s"';,}]+/gi,
];

export function redactSensitiveText(input: string, maxLength: number): string {
  let out = input;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, '[REDACTED]');
  }
  return out.length > maxLength ? out.slice(0, maxLength) : out;
}
