/**
 * 主题（`[FE-01]` 交付物 7：浅色为主，深色兼容）。
 *
 * 事实约束：
 * - `DESIGN.md` §2.4 的深色 Token 是**单独选定**的一组值，不是浅色的自动反转；
 * - 所以「深色」只能通过 `html.dark` 切到那张表，组件里不允许任何 `dark:` 硬编码颜色。
 *
 * 纯函数放这里而不是组件里：SSR 首次渲染拿不到 `localStorage`，
 * 「首帧该渲染成什么」必须是一个能被单测钉死的判断，否则必然出现水合不一致。
 */

export const THEME_STORAGE_KEY = 'eval-platform-theme';

export type Theme = 'light' | 'dark';

/**
 * 首帧主题。
 *
 * Dark Console 为默认主主题，Light 为次级切换主题：`prefers-color-scheme` 不参与决策，
 * 避免系统偏好导致截图与验收基准漂移。仅显式选过 `'light'` 才切浅色。
 */
export function resolveInitialTheme(stored: string | null | undefined): Theme {
  return stored === 'light' ? 'light' : 'dark';
}

/** 点击切换：dark ⇄ light。 */
export function toggleTheme(current: Theme): Theme {
  return current === 'dark' ? 'light' : 'dark';
}

/**
 * 在 `<html>` 上落地的脚本源码（内联执行，避免闪烁）。
 *
 * 服务端 `<html className="dark">` 默认即深色；若存储显式为 `'light'`，则在首绘前摘除。
 */
export const THEME_BOOT_SCRIPT =
  `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});` +
  `if(t==="light"){document.documentElement.classList.remove("dark");}else{document.documentElement.classList.add("dark");}}catch(e){document.documentElement.classList.add("dark");}})();`;
