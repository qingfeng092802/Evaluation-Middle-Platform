/**
 * ECharts 主题（`DESIGN.md` §5.2 红线 10）：**主题必须从 Token 生成一次**，
 * 图表 option 里禁止裸 `#hex`（`technical-solution.md` TS-5 点名的短板）。
 *
 * 读取方式：`rootChartTheme()` 在客户端从 `documentElement` 的计算样式取
 * CSS 自定义属性——深浅色模式切换时 Token 自动换值，图表跟着主题走。
 * 纯函数 `chartThemeFromTokens(getVar)` 是可测形态（Node 里传假 getVar）。
 */
export interface ChartTheme {
  /** 基线系列（`--chart-baseline`：语义是「退后参照物」，不用分类槽）。 */
  baseline: string;
  /** 当前系列（`--primary`）。 */
  current: string;
  grid: string;
  axis: string;
  text: string;
  mutedText?: string;
  passMark?: string;
  failMark?: string;
  cardBg?: string;
  border?: string;
}

const CHART_TOKEN_NAMES = {
  baseline: '--chart-baseline',
  current: '--primary',
  grid: '--chart-grid',
  axis: '--chart-axis',
  text: '--foreground',
  mutedText: '--muted-foreground',
  passMark: '--eval-pass-mark',
  failMark: '--eval-fail-mark',
  cardBg: '--card',
  border: '--border',
} as const;

export function chartThemeFromTokens(getVar: (name: string) => string): ChartTheme {
  return {
    baseline: getVar(CHART_TOKEN_NAMES.baseline),
    current: getVar(CHART_TOKEN_NAMES.current),
    grid: getVar(CHART_TOKEN_NAMES.grid),
    axis: getVar(CHART_TOKEN_NAMES.axis),
    text: getVar(CHART_TOKEN_NAMES.text),
    mutedText: getVar(CHART_TOKEN_NAMES.mutedText),
    passMark: getVar(CHART_TOKEN_NAMES.passMark),
    failMark: getVar(CHART_TOKEN_NAMES.failMark),
    cardBg: getVar(CHART_TOKEN_NAMES.cardBg),
    border: getVar(CHART_TOKEN_NAMES.border),
  };
}

export function rootChartTheme(): ChartTheme {
  if (typeof document === 'undefined') {
    return chartThemeFromTokens(() => '');
  }
  const root = document.documentElement;
  const rootCs = getComputedStyle(root);
  const probe = document.createElement('span');
  probe.hidden = true;
  root.appendChild(probe);
  const probeCs = getComputedStyle(probe);
  try {
    return chartThemeFromTokens((name) => {
      probe.style.color = '';
      probe.style.color = `hsl(var(${name}))`;
      const resolved = probeCs.color.trim();
      return resolved !== '' ? resolved : rootCs.getPropertyValue(name).trim();
    });
  } finally {
    probe.remove();
  }
}
