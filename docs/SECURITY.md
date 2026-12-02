# 依赖安全审计与治理报告（SECURITY.md）

> 审计范围：`D:\Evaluation Middle Platform\src`（Node.js `>=20`，Next.js `15.5.29` / React `19` / Drizzle ORM `0.38.x` / Zod `3.23.x` / Vitest `2.1.x`）  
> 审计工具：`npm audit --registry=https://registry.npmjs.org`（因国内 npmmirror 源未实现 `/security/advisories/bulk` 接口，统一通过官方 Registry 获取最新安全通告）  
> 基线锁定原则：**严禁为清零审计数字而跨大版本升级核心运行时或测试框架**，以维持全量 **974 个**自动化测试稳定性与生产行为一致性。

---

## 1. 审计结果总览

| 维度 | 治理前基线（含 phase 1 初始） | 治理后现状 | 说明 |
|---|---|---|---|
| **Critical** | 3（未改前） | **2** | 已通过 `overrides` 彻底消除 `cross-spawn` Critical；剩余 2 项属 dev/test 工具链（`vitest` / `tinypool`） |
| **High** | 5（stage 1 初始）-> 4 | **4** | `js-yaml` 已锁至安全版 `4.3.2`；剩余 4 项均为 SemVer Major 升级拦截项 |
| **Moderate** | 15 | **15** | 无破坏性安全路径且不影响生产可控边界 |
| **Low / Info** | 0 / 0 | **0 / 0** | 无新增低危项 |

---

## 2. 已修复的高危 / 严重漏洞（非破坏性锁定）

| 依赖包 | 原存在问题版本 | 修复策略与最终锁定版本 | 对应通告 |
|---|---|---|---|
| `cross-spawn` | `7.0.0 - 7.0.6`（`7.0.6` 含 Critical 漏洞） | 在 `package.json` 的 `"overrides"` 中强制锁定 `"cross-spawn": "^7.1.2"`，lockfile 已固定为 **`7.1.2`** | `GHSA-ghv9-86vm-4v8m`（Windows 批处理文件命令注入） |
| `js-yaml` | `4.0.0 - 4.3.1`（Stage 1 初始引入 `4.1.1`） | 通过 `--save-exact` 升级锁定至无漏洞同代小版本 **`4.3.2`** | High 级别 YAML 原型/解析漏洞 |

---

## 3. 暂缓升级的高危 / 严重漏洞（SemVer-Major 风险登记）

以下依赖漏洞经核查均需要跨越 SemVer Major（大版本）才能被 `npm audit fix` 消除。**依赖现有技术栈，大版本升级计划延后**，并在应用层与工程边界采取对应缓解措施，以免升级（如 Zod 4、Next 16、Drizzle 0.45、Vitest 5）破坏 API 契约与既有 **974** 个全量测试稳定性：

| 包名 | 严重级别 | 受影响范围 | 官方要求升级目标 | 作用域与可利用性评估 / 当前缓解措施 |
|---|---|---|---|---|
| `drizzle-orm` | **High** | `<0.45.2` | `0.45.4`（Major） | `GHSA-gpj5-g38j-94v9`（SQL 标识符未正确转义）。**缓解**：本仓库 DDL/动态迁移全走原生 `pg`；全部业务查询严格参数化（`$1, $2`）或使用静态表/列 Schema 映射，**从不将不可信用户输入作为 SQL 表名/列名标识符传入 Drizzle**。 |
| `zod` | **High** | `<4.6.6` | `4.6.7`（Major） | `GHSA-mrhx-c7xc-m3w5`（超大受约束集合校验内存耗尽）。**缓解**：所有 API 写端点均受 `PLATFORM_API_KEY` / `PLATFORM_ADMIN_KEY` 双 Key 鉴权拦截；公开匿名上报端点 `/api/telemetry/errors` 在 JSON 解析前强制校验请求体体积上限 **`<= 16 KB`**，避免超大嵌套集合进入 Zod。 |
| `postcss` | **High** | `<=8.5.22` | 随 `next@16.4.6`（Major）升级 | 仅存在于 `node_modules/next/node_modules/postcss@8.4.31`（项目根 `postcss` 已是安全的 `8.5.32`）。**缓解**：`postcss` 仅在构建/开发期编译本地受控样式文件，运行期从不处理终端用户上传的不可信 CSS / SourceMap。 |
| `vitest` / `vite` / `tinypool` | **Critical / High** | `vitest <=4.1.10` / `vite <=6.4.3` / `tinypool <=2.1.1` | `vitest@5.1.2`（Major） | 仅存在于 `devDependencies`（测试工具链），**不打包进 `next build` 生产运行产物，也不在线上端口暴露**。 |

> 说明：其余 15 条 Moderate 级别通告（主要涉及 `echarts <6.1.0`、`drizzle-kit` / `@esbuild-kit/*`、`typescript-eslint` / `minimatch` 及 `next@15` 自身 Moderate 项）均属内部开发链或仅接收服务端受控可信 JSON 数据；待下一独立大版本迁移窗口统一评估 `Next 16 + Zod 4 + Drizzle 0.45 + Vitest 5` 升级路径。

---

## 4. 应用层内建安全控制（纵深防御）

1. **写接口双 Key Fail-Closed**：`middleware.ts` 与 `lib/api/auth.ts` 对全部变更接口执行 `SHA-256` 常量时间比对；顶栏解锁使用 `HttpOnly` + `SameSite=Lax` HMAC 签名 Cookie，禁止 `localStorage` 存放凭证。
2. **密文落库与写读非对称**：大模型厂商 API Key、T2 目标 `authHeader` 与 GitHub 凭证全部使用 `AES-256-GCM` 密文落库（`PROVIDER_KEY_SECRET` 缺失即拒绝加解密），契约出参仅返回掩码或布尔位。
3. **全局 ErrorBoundary 防泄漏**：生产异常通过 `POST /api/telemetry/errors` 对凭据碎片（`Bearer` / `sk-*` / `ghp_*` / `x-api-key`）正则脱敏后落库至 `frontend_error_logs`，降级 UI 仅向终端用户展示脱敏指引与 `digest` 编号，不回传任何原始堆栈或数据库错误。
4. **全站零外部资源请求**：构建期与运行期均通过本地 npm 资源提供字体与图表样式，不存在外链 CDN 依赖（`tests/offline.spec.ts` 门禁守护）。
5. **指标接口可选令牌保护**：`GET /api/metrics` 支持 `.env` 配置 `METRICS_BEARER_TOKEN`，非空时强制校验 `Authorization: Bearer <token>`。
