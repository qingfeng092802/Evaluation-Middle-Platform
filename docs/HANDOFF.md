# HANDOFF · 评测中台唯一研发事实源（v3 · M1–M5 收尾与安全加固后）

> **本文件的唯一用途**：让接手的 AI 工具或研发人员在不读聊天记录的前提下，靠**可寻址的路径与可复验的命令**恢复完整上下文。
>
> **不写散文，只写事实。** 每个结论与命令均对应本仓库可复验现状；历史归档版本可通过 `git show 3e9f556:docs/HANDOFF.md`（v1）或 `git show d3c99ef:docs/HANDOFF.md`（v2）追溯。
>
> 更新时间：2026-11-26

---

## 1. 仓库拓扑与当前基线状态

| 项 | 值 |
|---|---|
| 项目名称 | 企业级 AI 评测中台（Evaluation Middle Platform） |
| 外层引导目录 | `D:\Evaluation Middle Platform`（存放外层 `README.md` / `AGENTS.md` / `CLAUDE.md` / `docs/` 镜像，**不是 git 仓库**） |
| **唯一源码主仓（git root）** | **`D:\Evaluation Middle Platform\src`**（`origin`: `https://github.com/qingfeng092802/Evaluation-Middle-Platform.git`） |
| 历史旧前端仓状态 | `D:\pingcezhongtai`（原 `web/` 拆分仓）**已停止独立开发并归档**，全部能力已收敛至本主仓 |
| 当前工作分支 | `main`（与 `origin/main` 同步） |
| 数据底座规模 | **21 张表 / 26 个顺序迁移（`0001`–`0026`）/ 22 个数据库触发器** |
| 最近一轮全量验证（commit `b6ad802`） | `typecheck` rc=0 · `lint:design` rc=0 · `npm run build` rc=0 · `npm test` **80 文件 / 922 passed / 0 skipped / 0 failed** · `check:datasets-render` 绿 · `scripts/e2e-real-t1.ts` 真模型 T1 首跑 COMPLETED |

### 1.1 里程碑标签与关键主干提交链

| 里程碑 / 阶段 | Git Tag / Commit | 交付内容摘要 |
|---|---|---|
| **M1 · 核心底座** | `v0.1.0-m1`（`dc04385`，已推） | 不可变数据集/版本/Case 底座 + 6 确定性算子 + Postgres 队列与僵尸回收 + PG-01…PG-06 |
| **M2 · 网关与并发** | `v0.1.0-m2`（`5277fd5`，已推） | 多模型网关（AES-256-GCM 密文存储 + `model_prices`）+ LLM-as-a-Judge + `p-limit` 并发 + `gateway_idempotency` + SSE |
| **M3 · 对比与诊断** | `v0.1.0-m3`（`2dec565`，已推） | `/runs/compare` 对比工作台 + 双栏 Case Diff + `case_human_labels` 只增不改标注 + 基线提名与审批 |
| **M4 · 门禁与台账** | `v0.1.0-m4`（`a74c789`，已推） | 门禁规则与 CI 拉取模式（`callback_tokens`）+ 出站派发留痕（`0021`）+ `/ledger` 4 维成本台账 + `/evaluators` + T2 外部 Target |
| **M5 · 推入模式与取消** | `v0.2.0-m5`（`4ddf99d`，annotated tag，已推） | GitHub Webhook HMAC 验签（`0022` `github_integrations` / `webhook_deliveries` / `pr_trigger_rules`）+ Commit Status 回写 + `/settings` GitHub 集成区块 + `eval_runs.cancel_requested`（`0023`）协作式取消与 `POST /api/runs/[runId]/cancel` + Fixture 端口避让迁移至 `18787` |
| **安全止血加固** | `d9f5e5e`（已推 `origin/main`） | 双 Key + HttpOnly Cookie 全站写鉴权（`middleware.ts`、`lib/api/auth.ts`、`app/api/auth/session/route.ts`、`components/shell/auth-unlock.tsx`），消除客户端 `X-Role` 伪造漏洞 |
| **构建修复与真模型破冰** | `b6ad802`（已推 `origin/main`） | 修复 `app/evaluators/page.tsx` 与 `app/ledger/page.tsx` 客户端页面误导 `metadata` 导致的 `next build` 失败（拆出 `layout.tsx`）；新增 `docs/LITELLM-SETUP.md` 与 `scripts/e2e-real-t1.ts` 并实测打通真实大模型 |

---

## 2. 阶段一～三落地细则（M5 闭环 · 安全防线 · 真环境破冰）

### 2.1 M5 闭环与端口避让
- **Webhook 与投递账本**：`POST /api/integrations/github/webhook` 执行 HMAC-SHA256 验签，写入只追加的 `webhook_deliveries`（重放请求命中幂等返回 `DEDUPED`），匹配 `pr_trigger_rules` 后触发评测并异步回写 GitHub Commit Status；`scripts/github-ci-simulator.ts` 已修复路由、token 与 SHA 问题并跑通。
- **协作式取消**：`POST /api/runs/[runId]/cancel` 置位 `eval_runs.cancel_requested`；`worker/loop.ts` 在每条 Case 执行前检查数据库 `cancel_requested`，命中则停止派发剩余 Case 并将运行置为终态 `CANCELLED`。
- **Fixture 默认端口 `18787`**：`.env` / `.env.example`、`scripts/dev-all.ts` 与 `tools/fixture-gateway/` 默认端口统一从 `8787` 改为 `18787`，避让宿主机 `:8787` 占用。

### 2.2 双 Key + HttpOnly Cookie 写鉴权（`d9f5e5e`）
- **角色映射与环境变量**：
  - `PLATFORM_API_KEY` → `ROLE-A`（研发：数据集/Target/发起评测/取消/提名基线）
  - `PLATFORM_ADMIN_KEY` → `ROLE-B`（管理员：含 A 全部写权限 + 基线确认/驳回）
- **拦截与 fail-closed 策略**：
  - `middleware.ts` 拦截所有 `/api/*` 写方法（`POST` / `PUT` / `PATCH` / `DELETE`），校验 `x-api-key` 请求头或 `POST /api/auth/session` 签发的 `HttpOnly` 会话 Cookie；使用常量时间比对；未配置 Key 时 fail-closed 返回 `401`。
  - **独立鉴权白名单**：`/api/integrations/github/webhook`（HMAC-SHA256 验签）与 `/api/gates/results/*`（`callback_tokens` SHA-256 校验）；`/api/auth/session` 用于解锁校验与签发/清除 Cookie。`GET` 只读接口默认放行。
  - **消灭 `X-Role` 伪造**：`app/api/baselines/[baselineId]/decision/route.ts` 仅采信 `resolveAuthenticatedRole(req)`，非 `'B'` 角色返回 `403`。
  - **前端解锁入口**：已移除旧 `RoleSwitcher`，改为顶栏 `AuthUnlock`（「未解锁」输入框 → `POST /api/auth/session` 写 Cookie，不向前端暴露密钥）。

### 2.3 生产构建与真实模型接入（`b6ad802`）
- **构建修复**：将 `app/evaluators/page.tsx` 与 `app/ledger/page.tsx` 的 `metadata` 移至各自 Server Component `layout.tsx`（`app/evaluators/layout.tsx`、`app/ledger/layout.tsx`），`npm run build` 恢复 `rc=0`。
- **LiteLLM Sidecar 接入指引**：见 [`docs/LITELLM-SETUP.md`](LITELLM-SETUP.md)（支持直连 OpenAI 兼容厂商或通过 `npm run gateway:config` + `docker compose --profile gateway up -d litellm` 拉起本机 `:4000` 路由限流）。
- **真实 T1 首跑实测**：运行 `npx tsx scripts/e2e-real-t1.ts` 读取 `.env` 真实凭据完成 `Provider → model_prices → Probe → Target → Dataset → Run → COMPLETED`，实测通过 `SCNet Token Plan`（`DeepSeek-V4.1-Flash-1017-Event`）返回真实回答、`tokens_in=95` / `tokens_out=120` 与准确 `cost_target=0.00115 CNY`。

---

## 3. 关键文件路径

| 用途 | 路径 |
|---|---|
| 工程纪律入口 | `D:\Evaluation Middle Platform\AGENTS.md`（正本）· `src/AGENTS.md`（入口指针） |
| 唯一研发交接事实源 | `src/docs/HANDOFF.md`（git 内正本）↔ `D:\Evaluation Middle Platform\docs\HANDOFF.md`（外层镜像） |
| 事实文档与红线 | `docs/facts/`（`database-schema` / `technical-solution` / `pages-and-flows` / `user-stories` / `product-overview` / `DESIGN.md`）、`docs/工程规则.md`、`docs/LEARNINGS.md` |
| 接口与数据库契约 | `src/contracts/src/*.ts`、`src/contracts/openapi.yaml` |
| LiteLLM 与真模型脚本 | `src/docs/LITELLM-SETUP.md`、`src/scripts/e2e-real-t1.ts` |
| Git 门禁钩子 | `src/.githooks/pre-commit`（执行 `typecheck` + `lint` + 全量 `npm test`） |

---

## 4. 已知边界与运行注意事项（接手必读）

1. **U-1 · `taskkill` 子孙清理分支**：CI Windows 下断言 `taskkill /T /F` 分支真实执行的 H-11 用例仍受限于单机同源环境，需 CI Windows Runner 或第二台 Windows 机器补验（见 `docs/Spec/U-1-CI-验证清单.md`）。
2. **禁止并发提交踩库**：`src/.githooks/pre-commit` 会运行全量 `npm test`，测试套件操作 `eval_platform_test`（`dropAndRecreateSchema`）。多个 `git commit` 严禁并发执行，必须串行等待上一笔钩子完全退出。
3. **`globalSetup` 三态语义（`tests/global-setup.ts`）**：`npm test` 探测 `:3000`，若外部已有 `dev:all` 则复用且 teardown 不杀；未起则 detached 拉起并等待就绪（teardown `taskkill /T /F`）；Windows 下须注意 `.cmd` shim 需 `shell: true`。
4. **`.env` 敏感凭据安全**：`.env` 与 `tools/litellm/gateway.env` 已加入 `.gitignore`，内含 `PLATFORM_API_KEY`、`PLATFORM_ADMIN_KEY`、`PROVIDER_KEY_SECRET` 与厂商 Key，严禁入库或写入日志/文档。
5. **当前代码冻结边界**：当前处于【前端美化】视觉重构调研阶段，在 `DESIGN.md` 修订方案获批前**禁止修改现有前端页面组件代码**。
6. **浏览器用例跳过处理（`PW_CORE_PATH`）**：如果跑测试出现浏览器用例跳过（`[pw-local] 未找到 playwright-core`），请设置 `PW_CORE_PATH` 环境变量指向可用的 `playwright-core/index.js`（详见 `scripts/pw-local.ts` 与 `.env.example`）。

---

## 5. 当前待办与下一步路线

1. **UI 视觉重构调研与 `DESIGN.md` 修订（进行中）**：基于开源 LLM 评测/可观测平台调研（`docs/Spec/UI-DESIGN-REFERENCE.md`），梳理配色中性化、`/runs` 指标密度、对比矩阵热力区、Diff 分栏体验与层次规范，形成 `DESIGN.md` 修订提案待负责人裁定。
2. **UI 视觉重构落地**：`DESIGN.md` 修订拍板后，对齐 `app/globals.css`、`tailwind.config.ts`、`check:tokens` 及各页面组件并完成全量门禁与截图验收。
3. **CI Windows 环境补验**：在真实 GitHub Actions / Windows Runner 上完成 U-1 验证与真 PR Webhook 联调。

---

## 6. 复验命令汇总

```bash
cd "D:/Evaluation Middle Platform/src"
git log --oneline -5
git ls-remote --heads --tags origin
git status --porcelain

npm run typecheck
npm run lint:design
npm run build
npm test
npm run check:datasets-render   # 需 dev:all 在跑
npx tsx scripts/e2e-real-t1.ts  # 需 dev:all 在跑且 .env 已配真实厂商环境变量
```
