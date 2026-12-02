# 评测中台（Evaluation Middle Platform）

**目标**：把「改 prompt / 换模型 / 换 RAG 之后是否退化」变成可用同一套评测集反复回归、全链路可复现、数据与成本可审计的工程门禁。

> **5 秒体验完整评测闭环**：只需在 `src/` 目录下运行一键脚本 **`quickstart`**，即可自动检查 Docker、拉起 PostgreSQL 16、生成 `.env`、执行迁移与演示种子、并启动全栈服务（控制台 `http://127.0.0.1:3000` · API 文档 `http://127.0.0.1:3000/api-docs`）。
> - **Windows (PowerShell)**：`cd src && .\quickstart.ps1`
> - **macOS / Linux**：`cd src && chmod +x quickstart.sh && ./quickstart.sh`

> 仓库拓扑说明：`D:\Evaluation Middle Platform\src` 是唯一的 Git 源码主仓（`origin`: `qingfeng092802/Evaluation-Middle-Platform`）；原 `D:\pingcezhongtai\web` 已归档停止独立开发，全部前后端能力均已收敛至此全栈仓。

---

## 核心能力与里程碑状态（M1 – M5 + 安全加固与真模型闭环）

目前已完成 **M1 – M5 全部里程碑（含 `v0.2.0-m5` 注解标签）** 及后继生产级安全加固与真模型破冰验证：

- **M1 · 不可变数据底座与确定性评测（`v0.1.0-m1`）**
  - 版本与快照不可变（PostgreSQL 触发器硬约束 `dataset_versions`、`dataset_cases`、`target_versions`、`eval_case_results`、`run_evaluators`、`eval_runs` 终态冻结）。
  - 6 个确定性内置算子：`recall_at_k` / `mrr` / `ndcg_at_k` / `json_schema` / `regex` / `numeric_fidelity`。
  - Postgres 异步任务队列（`claim_next_run()`）、心跳租约与僵尸回收（`reclaim_stale_runs()`）。
- **M2 · 多模型统一网关、LLM 裁判与 SSE 并发跑批（`v0.1.0-m2`）**
  - 厂商凭证使用 `PROVIDER_KEY_SECRET` 以 **AES-256-GCM 密文落库**，支持直连 OpenAI 兼容网关或 **LiteLLM Sidecar 容器**路由（详见 [`docs/LITELLM-SETUP.md`](docs/LITELLM-SETUP.md)）。
  - `model_prices` 为平台成本**唯一事实源**，`eval_case_results` 按实时精确 token 用量自动生成 `cost_target` / `cost_judge` / `cost_total`。
  - 支持 LLM-as-a-Judge 裁判算子、`p-limit` 并发控制、`gateway_idempotency` 幂等占位与 `SSE`（`GET /api/runs/[runId]/stream`）快照 + 实时增量推流。
- **M3 · 双版本 A/B 对比与 Badcase 诊断（`v0.1.0-m3`）**
  - `/runs/compare` 对比工作台与严格不可比拦截（`describeIncomparable`）、双栏 Case Diff 诊断抽屉、`case_human_labels` 只增不改人工缺陷标注。
  - 基线提名与审批闭环（ROLE-A 提名 → ROLE-B 确认/驳回）。
- **M4 · CI 拉取门禁、成本台账与 T2 外部 Target（`v0.1.0-m4`）**
  - 回归门禁规则与 **CI 拉取模式**（`callback_tokens` SHA-256 哈希鉴权 + `GET /api/gates/results/[runId]`）及飞书/企微/Webhook 出站留痕（`outbound_dispatch_logs`）。
  - 全局 4 维成本对账台账（`/ledger`）、自定义算子库（`/evaluators`）与 T2 外部 HTTP Endpoint Target（密文头存储与运行期解密）。
- **M5 · GitHub 原生 Webhook 推入模式与协作式取消（`v0.2.0-m5`）**
  - **GitHub 推入模式**：`POST /api/integrations/github/webhook`（HMAC-SHA256 验签）、`webhook_deliveries` 只追加投递账本（重放返回 `DEDUPED`）、`pr_trigger_rules` 规则匹配与 Commit Status 自动回写，并在 `/settings` 提供集成管理、规则配置与投递历史面板。
  - **协作式取消**：`eval_runs.cancel_requested` 协同通道 + `POST /api/runs/[runId]/cancel` 接口，Worker 在每条 Case 边界实时检查并安全中止入终态 `CANCELLED`。
- **双 Key 鉴权防线与真模型 T1 首跑**
  - **双 Key + HttpOnly Cookie 写鉴权**：`middleware.ts` 与 `lib/api/auth.ts` 对全部写操作（`POST` / `PUT` / `PATCH` / `DELETE`）强制常量时间校验 `PLATFORM_API_KEY`（ROLE-A）或 `PLATFORM_ADMIN_KEY`（ROLE-B），未配置 Key 时 fail-closed 返回 `401`；基线裁定接口强制要求 ROLE-B（否则 `403`）；Webhook HMAC 与 CI 回调 Token 保持独立验签放行；顶部栏提供「Key 解锁」写入 HttpOnly Cookie。
  - **真模型闭环与生产构建**：`scripts/e2e-real-t1.ts` 已对真实 OpenAI 兼容大模型跑通端到端 T1 评测、token 统计与单价结算；`npm run build` 生产构建通过。

---

## 技术栈与架构概览

- **全栈框架**：Node.js >= 20 · Next.js 15 App Router · React 19 · TypeScript 5
- **UI 与可视化**：Tailwind CSS 3.4 · Radix UI · TanStack Table v8 · ECharts 5 · Lucide Icons · Sonner
- **数据层与队列**：PostgreSQL 16（Docker）· Drizzle ORM · **21 张核心/横切表** · **26 个顺序迁移（`0001`–`0026`）** · **22 个数据库触发器**
- **包与工作区**：`contracts/`（`@eval-platform/contracts` 独立包，含 Zod Schema 与 `openapi.yaml` 契约）
- **测试体系**：Vitest 全量集成与契约测试套件

---

## 目录结构（`src/`）

| 路径 | 职责 |
|---|---|
| `app/` | Next.js App Router 页面（`/runs`、`/runs/new`、`/runs/[runId]`、`/runs/compare`、`/datasets`、`/targets`、`/evaluators`、`/ledger`、`/settings`）与 API 路由 |
| `components/` | UI 基础原语、App Shell（含「Key 解锁」与主题切换）、图表、表格列与 Diff 抽屉 |
| `contracts/` | `@eval-platform/contracts` 可编译契约、表/触发器索引与 `openapi.yaml` |
| `db/` | `0001`–`0026` SQL 迁移脚本、Drizzle Schema 与 Repository 层 |
| `lib/` | 网关客户端与密钥加解密、双 Key 鉴权、算子实现、门禁引擎、GitHub Webhook/Status 逻辑、SSE 与 ECharts 主题 |
| `worker/` | Postgres 任务领取、心跳续约、僵尸回收、`p-limit` 并发与 Case 边界取消循环 |
| `scripts/` | `dev-all.ts`、`e2e-real-t1.ts`、`github-ci-simulator.ts`、`ci-pull-simulator.ts`、`check-tokens.mjs` 等 |
| `tools/` | 本地 Fixture 网关（默认端口 `18787`）与 LiteLLM Sidecar 容器配置模板 |
| `docs/` | 研发事实文档、架构决策、设计与里程碑规格（唯一研发交接事实源见 [`docs/HANDOFF.md`](docs/HANDOFF.md)） |

---

## 快速开始与日常门禁

### 方式 A：一键启动（推荐）

只需运行 `quickstart`，5 秒体验完整评测闭环（自动检查 Docker 状态、拉起 PostgreSQL、复制 `.env`、执行迁移与 Seed 数据，并启动 `dev:all`）：

```powershell
# Windows (PowerShell)
cd "D:\Evaluation Middle Platform\src"
.\quickstart.ps1
```

```bash
# macOS / Linux
cd "Evaluation Middle Platform/src"
chmod +x quickstart.sh && ./quickstart.sh
```

> 详细使用流程（Key 解锁权限、数据集导入与 AI 合成、并发跑批、Kappa 一致性校准、APO 自动优化）见 [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md)。

### 方式 B：分步手动启动

```bash
cd "D:/Evaluation Middle Platform/src"

# 1. 复制环境变量并配置必需密钥（DATABASE_URL / PROVIDER_KEY_SECRET / PLATFORM_API_KEY / PLATFORM_ADMIN_KEY）
cp .env.example .env

# 2. 启动 PostgreSQL 16 并执行迁移
npm run db:up
npm run db:migrate

# 3. 启动全栈开发监督进程（db → migrate → seed → fixture:18787 → worker → next:3000）
npm run dev:all

# 4. 可选：按 docs/LITELLM-SETUP.md 配置真实大模型网关并执行端到端 T1 首跑
npx tsx scripts/e2e-real-t1.ts
```

提交前全量门禁与生产构建：

```bash
npm run typecheck             # TypeScript 与 contracts 包类型检查
npm run lint:design           # ESLint + Stylelint + 设计 Token 检查（check:tokens）
npm test                      # Vitest 全量单测与真实 PostgreSQL 集成测试（独立连接 eval_platform_test）
npm run build                 # Next.js 生产构建检查
npm run check:datasets-render # 运行中 dev:all 页面的 Playwright/HTTP 渲染探针
```

> 若跑测试出现浏览器用例跳过（`[pw-local] 未找到 playwright-core`），请设置 `PW_CORE_PATH` 环境变量指向可用的 `playwright-core/index.js`（PowerShell 示例：`$env:PW_CORE_PATH='.../node_modules/playwright-core/index.js'`）。

---

## 研发入口导航

1. 协作红线与工程纪律：[`AGENTS.md`](AGENTS.md)
2. 最新研发事实源与交接状态：[`docs/HANDOFF.md`](docs/HANDOFF.md)
3. LiteLLM 容器与真模型接入指引：[`docs/LITELLM-SETUP.md`](docs/LITELLM-SETUP.md)
4. 工程规则与视觉设计规范：[`docs/工程规则.md`](docs/工程规则.md)、[`docs/facts/DESIGN.md`](docs/facts/DESIGN.md)
