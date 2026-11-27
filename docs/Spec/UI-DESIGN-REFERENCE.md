# UI 设计参考调研报告（UI-DESIGN-REFERENCE）

> **用途**：为【前端美化】视觉重构提供真实、可核查的开源大模型评测与可观测平台 UI 对标样本，对比本仓现行 [`docs/facts/DESIGN.md`](../facts/DESIGN.md) 与前端实现现状，提炼横向规律并形成待负责人拍板的 `DESIGN.md` 修订建议。
>
> **范围边界**：本阶段仅输出调研事实与规范修订建议，**不修改任何前端业务页面、组件或样式代码**；在负责人正式裁定 `DESIGN.md` 修订项前，现行 `AS-1` / `AS-2` / `AS-3` 门禁与组件代码保持冻结。
>
> 调研日期：2026-11-26

---

## 一、调研项目清单（8 + 1 个开源仓库核查）

本轮共调研 8 个活跃开源 LLM 评测 / 可观测平台前端实现，并对原清单中的 `MatthewFeroz/openeval` 做了仓库核验（见第 9 项说明）：

| # | 仓库（GitHub） | 定位 | 核心前端栈 | 最值得借鉴的 UI 维度 |
|---|---|---|---|---|
| 1 | `awslabs/ai-eval-studio` | 端到端评测、Prompt 迭代优化与 Cost-Quality 选型工作台 | React 19 + Vite + TS + Tailwind CSS + `shadcn/ui` + `assistant-ui` | `oklch` 运行时主题体系、`local/no-hardcoded-colors` ESLint 门禁、7 阶段流程编排与成本-质量前沿视角 |
| 2 | `promptfoo/promptfoo` | 本地矩阵评测、断言调试与并排 Diff 查看器（`promptfoo view`） | React + Vite + TS + Material UI（MUI） | 「Case × Prompt/Provider」横向矩阵表、密度/截断/缩放工具栏、单元格级 Token/Latency/Cost 内联检视 |
| 3 | `langfuse/langfuse` | LLM Tracing、数据集运行对比与人工标注标杆平台 | Next.js（App Router）+ tRPC + TS + Tailwind CSS + Radix/`shadcn/ui` + TanStack Table + Recharts | Dataset Run 多列对比视图、侧滑 `Sheet` 直挂 Trace 树、克制的低饱和半透明状态胶囊 |
| 4 | `comet-ml/opik` | 实验多维对比与高并发 Trace/Span 性能分析台 | React + Vite + TS + TanStack（Router/Query/Table/Virtual）+ Zustand + `shadcn/ui` + Recharts + Vega-Lite | 虚拟化超高密度对比网格、IDE 级深色中性画布（`#0d1117` 谱系）、耗时与 Token 热点着色 |
| 5 | `Arize-ai/phoenix` | OpenInference Trace 调试、数据集与实验 Diff 工作台 | React + TS + Vite（`pnpm` `js/app/`）+ Tailwind CSS + `react-aria-components` | URL 状态全编码可深链、Baseline 锚定 + **Diff Output Mode**、聚合摘要与分布箱线视角 |
| 6 | `helicone/helicone` | 开发者向 AI Gateway 与高基数遥测控制台 | Next.js（`web/`）+ TS + Tailwind CSS + Radix/`shadcn/ui` + `lucide-react` | `zinc/neutral` 极简画布 + 高辨识度品牌点缀、Flex `gap-*` 零随意 margin 纪律、语义排版原语 |
| 7 | `agenta-ai/agenta` | Prompt IDE Playground、参数调优与多变体矩阵评测 | Next.js / React + TS（`pnpm` `web/oss`）；正从 `antd` 全面迁移至 `shadcn/ui` + Tailwind CSS | 三栏 Prompt IDE 工作区（版本树 / 模板变量 / 多模型并排输出）、环境矩阵切换 |
| 8 | `latitude-dev/latitude-llm` | 线上可观测驱动的失败聚类与自动回归评测闭环 | Next.js（`apps/web`）+ TS + Tailwind CSS（`pnpm`）+ `@latitude-data/promptl` | 失败信号自动聚类（Signals）→ 一键沉淀 Golden Dataset 回归集的信息组织 |
| 9* | `UKGovernmentBEIS/inspect_ai`（补充替代） | Agent 轨迹（Transcript）与评分理由只读检视器（`inspect view`） | TypeScript monorepo（`src/inspect_ai/_view/ts-mono/`，React/Preact） | 多轮对话、Tool Call 执行块与评分依据的清晰分层阅读体验 |

> **关于 `MatthewFeroz/openeval` 的核查说明**：经检索核验，`MatthewFeroz/openeval` 为个人/课程项目记录仓库（含 *Week 5 Submission Notes* 等笔记），并非具备 Web UI 的开源 LLM 评测平台，故不将其作为界面设计对标，转而补充 `UKGovernmentBEIS/inspect_ai`（Inspect View）作为 Agent 多轮轨迹检视参考。

---

## 二、逐项目深度拆解

### 1. `awslabs/ai-eval-studio`
- **前端技术与工程规范**：`React 19 + Vite + TypeScript + Tailwind CSS + shadcn/ui`，聊天协调流基于 `assistant-ui`；仓内专设 `docs/frontend-design-system.md` 固化设计系统契约。
- **色彩与主题机制**：主题数据源集中在 `frontend/src/lib/themes.ts`（整合 Apache-2.0 `tweakcn` 预设并统一转换到 `oklch` 色彩空间），通过 `theme-provider.tsx` 运行时注入 CSS 变量。
- **自动化门禁（与本仓高度同构）**：在 `frontend/eslint.config.js` 中内置自定义规则 `local/no-hardcoded-colors`，任何裸写颜色值都会直接阻断 `npm run build`。
- **界面布局与业务表达**：以 7 阶段引导式流程（*Data Analysis → Configuration → Eval Harness → Baseline Prompt → Confirm & Run → Eval + Optimize → Report*）组织评测闭环，在配置与报告环节突出 **Cost-Quality Frontier（成本-质量前沿）**，并严格区隔按钮层级（`default` 主 CTA、`secondary`、`outline` 工具操作、`destructive` 危险动作）。

### 2. `promptfoo/promptfoo`
- **前端技术**：独立前端工作区 `src/app/`（`React + Vite + TypeScript + Material UI`），通过 `promptfoo view` 启动本地 Web 服务读取评测产物。
- **信息架构与布局骨架**：典型**二维横向对比矩阵**——纵轴为测试用例（Input & Variables），横轴为不同 Prompt 模板 / Provider / Model 组合，第一眼即可横向扫视同一道题在不同模型上的稳定性与方差。
- **高频工具条与可读性控制**：表格上方提供状态过滤（*All / Failures / Passes / Errors / Highlights*）、文本/正则检索，以及密度调节对话框（列宽缩放、行高/截断切换、Markdown 渲染与 JSON 美化开关）。
- **单元级排障体验**：单个单元格内直接呈现断言（`icontains`、`llm-rubric` 等）Pass/Fail 徽标与分数、Token/延迟/成本；点击可展开详情并排对比输出差异（Diff），同时支持人工覆写打分、标注和收藏 Badcase。

### 3. `langfuse/langfuse`
- **前端技术**：`Next.js (App Router) + tRPC + TypeScript + Tailwind CSS + Radix UI / shadcn/ui + TanStack Table + Recharts`（概览指标表达吸纳 Tremor 风格）。
- **核心界面模式**：
  - **Dataset Run Comparison（`Datasets > Experiments > Compare`）**：采用响应式 CSS Grid 多列并排呈现多个实验运行，顶部卡片/摘要紧凑汇总成本、延迟与得分均值，表格行支持折叠展开完整输入/输出 JSON。
  - **对比上下文内的 Trace 抽屉下钻**：点击实验中的单条输出，右侧滑出 `Sheet` 直接挂载递归层级 **Trace / Span 执行树**（LLM 生成、Tool Call、RAG 检索片段），无需跳转页面即可定位根因。
  - **内联评分与标注**：Trace 详情与对比行内置数值/布尔/分类评分控件，提交后汇总统计实时刷新。
- **视觉与色彩语言**：依赖极细边框（`border-border`）与中性背景区分层级，状态徽章大量采用柔和半透明低饱和背景（例如 `bg-emerald-500/10 text-emerald-500`）替代高亮度大色块，在高密度表格中保持极佳信噪比。

### 4. `comet-ml/opik`
- **前端技术**：`apps/opik-frontend/` 采用 `React + Vite + TypeScript`，路由与数据层全面拥抱 **TanStack 生态**（`TanStack Router` + `TanStack Query` + `TanStack Table` + `TanStack Virtual`），全局 UI 状态用 `Zustand`，表单用 `React Hook Form + Zod`，图表同时结合 `Recharts` 与 `Vega-Lite`，组件基础依然是 `Tailwind CSS + shadcn/ui (Radix)`。
- **架构纪律**：源码强制单向依赖分层（`ui` → `shared` → `v{N}/pages-shared` → `v{N}/pages`），严禁组件内部手写散乱 `fetch`/`useEffect`。
- **界面与视觉设计**：
  - **大数据集性能**：借助 `@tanstack/react-virtual` 支撑数千行 Trace 与实验比较表格的虚拟滚动。
  - **GitHub / IDE 风格深色主题**：深色模式选用极低色度的中性暗色画布（`#0d1117` 谱系）而非高饱和深蓝，配克制语义色（蓝代表链路节点、绿代表通过/提升、红/琥珀提示异常/告警），使耗时与评分热力标签清晰易读。
  - **Split-pane 对比与调用树**：Experiments Compare 网格支持按 LLM-as-a-Judge 指标（忠实度、相关性、幻觉分数等）排序与多运行横比，Trace 视图以树形结构直观标出每一步 Span 延迟与 Token 占比。

### 5. `Arize-ai/phoenix`
- **前端技术**：`js/app/`（`pnpm` workspace）采用 `React + TypeScript + Vite + Tailwind CSS + react-aria-components`（Tabs / Modal / Toast / 导航全面使用 React Aria 无障碍原语）。
- **核心交互原则**：
  - **URL 状态全编码**：主要筛选条件、选中实验、视图模式必须持久化到 URL，任何排查视图都可以“复制链接即复现现场”。
  - **Experiment Compare 与 Diff Mode**：支持指定某次实验为 Baseline Tag，在对比表与滑出详情中提供专用的 **Diff Mode / Diff Output Mode**，将文本增删与评分变化同屏标注。
  - **分布指标可视化**：除均值、延迟、Token、成本汇总外，提供如 Box Plot（箱线图）等分布视图，避免“平均值掩盖尾部退化”。

### 6. `helicone/helicone`
- **前端技术**：`web/` 基于 `Next.js + TypeScript + Tailwind CSS + Radix/shadcn/ui + lucide-react`。
- **视觉与排版规范**：
  - **极简中性画布 + 精准品牌点缀**：浅色使用高对比纯白卡片配极浅中性灰底；深色走向 `zinc` 中性黑（`240 10% 3.9%` 基调）配天蓝品牌强调色（`#0CA5EA` / `199 89% 48%`）；代码与 JSON 块使用 `#24292E` 暗色表面配高可读性语法高亮。
  - **Flex + `gap-*` 排布纪律**：明确规避随意添加 `m-*` / `my-*` 外边距，全靠容器 `flex gap-*` 维持统一节奏；排版统一封装 `H1` / `H2` / `P` / `Small` / `Muted` 语义组件；正文字体使用可变字重 `Inter`，Payload / Token / Request ID 强制 `ui-monospace`。
  - **信息组织**：顶部分布紧凑 Summary Tiles（TTFT、Latency、Cost/Req、Token Throughput）+ 分栏 Span Inspector。

### 7. `agenta-ai/agenta`
- **前端技术与演进教训**：`pnpm` monorepo（`web/oss` 与 `@agenta/*`）。极具参考价值的架构动向是**主动从 Ant Design (`antd`) 迁移至 `shadcn/ui + Tailwind CSS + lucide-react`**——甚至在 ESLint 中明文禁止新模块继续导入 `antd`（验证了“统一原子 Token + 可定制 headless 原语”比传统企业级套件更契合 LLM 评测工作台）。
- **三栏 Prompt IDE 交互**：左栏管理版本树与发布历史，中栏编写带 `{{variable}}` / Jinja2 变量模板的 Prompt，右栏联动调节模型参数（Temperature / Top-p / Penalties）并同时对多个模型/变体并发试跑，产出并列对比格；支持跨 Dev/Staging/Prod 环境批量评估。

### 8. `latitude-dev/latitude-llm`
- **前端技术**：`apps/web` 基于 `Next.js + TypeScript + Tailwind CSS`（`pnpm` monorepo），深度集成 `@latitude-data/promptl` 编排语法与 OpenTelemetry 会话追踪。
- **核心产品体验亮点**：重点解决“评测用例从哪里来、测出问题后怎么闭环”——将多轮 Agent 会话中的异常 Trace 自动语义聚类为 **Signals（问题信号）**，在控制台一键把线上真实失败病例转成 Golden Dataset 回归集并进入交互测试，打通生产遥测与离线回归的界线。

### 9. 补充：`UKGovernmentBEIS/inspect_ai`（Inspect View）
- **前端技术**：`src/inspect_ai/_view/ts-mono/`（TypeScript + React/Preact），由 `inspect view` 启动或嵌入 VS Code。
- **组件亮点**：对多轮 Agent **Transcript** 做了极佳的结构化折叠——清晰区分 System Prompt、User/Assistant 多轮消息、Tool Execution（Shell/Python/Search 工具输入与标准输出）以及 Scorer 评分依据（Explanation），值得本仓未来扩展 `PG-04` 详细诊断抽屉时直接借鉴。

---

## 三、横向提炼：现代 LLM 评测控制台的 6 条共识 vs 本仓现状诊脉

对比本仓 `docs/facts/DESIGN.md`（及 `app/globals.css`、`tailwind.config.ts`、`app/runs/page.tsx`、`app/runs/compare/page.tsx`、`app/runs/[runId]/page.tsx`、`components/shell/sidebar.tsx`）与上述 8+1 个开源标杆，提炼出 6 个关键维度：

| 维度 | 开源标杆共识 | 本仓当前实现与 `DESIGN.md` 现状 | 差距诊断 |
|---|---|---|---|
| **1. 画布与表面色温** | `helicone` / `opik` / `langfuse` 普遍使用**低色度中性灰/黑（Zinc / Neutral / `#0d1117`）**作为底色，浅色靠微弱灰差与 1px 细边分隔，深色避免高饱和藏蓝底 | `globals.css` 浅色 `--background: 210 40% 98%`（偏冷冰蓝 `#F8FAFC`）、`--border: 214 32% 91%`；深色 `--background: 222 47% 11%`（`#0F172A`）、`--card: 217 33% 17%`（`#1E293B`） | **蓝灰底色过多导致“传统后台模板感”较强**，且在深色模式下偏蓝面板容易抢走 Diff 绿/红、蓝色主操作与图表系列色的注意力 |
| **2. 状态与得分视觉编码** | `langfuse` / `promptfoo` / `opik` 除胶囊文字外，普遍采用**柔和半透明状态底**与**列内微进度/色阶暗示**，减少高饱和纯色胶囊的视觉噪音 | `DESIGN.md` §2.3 三档 Token（`fg`/`bg`/`mark`）AA 对比度极严谨，但浅色 `bg` 偏亮、深色 `bg`（`#064E3B` / `#450A0A`）偏沉，表格行全部铺开时视觉重量偏大；数值列仅有数字无比例条提示 | 可在严格保留 AA 对比度与 `.num` 右对齐的前提下，收敛胶囊视觉重量，并在得分/对比列引入轻量比例条（Bar Fill） |
| **3. 首屏密度与摘要条（`PG-01`）** | `langfuse` / `helicone` / `phoenix` 在列表页上方普遍放置一行紧致的**真实统计摘要条**（Summary Strip：运行总数、近期通过率、运行中任务、近 7 日总成本等），帮助研发秒级建立全局认知 | `DESIGN.md` §1.3 第 3 条与 §5.1 明确禁止 `PG-01` 放任何 KPI 行（当时历史原因是 M1 无聚合接口、防止前端造假数），`app/runs/page.tsx` 首屏只有 `<h1>` + 一张 `DataTable`，留白显得单薄空旷 | **历史制约条件已变**：M1–M5 后端已具备真实运行终态、门禁结果与成本台账。完全可在不引入“假大屏/甜甜圈装饰图”的前提下增加纯数据摘要条 |
| **4. 对比工作台与下钻深度（`PG-08` / `PG-04`）** | `langfuse` / `phoenix` / `promptfoo` 强调**黏性对照头（Sticky Run Header）**、分布统计（防均值掩盖退化）、**Diff Mode 快速切换**，以及侧滑抽屉内分块折叠呈现 Prompt / Retrieval / Tool / Judge 依据 | `app/runs/compare/page.tsx` 采用多段垂直堆叠卡片+表格，纯文本一行摘要（`summary`），未固定基线/当前对比头部；`CaseDiffSheet` 固定单侧滑出但文本结构偏扁平，缺少多轮/检索片段/裁判评语更清爽的折叠层次 | `PG-08` 信息层次有提升空间：增强基线/当前对照头视觉锚定、补充算子得分条或分布提示，优化 `CaseDiffSheet` 的信息区块视觉分层 |
| **5. 工具微交互与排版细节** | `helicone` 统一样式间距靠 Flex `gap-*` 与语义排版组件；`agenta` / `langfuse` 使用紧凑分段控制器（Segmented Control）切视图；`phoenix` 把过滤状态写进 URL | `sidebar.tsx` 折叠按钮仍用纯字符 `'«'`/`'»'`；`compare/page.tsx` 视图切换用两个独立 `Button` 拼装；`check:tokens` + ESLint 已达标但视觉微细节偏工具原型 | 保持 `AS-1/2/3` 与动效预算克制，补齐分段控制器样式、Lucide 折叠图标、行内微交互与更细腻的表面层差（Surface Layering） |
| **6. 工程门禁体系共识** | `awslabs/ai-eval-studio`、`agenta`、`helicone` 均已验证 `Tailwind + shadcn/ui + 语义 Token + ESLint 禁裸色` 是最可持续的 LLM 平台前端路线 | 本仓已建成 `globals.css` + `tailwind.config.ts` + `eslint`（`AS-1/2`）+ `stylelint` + `check:tokens` + `lib/charts/theme.ts` 完整防线 | **技术路线无需推翻**：不需要换组件库，只需修改 `DESIGN.md` 与 `globals.css` 语义令牌即可低风险完成全站“换肤升级” |

---

## 四、待裁定的 `DESIGN.md` 修订建议清单

以下 **7 项修订建议** 均按 `DESIGN.md` 章节一一映射。其中第 1–5 项需要负责人拍板（尤其是涉及调整原 §1.3 / §5.1 / §6.2 既有硬约束的条目），第 6–7 项为低冲突的视觉打磨细则：

| 编号 | 对应 `DESIGN.md` 章节 | 现行规定 | 修订建议（待裁定） | 收益与影响面 |
|---|---|---|---|---|
| **R-1** | **§2.2 / §2.4 色彩系统**（`globals.css`） | 浅色 `--background: #F8FAFC` / `--border: #E2E8F0`；深色 `--background: #0F172A` / `--card: #1E293B`（明显 Slate 蓝灰基调） | **画布中性化升级（Zinc / Neutral 路线）**：浅色保持高通透近白底配更干净的微灰层差（如 `#FAFAFA` 画布 + `#FFFFFF` 卡片 + `#E4E4E7` 边框）；深色转为极低色度碳黑画布（`#09090B`–`#0C0D10` 画布 + `#141519` 卡片 + `#27272A` 边框），仅保留 `--primary` 与语义高亮承载色彩 | 消除“通用后台蓝灰模板感”，显著提升深色质感及代码/Diff/图表的视觉聚焦度；仅改 `globals.css`（+ 复算 §2.5 AA 对比度表） |
| **R-2** | **§2.3 评测语义扩展 Token** | 浅色胶囊底色较显眼；深色胶囊底色较重（如 `#064E3B`、`#450A0A`） | **收轻语义胶囊底色饱和度并引入轻量 `border` Token**：保持三档结构与 WCAG AA 文字对比度底线，微调 `bg` 为更通透柔和的半透明/低饱和底色（含补足 `badge` 极细语义描边），消除满屏重色块的“红绿灯”压迫感 | `MetricDeltaBadge`、`StatusBadge`、`GateBadge` 观感更接近 Langfuse / Linear 精致度；仍完全遵守无障碍文字+图标双重编码 |
| **R-3** | **§1.3 第 3 条 & §5.1（`PG-01` 首页摘要解禁）** | §1.3 禁设任何 KPI 概览仪表盘；§5.1 复核作废 `PG-01` 指标卡 | **有条件解禁 `PG-01` 顶部“紧凑运行摘要条”**：允许在 `/runs` 筛选栏上方展示 **3–4 格横向紧凑数字条**（如：累计运行数、最近通过率、当前运行中/排队、最近基线状态），**严禁使用大图标/甜甜圈图/渐变/数字滚动动画**，且字段须来自后端真实响应（需评估是否加轻量汇总字段或复用列表/接口） | 解决当前 `/runs` 首屏过空、缺乏全局运行态势抓手的问题；如不想新增后端汇总字段，可先只做已有列表首屏统计或延迟到下一批次 |
| **R-4** | **§4.1 / §4.3 与表格微可视化** | 表格单元格纯文字 + 右对齐 `.num`；`PG-08` 汇总对比为静态表；`CaseDiffSheet` 头部与 Body 扁平排列 | 1. 在 `PG-01` 综合得分、`PG-08` 分差与 `PG-03` 算子得分单元格内**允许添加 2–4px 高微缩进度条 / 发散微型条**（复用 `--eval-pass-mark` / `--primary`，不替代 `.num` 数字）；<br>2. 优化 `PG-08` 顶部双 Run 身份卡为更紧凑的**黏性对照头（Sticky Baseline vs Current Bar）**，并在算子对比区增加更清晰的分差/分布提示；<br>3. 优化 `CaseDiffSheet` 抽屉内部区块层级（清晰分隔输入/输出 Diff、检索切片、裁判思维链） | 直接吸收 Promptfoo 矩阵扫视效率与 Langfuse/Phoenix 排查层次感，不违背任何无障碍与 `tabular-nums` 红线 |
| **R-5** | **§1.1 / §1.2 表面层级与容器质感** | 默认所有卡片一律零阴影，仅靠 1px `--border` 区分 | **保留“禁止大圆角大投影（AS-1）”红线，微调层级表达**：在浅色模式下对可交互/聚焦卡片（如 `PG-08` 身份卡、摘要条、分段器激活态）允许使用 **极克制的 1px 复合高光/发丝阴影**（如 `0 1px 2px rgb(0 0 0 / 0.04)` 级别微影）或清晰底色反差，区分“纯信息分组容器”与“核心可交互表面” | 改善当前全站过于扁平、卡片边界略单调的问题，避免纯边框堆叠造成“线框草图感” |
| **R-6** | **§4 与基础原语（分段控制器与图标统一）** | 图表/表格切换、Tabs 等部分沿用零散按钮拼接；`sidebar.tsx` 折叠使用纯文本 `'«'` / `'»'` | 新增统一的 **Segmented Control（分段控制器）** 样式规范用于视图切换（图表/表格、Split/Unified Diff）；统一将侧边栏收起/展开替换为 `lucide-react` 图标（如 `PanelLeftClose` / `PanelLeftOpen`），完善表格 Hover 行微高亮与列头质感 | 消除局部组件风格不一致与字符图标粗糙感 |
| **R-7** | **§6.3 键盘与全局快捷检索（可选增量）** | 仅允许 `J` / `K` 与 `Esc`，禁止其他快捷键 | **保留非冲突原则下可选引入 `Cmd/Ctrl + K` 全局跳转/筛选或更清晰的快捷键提示徽标（`kbd` 风格）**（若需求方坚持极简快捷键边界，可维持现状不加 `Cmd+K`，只补全 `PG-04` `J`/`K`/`Esc` 的精致 `kbd` 键帽提示） | 提升高频评测排障操作手感和工具专业度 |

---

## 五、不可动摇的保留基线（本次美化绝不妥协）

无论上述 **R-1 ~ R-7** 如何裁定，本仓已落地的工程底线全部完整保留：

1. **`AS-1` / `AS-2` / `AS-3` 机械门禁继续生效**：绝不退让到裸写 `#hex`、内联 `style`、大面积渐变光晕或省略三态骨架/空状态。
2. **数据诚实与口径红线**：`.num` 全局 `tabular-nums slashed-zero`、失败 Case `score = null` 渲染 `—`、成本唯一事实源 `model_prices`、禁 count-up 假动画。
3. **无障碍对比度门禁**：任何 Token 改色必须同步复算浅色/深色对比度（正文 ≥ `4.5:1`，图形 ≥ `3:1`）并覆盖 `tests/check-tokens.spec.ts` / `tests/stylelint-gate.spec.ts` / `tests/theme.spec.ts`。
