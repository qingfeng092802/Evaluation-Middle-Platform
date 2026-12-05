# 依赖安全审计与治理报告（SECURITY.md）

> 审计范围：`D:\Evaluation Middle Platform\src`（Node.js `>=24`，Next.js `16.5.0` / React `19.3.1` / Drizzle ORM `0.45.4` / Zod `4.6.7` / Vitest `5.1.2` / Tailwind CSS `4.3.5` / TanStack Table `9.3.1` / ECharts `6.1.0` / `@prometheus-io/client` `0.16.1` / PostgreSQL `18-alpine`）  
> 审计工具：`npm audit --registry=https://registry.npmjs.org`（因国内 npmmirror 源未实现 `/security/advisories/bulk` 接口，统一通过官方 Registry 获取最新安全通告）  
> 演进原则：`v1.0.0` 曾通过同代锁定策略维持 **974** 个全量测试稳定性；`v1.1.0`（`chore/deps-upgrade`）完成独立跨代迁移与浏览器/压测终极防爆验收，全量自动化测试扩展至 **89 文件 / 982 passed / 0 skipped / 0 failed**。

---

## 1. 审计结果总览

| 维度 | `v1.0.0` 治理前基线 | `v1.0.0` 同代锁定后 | **`v1.1.0` 跨代升级实测（2026-12-05）** | 说明 |
|---|---|---|---|---|
| **Critical** | 3 | 2 | **0** | 历史 `cross-spawn` 已通过 `overrides` 清零；测试链 `vitest@5.1.2` / `vite@8.4.1` 跨代升级后 Critical 彻底归零 |
| **High** | 5 | 4 | **0** | `drizzle-orm@0.45.4`、`zod@4.6.7` 与 `next@16.5.0` 附带 `postcss` 跨代升级后 High 彻底归零 |
| **Moderate** | 15 | 15 | **4** | `echarts@6.1.0` 与 `next@16` 消除了 11 条 Moderate；仅存 4 条均在开发期 `drizzle-kit` 链路 |
| **Low / Info** | 0 / 0 | 0 / 0 | **0 / 0** | 无新增低危项 |

---

## 2. 已修复与跨代清零项

| 依赖包 | 原存在问题 / 风险版本 | `v1.0.0` → `v1.1.0` 修复与升级版本 | 对应通告 / 风险说明 |
|---|---|---|---|
| `cross-spawn` | `7.0.0 - 7.0.6`（Critical） | `overrides` 强制锁定 `cross-spawn@^7.1.2`（`7.1.2`） | `GHSA-ghv9-86vm-4v8m`（Windows 批处理命令注入） |
| `js-yaml` | `4.0.0 - 4.3.1`（High） | 锁定安全版 **`4.3.2`** | YAML 原型/解析漏洞 |
| `prom-client` | `15.1.3`（官方已弃用） | 迁移至 **`@prometheus-io/client@0.16.1`**，6 个无标签 Gauge 显式 `.set(0)` | 官方维护迁移替代与冷启动指标完备性 |
| `drizzle-orm` | `<0.45.2`（High） | 升级至 **`0.45.4`**（7 处 Schema 文件 17 处 `pgTable` 迁为数组语法） | `GHSA-gpj5-g38j-94v9`（SQL 标识符转义） |
| `zod` | `<4.6.6`（High） | 升级至 **`4.6.7`**（`contracts/` 迁顶层 `z.uuid()` / `z.iso.datetime()` / `z.url()`，8 处占位 UUID 合规化为 v4） | `GHSA-mrhx-c7xc-m3w5`（受约束集合校验内存耗尽） |
| `next` / `postcss` | `next@15.5.29` / 内嵌 `postcss <=8.5.22` | 升级至 **`next@16.5.0`**（`middleware.ts` → `proxy.ts`、`--webpack`、`allowedDevOrigins`） | High 级别内嵌 `postcss` 与 Next 15 Moderate 项 |
| `vitest` / `vite` / `tinypool` | `vitest <=4.1.10` / `vite <=6.4.3` | 升级至 **`vitest@5.1.2`** + **`vite@8.4.1`**（Node `>=24`） | Dev 测试工具链 Critical/High 清零 |
| `echarts` | `<6.1.0`（Moderate） | 升级至 **`echarts@6.1.0`** | Moderate 通告清零，对比雷达/柱图 E2E 重绘实测通过 |

---

## 3. 暂缓升级与生态锁定边界（Peer / Dev 工具链）

历史阶段（`v1.0.0`）曾**暂缓升级**全部破坏性大版本（Zod 4、Next 16、Drizzle 0.45、Vitest 5）；目前核心运行与测试大版本均已在 `v1.1.0` 完成迁移，仅以下项因上游生态 `peerDependencies` 或仅存在于开发迁移工具链而保持**暂缓升级**，不产生生产可利用路径：

| 包名 | 现状与目标 | 暂缓升级原因 / 影响作用域 | 缓解边界 |
|---|---|---|---|
| `js-yaml` | 保持 **`4.3.2`**（未升 `5.5.0`） | `swagger-ui-react@5.36.0`（当前最新）硬依赖 `"js-yaml": "=4.3.2"` | `4.3.2` 本身无已知高危漏洞，仅在服务端解析受控 `contracts/openapi.yaml` |
| `eslint` | 保持 **`9.39.4`**（未升 `10.16.0`） | `eslint-config-next@16.5.0` 直接依赖 `eslint-plugin-import@^2.32.0`，其 `peerDependencies` 最高仅支持 `eslint ^9` | 仅在开发期 CI/Git Hook 执行静态检查，不入产线产物 |
| `typescript` | 保持 **`5.9.3`**（未升 `7.0.2`） | `eslint-config-next@16.5.0` 限制 `typescript: ">=4.8.4 <6.1.0"` | 已提前删除 `tsconfig.json` 中被 TS 7 移除的 `"baseUrl": "."` 做好兼容准备 |
| `drizzle-kit` / `@esbuild-kit/*` / `esbuild` | **Moderate × 4** | 当前唯一残余 `npm audit` 通告（4 条 Moderate）；修复路径需等待 Drizzle 官方剥离 `@esbuild-kit/*` 链 | 仅用于离线执行 `db:migrate` / 开发调试，**不打包进 `next build` 生产产物，也不在服务端口暴露** |

---

## 4. 应用层内建安全控制（纵深防御）

1. **写接口双 Key Fail-Closed**：`proxy.ts`（按 Next.js 16 规范由原 `middleware.ts` 迁移重命名，导出 `export async function proxy`）与 `lib/api/auth.ts` 对全部变更接口执行 `SHA-256` 常量时间比对；顶栏解锁使用 `HttpOnly` + `SameSite=Lax` HMAC 签名 Cookie，禁止 `localStorage` 存放凭证；`next.config.ts` 显式收窄 `allowedDevOrigins: ['127.0.0.1', 'localhost']`。
2. **密文落库与写读非对称**：大模型厂商 API Key、T2 目标 `authHeader` 与 GitHub 凭证全部使用 `AES-256-GCM` 密文落库（`PROVIDER_KEY_SECRET` 缺失即拒绝加解密），契约出参仅返回掩码或布尔位。
3. **全局 ErrorBoundary 防泄漏**：生产异常通过 `POST /api/telemetry/errors`（JSON 解析前强制 `<= 16 KB` 上限）对凭据碎片（`Bearer` / `sk-*` / `ghp_*` / `x-api-key`）正则脱敏后落库至 `frontend_error_logs`，降级 UI 仅向终端用户展示脱敏指引与 `digest` 编号，不回传任何原始堆栈或数据库错误。
4. **全站零外部资源请求**：构建期与运行期均通过本地 npm 资源（`@fontsource/*`、本地 Swagger UI、本地 `public/favicon.ico`）提供字体、图标与样式，不存在外链 CDN 依赖（`tests/offline.spec.ts` 门禁守护）。
5. **指标接口可选令牌保护**：`GET /api/metrics`（已迁至 `@prometheus-io/client@0.16.1`）支持 `.env` 配置 `METRICS_BEARER_TOKEN`，非空时强制校验 `Authorization: Bearer <token>`。
