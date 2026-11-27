/**
 * 主题首帧判断（`[FE-01]` 交付物 7）。
 *
 * 为什么值得单测：`resolveInitialTheme` 决定 SSR/CSR 首帧是否一致。
 * 如果它读 `prefers-color-scheme`，服务端拿不到这个值，水合必然报错；
 * 如果它读 `localStorage` 直接抛，深色用户会看到一帧白屏。
 * 两种错法都能正常「跑起来」，只有断言能拦住。
 */
import { describe, expect, it } from 'vitest';
import { resolveInitialTheme, THEME_BOOT_SCRIPT, THEME_STORAGE_KEY, toggleTheme } from '../lib/ui/theme.js';

describe('resolveInitialTheme · Dark Console 默认，浅色兼容', () => {
  it('无存储值时默认深色（不跟随系统，避免验收基准漂移）', () => {
    expect(resolveInitialTheme(null)).toBe('dark');
    expect(resolveInitialTheme(undefined)).toBe('dark');
    expect(resolveInitialTheme('')).toBe('dark');
  });

  it('显式选过浅色才浅色', () => {
    expect(resolveInitialTheme('light')).toBe('light');
    expect(resolveInitialTheme('dark')).toBe('dark');
  });

  it('脏值回落深色，不抛错', () => {
    expect(resolveInitialTheme('LIGHT')).toBe('dark');
    expect(resolveInitialTheme('blue')).toBe('dark');
  });
});

describe('toggleTheme', () => {
  it('dark ⇄ light 可逆', () => {
    expect(toggleTheme('dark')).toBe('light');
    expect(toggleTheme('light')).toBe('dark');
    expect(toggleTheme(toggleTheme('dark'))).toBe('dark');
  });
});

describe('THEME_BOOT_SCRIPT · 首帧不闪烁', () => {
  it('脚本里用的是同一个 storage key', () => {
    expect(THEME_BOOT_SCRIPT).toContain(THEME_STORAGE_KEY);
  });

  it('显式选 light 时移除 dark，其余保留/确保 dark', () => {
    expect(THEME_BOOT_SCRIPT).toContain('classList.remove("dark")');
    expect(THEME_BOOT_SCRIPT).toContain('classList.add("dark")');
  });

  it('整段包在 try/catch 里：localStorage 在隐私模式会直接抛', () => {
    expect(THEME_BOOT_SCRIPT).toContain('try{');
    expect(THEME_BOOT_SCRIPT).toContain('catch(e){');
  });
});
