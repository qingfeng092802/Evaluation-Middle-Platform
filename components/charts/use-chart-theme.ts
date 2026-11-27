'use client';

import * as React from 'react';
import { rootChartTheme, type ChartTheme } from '@/lib/charts/theme';

/**
 * 订阅 `document.documentElement` 的 `class`（`.dark` 切换）并即时返回最新 ChartTheme。
 * 供 ECharts 图表组件在用户切换亮/暗主题时自动重绘。
 */
export function useChartTheme(): ChartTheme {
  const [theme, setTheme] = React.useState<ChartTheme>(() => rootChartTheme());

  React.useEffect(() => {
    setTheme(rootChartTheme());
    const observer = new MutationObserver(() => {
      setTheme(rootChartTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  return theme;
}
