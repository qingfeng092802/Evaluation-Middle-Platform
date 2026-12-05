<!-- README_SYNC: source=main@v1.1.0; updated=2026-12-05 -->

<p align="center">
  简体中文 · <a href="./README_EN.md">English</a>
</p>

<div align="center">

# 评测中台（Evaluation Middle Platform）

### 面向工程团队的 LLM / Agent 回归评测与 CI 质量门禁工作台

[![GitHub Stars](https://img.shields.io/github/stars/qingfeng092802/Evaluation-Middle-Platform?style=for-the-badge&logo=github&label=Stars&color=0ea5e9)](https://github.com/qingfeng092802/Evaluation-Middle-Platform/stargazers)
[![Release v1.1.0](https://img.shields.io/badge/release-v1.1.0-2563eb?style=for-the-badge&logo=git&logoColor=white)](https://github.com/qingfeng092802/Evaluation-Middle-Platform/releases/tag/v1.1.0)
[![Runtime](https://img.shields.io/badge/Node_%3E%3D24_|_Next.js_16_|_Tailwind_4_|_Zod_4_|_PG_18-1f2937?style=for-the-badge)](./package.json)
[![Stack](https://img.shields.io/badge/React_19_|_Drizzle_0.45_|_Vitest_5_|_Table_9_|_ECharts_6-0f172a?style=for-the-badge)](./package.json)
[![Tests 982 passed](https://img.shields.io/badge/tests-982%20passed%20(89%20files)-16a34a?style=for-the-badge)](./tests)
[![Security 0 Critical/High](https://img.shields.io/badge/audit-0_Critical_%2F_0_High-059669?style=for-the-badge)](./docs/SECURITY.md)
[![Last Commit](https://img.shields.io/github/last-commit/qingfeng092802/Evaluation-Middle-Platform/main?style=for-the-badge&color=334155)](https://github.com/qingfeng092802/Evaluation-Middle-Platform/commits/main)
[![GitHub Issues](https://img.shields.io/github/issues/qingfeng092802/Evaluation-Middle-Platform?style=for-the-badge&color=475569)](https://github.com/qingfeng092802/Evaluation-Middle-Platform/issues)

**如果这套评测与 CI 门禁工作台对你的工程团队有帮助，欢迎点亮右上角 <a href="https://github.com/qingfeng092802/Evaluation-Middle-Platform/stargazers">Star</a> 支持维护并让更多需要可复现评测闭环的开发者看到它。**

<img src="./docs/screenshots/demo-console-tour.gif" alt="Evaluation Middle Platform Dark Console 真实交互演示：主题切换、AI 合成、Kappa 校准、SVG Trace、APO 优化与 API 文档" width="100%" />

</div>

---

## 为什么做评测中台

改一段 Prompt、换一个模型或调整 RAG 检索后，团队最常遇见的困境是：**回答看起来变差了，但永远说不清是模型退化，还是评测集自己变严了；跑完评测算不准真实花费，更没法在 PR 合并前自动拦住退化。**

本仓库把“发现退化 -> 定位链路 -> 人工校准 -> 优化回归 -> CI 门禁卡点”收敛成一套可本地一键拉起的单仓工程底座：

| 痛点维度 | 手工经验 / 零散脚本评估 | 评测中台（Evaluation Middle Platform `v1.1.0`） |
|---|---|---|
| **样本与版本** | 本地 CSV/JSONL 随手修改，历史对比口径漂移 | **不可变快照 + 触发器锁死**：规范化 `content_hash` 去重，9 张核心表数据库层禁止 `UPDATE`/`DELETE` |
| **过程与路径观测** | 只看最终文本输出，Agent 调错工具也给高分 | **Agent Trace + `tool_sequence_match`**：记录多步 Thought/Tool Call，SVG 时间轴定位偏航节点 |
| **成本核算可信度** | 混用各家网关估算账单，历史调价无法复算 | **平台 `model_prices` 唯一事实源**：建 Run 时快照单价，`cost_target` / `cost_judge` 四维台账精确对账 |
| **人机一致性校准** | 依赖人工零散抽查或无校验盲信 LLM Judge | **只增不改人工盲评 + Cohen's Kappa**：支持实时校准、自动识别零样本与 `ZERO_VARIANCE` 边界 |
| **退化修复闭环** | 手工翻日志对照差异，凭感觉改 Prompt | **AB 双栏 Diff + APO 一键优化**：对比 `REGRESSED` 样本，自动生成原因分析与优化后 Prompt |
| **CI/CD 卡点落地** | 跑完人工发群截图，缺少可机器裁决门槛 | **L1/L2/L3 门禁 + 双模式接入**：支持 CI 回调 Token 拉取与 GitHub Webhook 推入，并发超限支持协作取消 |

---

## 5 步快速启动（Quickstart）

本地只需安装 **Docker Desktop / Engine** 与 **Node.js >= 24**，执行 `quickstart` 脚本即可自动完成环境检测、`.env` 生成、PostgreSQL 18 拉起、29 个 SQL 迁移、幂等演示种子与全栈服务启动。

```bash
# 1. Clone repository & enter source root
git clone https://github.com/qingfeng092802/Evaluation-Middle-Platform.git
cd Evaluation-Middle-Platform/src
```

```powershell
# 2A. Windows (PowerShell): 1-command startup
.\quickstart.ps1
```

```bash
# 2B. macOS / Linux: 1-command startup
chmod +x quickstart.sh && ./quickstart.sh
```

```text
启动后控制台与调试入口（100% 本地闭环，零外部 CDN 或字体请求）：
- 评测控制台：http://127.0.0.1:3000
- OpenAPI 文档：http://127.0.0.1:3000/api-docs
- Prometheus 指标：http://127.0.0.1:3000/api/metrics
- 本地 Fixture 网关：http://127.0.0.1:18787/health
```

> 首次体验写入操作（创建评测集/目标/发起跑批/人工盲评），请复制 `.env` 中 `PLATFORM_API_KEY`（研发写权限）或 `PLATFORM_ADMIN_KEY`（含基线终审权限）至顶栏「Key 解锁」。完整操作手册见 [`docs/USER-GUIDE.md`](./docs/USER-GUIDE.md)。

<details>
<summary>展开查看：真模型端到端验证与提交前全量门禁命令</summary>

```bash
# Optional: Run real OpenAI-compatible target E2E verification (requires SCNET_* / provider key in .env)
npx tsx scripts/e2e-real-t1.ts

# Quality gates & test suite (isolated eval_platform_test DB)
npm run typecheck
npm run lint:design
npm test
npm run build
```

```bash
# Scrape runtime observability metrics in Prometheus text or JSON format
curl -s http://127.0.0.1:3000/api/metrics
curl -s -H "Accept: application/json" http://127.0.0.1:3000/api/metrics
```

</details>

---

## 核心功能实景展示

### 1. AI 数据集合成与不可变版本校验（PG-05 `/datasets`）
支持上传/粘贴 JSONL 与 RFC4180 CSV 行号级诊断校验；内置基于 `.env` 模型配置或活跃厂商的「AI 合成题目」，结构化生成问答对与真实 Token 消耗统计，一键回填创建不可变版本。

![AI 合成评测集弹窗](./docs/screenshots/pg05-ai-synthesize.png)

### 2. 只增不改人工盲评与 Cohen's Kappa 实时校准（PG-03 `/runs/[runId]`）
支持在运行明细表或抽屉对每条样本进行「通过 / 不通过」只增不改追加标注；服务端提取最新人工判决对比机评得分（`score >= 0.6`），即时计算 Kappa 系数并严格守护零样本与零方差边界。

![人工盲评与 Kappa 一致性实时校准](./docs/screenshots/pg03-pg04-kappa-label.png)

### 3. Agent Trace 过程观测与 `tool_sequence_match`（PG-04）
内置 `tool_sequence_match` 过程算子校验工具调用子序列（缺失 Trace 返回 `score: null` 不稀释总分）；诊断抽屉通过纯 SVG 时间轴直观还原每步思考、工具调用入参、耗时与终点状态。

![PG-04 纯 SVG Trace 时间轴诊断抽屉](./docs/screenshots/pg04-trace-badcase.png)

### 4. 双版本 A/B 对比与 APO 一键优化 Prompt（PG-08 `/runs/compare`）
同一数据集版本的双 Run 支持 Split / Unified 双栏代码级 Diff 与算子雷达图切换；针对 `REGRESSED` 退化样本可直接唤起 APO 自动归因与 Prompt 改写弹窗（支持 T2 外部目标手填原 Prompt 兜底）。

![APO Prompt 自动优化左右对比弹窗](./docs/screenshots/pg08-apo-optimize-dialog.png)

### 5. Dark Console OpenAPI 3.1 交互式文档控制台（`/api-docs`）
直接解析仓库唯一契约 [`contracts/openapi.yaml`](./contracts/openapi.yaml)（43 条路径 / 69 个 Schema），内网零外链渲染并集成语义 CSS 变量暗黑主题与同源认证联调。

![/api-docs Dark Console 交互文档控制台](./docs/screenshots/api-docs-dark-console.png)

---

## 系统架构与能力边界

```text
D:\Evaluation Middle Platform\src  (Git Root · package: eval-platform)
├── app/            # Next.js 16 App Router + proxy.ts 鉴权拦截（11 页面 + 46 API route.ts + ErrorBoundary）
├── components/     # Radix UI + Tailwind CSS v4 (CSS-first) Dark Console、TanStack Table 9、ECharts 6、SVG TraceTimeline
├── contracts/      # @eval-platform/contracts 独立包（Zod 4 唯一字段事实源 + openapi.yaml）
├── db/             # PostgreSQL 18 · 29 个顺序 SQL 迁移（0001..0029）· 22 张表 · 22 触发器 · Drizzle 0.45 查询层
├── lib/            # AES-256-GCM 密文加解密、7 个内置算子 + Judge、Kappa 引擎、@prometheus-io/client 指标
├── worker/         # 独立常驻任务进程（claim_next_run SKIP LOCKED + p-limit 并发 + 协作边界取消）
├── scripts/        # dev-all.ts、e2e-real-t1.ts、check-tokens.mjs、pw-local.ts
└── docs/           # 操作手册、安全治理报告、多租户架构预研与事实规格文档
```

### 实测工程基线（`v1.1.0` · `Next 16.5.0 + Tailwind 4.3.5 + Zod 4.6.7 + PG 18`）
- **自动化测试与浏览器走查**：Vitest 5（`89 files / 982 passed / 0 failed / 0 skipped`，含真实 PostgreSQL 18 `eval_platform_test` 与 Edge 浏览器渲染测试）；5 大核心页面亮/暗 10 截图浏览器走查实测 `console.error = []`、`pageerror = []`。
- **并发与容灾复测**（200 题基准）：并发 `concurrency=32` 全量 200 题耗时 **`4.22 秒`**（`47.40 cases/s`，SSE 200 帧 1:1 零丢帧），半程触发 `POST /api/runs/{id}/cancel` 在 **`251 ms`** 内切入终态 `CANCELLED`（前端进度条实测平滑推进无丢帧）。
- **生产级可观测性与依赖安全**：内置 `GET /api/metrics`（`@prometheus-io/client@0.16.1`，含 6 项冷启动保底 Gauge 与 `http_request_duration_seconds`、`db_pool_*`），支持可选 `METRICS_BEARER_TOKEN`；`npm audit` 实测 **`0 Critical / 0 High`**（仅 dev 链 `drizzle-kit` 保留 4 条 Moderate）。

### 适用范围与当前限制
- **单工作区默认形态**：当前运行时按单租户交付（`datasets` 与 `targets` 保留 `workspace_id='default'`）；多租户演进路径（共享表 + PostgreSQL Row Level Security、JWT `tenant_id` 与 `withTenantTx`）已在 [`docs/ARCHITECTURE-TENANT.md`](./docs/ARCHITECTURE-TENANT.md) 完成架构预研，尚未改写现有表结构。
- **数据回流物理隔离**：评测得分、人工盲评标签与 Badcase 记录禁止回流用作模型训练或微调语料。
- **依赖治理说明**：已于 `v1.1.0` 完成 Next 16 / React 19 / Tailwind 4 / Zod 4 / Drizzle 0.45 / Vitest 5 / TanStack Table 9 / ECharts 6 / PostgreSQL 18 跨代升级，仅因上游 `peerDependencies` 锁定暂留 `js-yaml@4.3.2`、`eslint@9.39.4` 与 `typescript@5.9.3`，完整边界见 [`docs/SECURITY.md`](./docs/SECURITY.md)。
- **仓库许可状态**：本仓库当前**尚未放置 `LICENSE` 文件**（仅供团队内审阅与本地自托管部署使用；如需公开发布开源或商业授权分发，需先补齐正式许可证文件）。

---

## 文档索引

- 用户操作手册（解锁、导入、合成、并发跑批、Kappa 校准与 APO 优化）：[`docs/USER-GUIDE.md`](./docs/USER-GUIDE.md)
- OpenAPI 契约骨架：[`contracts/openapi.yaml`](./contracts/openapi.yaml)
- 依赖安全治理报告：[`docs/SECURITY.md`](./docs/SECURITY.md)
- 多租户 RLS 架构预研：[`docs/ARCHITECTURE-TENANT.md`](./docs/ARCHITECTURE-TENANT.md)
- LiteLLM Sidecar 与真模型配置：[`docs/LITELLM-SETUP.md`](./docs/LITELLM-SETUP.md)
- 工程规则、视觉 Token 规范与交接基线：[`docs/工程规则.md`](./docs/工程规则.md) · [`docs/facts/DESIGN.md`](./docs/facts/DESIGN.md) · [`docs/HANDOFF.md`](./docs/HANDOFF.md) · [`AGENTS.md`](./AGENTS.md)

---

如果这个项目帮你把 Prompt 调优、Agent 路径观测或 CI 回归卡点落到了实处，欢迎点亮一个 [**Star**](https://github.com/qingfeng092802/Evaluation-Middle-Platform/stargazers) 方便随时回查；也欢迎点击 [**Watch Releases**](https://github.com/qingfeng092802/Evaluation-Middle-Platform/releases) 或通过 [**Issues**](https://github.com/qingfeng092802/Evaluation-Middle-Platform/issues) 提交建议与真实评测场景反馈。
