# HANDOFF · 评测中台唯一研发事实源（v1.1.0 · 全栈架构升级与终极防爆验收）

> **本文件的唯一用途**：让接手的 AI 工具或研发人员在不读聊天记录的前提下，靠**可寻址的路径与可复验的命令**恢复完整上下文。
>
> **不写散文，只写事实。** 每个结论与命令均对应本仓库可复验现状；历史归档版本可通过 `git show 3e9f556:docs/HANDOFF.md`（v1）或 `git show d3c99ef:docs/HANDOFF.md`（v2）或 `git show 6b80354:docs/HANDOFF.md`（v3）追溯。
>
> 更新时间：2026-12-05

---

## 1. 仓库拓扑与当前基线状态

| 项 | 值 |
|---|---|
| 项目名称 | 企业级 AI 评测中台（Evaluation Middle Platform） |
| 外层引导目录 | `D:\Evaluation Middle Platform`（存放外层 `README.md` / `README_EN.md` / `AGENTS.md` / `CLAUDE.md` / `docs/` 镜像，**不是 git 仓库**） |
| **唯一源码主仓（git root）** | **`D:\Evaluation Middle Platform\src`**（`origin`: `https://github.com/qingfeng092802/Evaluation-Middle-Platform.git`） |
| 历史旧前端仓状态 | `D:\pingcezhongtai`（原 `web/` 拆分仓）**已停止独立开发并归档**，全部能力已收敛至本主仓 |
| 当前基线分支 / 标签 | `main`（即将合入 `chore/deps-upgrade` 并打标 **`v1.1.0`**） |
| 运行与数据底座规模 | **Node.js `>=24` · PostgreSQL `18-alpine` · 22 张表 · 29 个顺序 SQL 迁移（`0001`–`0029`）· 22 个不可变触发器** |
| 最近一轮全量验证（`v1.1.0`） | `typecheck` rc=0 · `lint:design` rc=0（184 文件）· `npm run build` rc=0 · `npm test`（`PW_CORE_PATH`）**89 文件 / 982 passed / 0 skipped / 0 failed** · `check:datasets-render` 绿 · 5 页亮暗 10 截图浏览器走查 `console.error = []` / `pageerror = []` · 200 题并发 32 压测 & 半程取消演练全通 · `npm audit` **0 Critical / 0 High** |

### 1.1 里程碑标签与关键主干提交链

| 里程碑 / 阶段 | Git Tag / 分支 | 交付内容摘要 |
|---|---|---|
| **M1 · 核心底座** | `v0.1.0-m1`（`dc04385`） | 不可变数据集/版本/Case 底座 + 6 确定性算子 + Postgres 队列与僵尸回收 + PG-01…PG-06 |
| **M2 · 网关与并发** | `v0.1.0-m2`（`5277fd5`） | 多模型网关（AES-256-GCM 密文存储 + `model_prices`）+ LLM-as-a-Judge + `p-limit` 并发 + `gateway_idempotency` + SSE |
| **M3 · 对比与诊断** | `v0.1.0-m3`（`2dec565`） | `/runs/compare` 对比工作台 + 双栏 Case Diff + `case_human_labels` 只增不改标注 + 基线提名与审批 |
| **M4 · 门禁与台账** | `v0.1.0-m4`（`a74c789`） | 门禁规则与 CI 拉取模式（`callback_tokens`）+ 出站派发留痕（`0021`）+ `/ledger` 4 维成本台账 + `/evaluators` + T2 外部 Target |
| **M5 · 推入模式与取消** | `v0.2.0-m5`（`4ddf99d`） | GitHub Webhook HMAC 验签（`0022`）+ Commit Status 回写 + `eval_runs.cancel_requested`（`0023`）协作式取消 + Fixture 端口避让 `18787` |
| **UI 视觉基线与 Dark Console** | `v0.3.0-ui` / `v0.3.2-dark-console` | 完整 UI 视觉重构（Dark Console 语义令牌、KISS 表格密度、Telemetry 卡片、SVG/ECharts 视觉校准） |
| **M6 · 高并发与容灾** | `v0.4.0-m6-resilience` | RAG 检索评估与 200 题并发 32 压测 + 超时熔断 + 50% 半程取消演练 + SSE 1:1 帧一致性闭环 |
| **M7 · 智能进化与生产基础设施** | `v1.0.0`（`6b80354`） | AI 合成数据集、Cohen's Kappa 校准、Agent Trace 时间轴 + `tool_sequence_match`、APO Prompt 一键优化、`/api-docs`、Prometheus `/api/metrics`、ErrorBoundary 脱敏落库 |
| **`v1.1.0` · 核心技术栈跨代升级** | `v1.1.0`（`chore/deps-upgrade`） | 升级 Node `>=24`、Next `16.5.0`、React `19.3.1`、Tailwind `4.3.5`、Zod `4.6.7`、Drizzle `0.45.4`、Vitest `5.1.2`、TanStack Table `9.3.1`、ECharts `6.1.0`、`@prometheus-io/client` `0.16.1`、PostgreSQL `18-alpine`，并通过浏览器 10 图亮暗走查与二次 200 题压测/取消演练 |

---

## 2. 核心基线与 `v1.1.0` 全栈升级冲突解决明细

### 2.1 M5 闭环与端口避让
- **Webhook 与投递账本**：`POST /api/integrations/github/webhook` 执行 HMAC-SHA256 验签，写入只追加的 `webhook_deliveries`（重放请求返回 `DEDUPED`），匹配 `pr_trigger_rules` 后触发评测并异步回写 GitHub Commit Status。
- **协作式取消**：`POST /api/runs/[runId]/cancel` 置位 `eval_runs.cancel_requested`；`worker/loop.ts` 在每条 Case 执行前检查数据库 `cancel_requested`，命中则停止派发剩余 Case 并将运行置为终态 `CANCELLED`。
- **Fixture 默认端口 `18787`**：避让宿主机 `:8787` 占用。

### 2.2 双 Key + HttpOnly Cookie 写鉴权
- **角色映射**：`PLATFORM_API_KEY` → `ROLE-A`（研发写操作）；`PLATFORM_ADMIN_KEY` → `ROLE-B`（含基线确认/驳回）。
- **拦截与 fail-closed 策略**：`proxy.ts`（原 `middleware.ts` 迁名）拦截全部 `/api/*` 写方法，校验 `x-api-key` 请求头或 `POST /api/auth/session` 签发的 `HttpOnly` 会话 Cookie；常量时间比对，未配置 Key 时 fail-closed 返回 `401`；`/api/integrations/github/webhook` 与 `/api/gates/results/*` 走各自独立签名/Token 鉴权白名单。

### 2.3 生产构建与真实模型接入
- **LiteLLM Sidecar 接入指引**：见 [`docs/LITELLM-SETUP.md`](LITELLM-SETUP.md)；真实 OpenAI 兼容 T1 验证脚本见 `scripts/e2e-real-t1.ts`。

### 2.4 `v1.1.0` 跨代升级清单与关键冲突解决（`chore/deps-upgrade`）
1. **运行时与废弃监控包替换**：
   - `engines.node` 升至 `>=24`（Node 20 已于 2026-04-30 EOL）；
   - `prom-client@15.1.3` 替换为官方继承包 **`@prometheus-io/client@0.16.1`**，对 `lib/metrics/index.ts` 中 6 个无标签 `Gauge` 在构造函数中显式 `.set(0)`，修复 v0.16 不自动初始化无标签 Gauge 导致的冷启动指标缺失；
   - 删除 `tsconfig.json` 中被 TS 7.0 移除的 `"baseUrl": "."`，`jsx` 设为 `"react-jsx"`。
2. **Next.js `16.5.0` + React `19.3.1` 迁移**：
   - `middleware.ts` 重命名为 **`proxy.ts`**（导出 `export async function proxy`），同步更新 `tests/api-auth.spec.ts` 与 `tests/observability.spec.ts`；
   - `next.config.ts` 移除 Next 16 已废弃的 `eslint` 配置块，增加 `allowedDevOrigins: ['127.0.0.1', 'localhost']`；
   - `package.json` 的 `dev` / `build` 与 `scripts/dev-all.ts` 显式保留 **`--webpack`** 标志，延续 `extensionAlias`（`.js` → `.ts`）映射而无需强改全仓 587 处 ESM `.js` 导入；
   - 清理 `components/ui/{button,input,scroll-area,sheet,tabs}.tsx` 共 10 处 `React.forwardRef` 为 React 19 原生 `ref` prop。
3. **Tailwind CSS `4.3.5` + Stylelint `18.2.0` + 浏览器走查修补**：
   - **彻底移除 `tailwind.config.ts`**，配置迁移至 CSS-first 的 `app/globals.css`（`@import "tailwindcss"`、`@theme inline`、`@custom-variant dark`、`@utility shadow-card|shadow-overlay|shadow-accent`），`postcss.config.mjs` 切换为 `@tailwindcss/postcss@^4.3.5`，`tailwindcss-animate` + `autoprefixer` 替换为 `tw-animate-css@^1.4.0`；
   - 同步升级 `stylelint@18.2.0`（`stylelint-config-standard@41.1.0`）、`@tailwindcss/forms@0.5.11`、`tailwind-merge@3.7.3`、`components.json` 及 `scripts/check-tokens.mjs`；
   - 真实浏览器走查中定位并修复两项渲染缺陷：在 `app/globals.css` 新增 `.eval-swagger .swagger-ui .info .title small pre { color: inherit; }` 修复 `/api-docs` 浅色模式下版本号/OAS 徽章白字浅底对比度问题；新增本地 `public/favicon.ico`（146B）彻底消除全站浏览器 `/favicon.ico` 404 `console.error`。
4. **Zod `4.6.7` + Drizzle ORM `0.45.4` + PostgreSQL `18-alpine`**：
   - `contracts/src/{common,gate,github,provider,target}.ts` 迁移至 Zod 4 顶层原语（`z.uuid()`、`z.iso.datetime({ offset: true })`、`z.url()`），`lib/` 与 UI 层将 `z.ZodTypeAny` 迁为 `z.ZodType`；
   - 因 Zod 4 对 `z.uuid()` 强制校验 RFC 9562/4122 版本/变体位，同步将 `db/repo/evalCaseResults.ts` 及 3 个测试文件内共 8 处占位假 UUID 替换为合规 UUID v4；
   - `db/schema/*.ts` 共 7 个文件 17 处 `pgTable` 第三参数从已弃用的对象返回语法 `(t) => ({...})` 迁为数组 `(t) => [...]`；
   - `docker-compose.yml` 升级至 **`postgres:18-alpine`**，并将数据卷挂载路径适配 PostgreSQL 18 规范改为 `/var/lib/postgresql`。
5. **Vitest `5.1.2` + TanStack Table `9.3.1` + ECharts `6.1.0` + Lucide React `1.87.0`**：
   - 根包与 `contracts` 同步升级 `vitest@^5.1.2`（`vite@^8.4.1`）；
   - `components/ui/data-table.tsx` 迁移至 TanStack Table v9 原生 `useTable` + `tableFeatures({ rowSortingFeature })`（`row.getAllCells()`、`sortUndefined: 'last'`）；
   - 升级 `echarts@6.1.0` 与 `lucide-react@1.87.0`，`/runs/compare` 3 算子雷达图与 `/ledger` 柱图在亮/暗切换下实测正常。
6. **因上游 `peerDependencies` 约束明确暂缓的三项**：
   - `js-yaml` 保持 `4.3.2`（`swagger-ui-react@5.36.0` 硬锁定 `=4.3.2`）；
   - `eslint` 保持 `9.39.4`（`eslint-config-next@16.5.0` 依赖 `eslint-plugin-import@^2.32.0`，peer 仅支持 `eslint ^9`）；
   - `typescript` 保持 `5.9.3`（`eslint-config-next@16.5.0` peer 上限 `<6.1.0`）。

---

## 3. 关键文件路径

| 用途 | 路径 |
|---|---|
| 工程纪律入口 | `D:\Evaluation Middle Platform\AGENTS.md`（正本）· `src/AGENTS.md`（入口指针） |
| 唯一研发交接事实源 | `src/docs/HANDOFF.md`（git 内正本）↔ `D:\Evaluation Middle Platform\docs\HANDOFF.md`（外层镜像） |
| 事实文档与红线 | `docs/facts/`（`database-schema` / `technical-solution` / `pages-and-flows` / `user-stories` / `product-overview` / `DESIGN.md`）、`docs/工程规则.md`、`docs/LEARNINGS.md` |
| 安全治理报告 | `src/docs/SECURITY.md` ↔ `D:\Evaluation Middle Platform\docs\SECURITY.md` |
| 接口与数据库契约 | `src/contracts/src/*.ts`、`src/contracts/openapi.yaml` |
| 鉴权代理与设计令牌样式 | `src/proxy.ts`、`src/app/globals.css`、`src/next.config.ts` |
| LiteLLM 与压测/浏览器检查脚本 | `src/docs/LITELLM-SETUP.md`、`src/scripts/m6-resilience-drill.ts`、`src/scripts/check-datasets-render.ts` |
| Git 门禁钩子 | `src/.githooks/pre-commit`（执行 `typecheck` + `lint` + 全量 `npm test`） |

---

## 4. 已知边界与运行注意事项（接手必读）

1. **`dev:all` 与 `next build` 产物隔离**：在 `npm run build` 后若需再起 `npm run dev:all` 或 `npm test`，须先跑 `npm run clean:next` 清理 `.next/`，避免 `scripts/check-next-artifacts.ts` 拦截混合产物；同时 `next dev` 会将 `next-env.d.ts` 指向 `./.next/dev/types/routes.d.ts`，收尾提交前请核查并用 `git checkout -- next-env.d.ts` 还原干净状态。
2. **禁止并发提交踩库**：`src/.githooks/pre-commit` 会运行全量 `npm test`（`dropAndRecreateSchema` 重建 `eval_platform_test`）。多个 `git commit` 严禁并发执行，必须串行等待上一笔钩子完全退出。
3. **`globalSetup` 三态语义（`tests/global-setup.ts`）**：`npm test` 探测 `:3000`，若外部已有 `dev:all` 则复用且 teardown 不杀；未起则 detached 拉起并等待就绪（teardown `taskkill /T /F`）；Windows 下 `.cmd` shim 需 `shell: true`。
4. **浏览器用例环境（`PW_CORE_PATH`）**：为保证 89 个测试文件、982 条用例全量执行（不跳过浏览器视觉对账），跑 `npm test` / `git commit` 时需保证可定位 `playwright-core`（可通过 `PW_CORE_PATH` 环境变量指向，见 `scripts/pw-local.ts` 与 `.env.example`）。
5. **`.env` 敏感凭据安全**：`.env` 与 `tools/litellm/gateway.env` 已加入 `.gitignore`，严禁入库或写入日志/文档/截图。
6. **PG 18 数据卷路径提示**：首次从旧 PG 16 数据卷迁移至 `postgres:18-alpine` 时需重建数据卷（`docker compose down -v && docker compose up -d db && npm run db:migrate && npm run db:seed`）。

---

## 5. 后续演进建议（非阻塞）

1. **Turbopack 全面切换评估**：待批量整理全仓 587 处 `.js` 相对路径导入规范或 Turbopack 原生 `resolveExtensions`/alias 对等能力补齐后，可移除 `package.json` 与 `scripts/dev-all.ts` 中的 `--webpack` 标志。
2. **ESLint 10 / TypeScript 7 跟进**：待 `eslint-config-next` 放开 `typescript >=6.1` 且将 `eslint-plugin-import` 替换为 ESLint 10 兼容实现后再统一升级。
3. **CI Windows 环境与多租户 RLS**：在真实 GitHub Actions Windows Runner 上补验 `taskkill /T /F` 进程树清理与真 PR Webhook 联调；多租户演进按 `docs/ARCHITECTURE-TENANT.md` 实施。

---

## 6. 复验命令汇总

```bash
cd "D:/Evaluation Middle Platform/src"
git log --oneline -8
git ls-remote --heads --tags origin
git status --porcelain

npm run typecheck
npm run lint:design
npm run clean:next && npm run build && npm run clean:next
npm test                        # 建议注入 PW_CORE_PATH 跑满 89 文件 / 982 passed
npm run check:datasets-render   # 需 dev:all 在跑
npx tsx scripts/m6-resilience-drill.ts   # 需 dev:all + mock-rag-endpoint 在跑
```
