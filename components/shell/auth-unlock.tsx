'use client';

import * as React from 'react';
import { useSyncExternalStore } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import {
  getSessionRole,
  lockSession,
  refreshSessionRole,
  subscribeRole,
  unlockWithKey,
  type SessionRole,
} from '@/lib/ui/role';

const getServerRole = (): SessionRole => null;

/**
 * 顶栏极简「Key 解锁」状态条（替代旧 `RoleSwitcher` 伪造切换）。
 *
 * 提交用户输入 Key 至 `POST /api/auth/session` 换取 `HttpOnly` Cookie；
 * 密钥仅保留在用户受控输入内存里，提交成功后立即清空，绝不落 `localStorage` 或构建期环境。
 */
export function AuthUnlock(): React.ReactElement {
  const role = useSyncExternalStore(subscribeRole, getSessionRole, getServerRole);
  const [keyInput, setKeyInput] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    void refreshSessionRole();
  }, []);

  async function onUnlock(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const trimmed = keyInput.trim();
    if (trimmed === '' || busy) return;
    setBusy(true);
    setError(null);
    try {
      await unlockWithKey(trimmed);
      setKeyInput('');
    } catch {
      setError('Key 无效');
    } finally {
      setBusy(false);
    }
  }

  async function onLock(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await lockSession();
    } finally {
      setBusy(false);
    }
  }

  if (role !== null) {
    return (
      <div className="flex items-center gap-1.5 text-xs">
        <span
          data-testid="auth-role-badge"
          className="inline-flex min-h-tap items-center gap-1 rounded-sm border border-eval-pass-border bg-eval-pass-bg px-2 py-0.5 font-mono text-2xs font-medium text-eval-pass"
        >
          <LockOpen className="h-3 w-3 shrink-0" aria-hidden="true" />
          {role === 'B' ? '已解锁 · ROLE-B' : '已解锁 · ROLE-A'}
        </span>
        <button
          type="button"
          onClick={() => {
            void onLock();
          }}
          disabled={busy}
          className="min-h-tap h-7 rounded-sm border border-border bg-card px-2 text-xs text-muted-foreground transition-colors duration-[120ms] hover:bg-muted hover:text-foreground disabled:opacity-50"
        >
          锁定
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        void onUnlock(e);
      }}
      className="flex items-center gap-1.5 text-xs"
    >
      <label className="flex items-center gap-1.5 text-muted-foreground">
        <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">未解锁</span>
        <input
          type="password"
          value={keyInput}
          onChange={(e) => {
            setKeyInput(e.target.value);
            if (error !== null) setError(null);
          }}
          placeholder="输入 Key 解锁"
          aria-label="API Key"
          autoComplete="off"
          className="h-7 w-24 rounded-sm border border-input bg-card px-2 font-mono text-xs text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring sm:w-32"
        />
      </label>
      <button
        type="submit"
        disabled={busy || keyInput.trim() === ''}
        className="min-h-tap h-7 rounded-sm border border-border bg-card px-2 text-xs text-foreground shadow-card transition-colors duration-[120ms] hover:bg-muted disabled:opacity-50"
      >
        解锁
      </button>
      {error !== null ? (
        <span role="alert" className="text-xs text-eval-fail">
          {error}
        </span>
      ) : null}
    </form>
  );
}
