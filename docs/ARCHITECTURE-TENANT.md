# 多租户架构演进预研方案（ARCHITECTURE-TENANT.md）

> 本文档为阶段二工程预研产出：**仅做架构设计推演，当前代码保持单租户现状，不做任何结构改动。**

---

## 1. 当前单租户架构盘点与局限性

基于当前代码库（迁移 `0001`–`0029`）的真实状态，平台按**单组织 / 单工作台实例**运行，存在以下结构性边界：

### 1.1 数据层现状与跨表隔离缺口
- **局部预留列**：目前全库 22 张表中，**仅有 `datasets`（`0001_datasets.sql`）与 `targets`（`0006_targets.sql`）定义了 `workspace_id text NOT NULL DEFAULT 'default'` 及复合唯一约束 `UNIQUE (workspace_id, name)`**。
- **未隔离表范围**：其余 20 张表（包括 `dataset_versions`、`dataset_cases`、`model_providers`、`model_prices`、`target_versions`、`evaluators`、`eval_runs`、`run_evaluators`、`eval_case_results`、`baselines`、`regression_gates`、`gate_evaluations`、`case_human_labels`、`gateway_idempotency`、`callback_tokens`、`outbound_dispatch_logs`、`github_integrations`、`webhook_deliveries`、`pr_trigger_rules`、`frontend_error_logs`）目前均无 `workspace_id` / `tenant_id` 列，全部数据混存于同一 `public` Schema 且默认共享可见。
- **单实体 ID 查询缺租户边界**：当前 `db/repo/*` 多数通过单列主键（如 `WHERE id = $1`）直接读写资源，若进入多租户环境且仅靠应用层手动加 `WHERE`，极易因某条 SQL 遗漏条件发生**越权 IDOR（跨租户读/改）**。

### 1.2 鉴权与身份载体局限
- **全局静态双 Key**：`lib/api/auth.ts` 仅校验环境变量 `PLATFORM_API_KEY`（`ROLE-A`）与 `PLATFORM_ADMIN_KEY`（`ROLE-B`），没有组织（`tenant_id`）与独立用户（`user_id`）概念；写入审计字段 `created_by` 依赖固定环境变量 `APP_CREATED_BY`（默认 `'m1-local'`）。
- **无外部 Webhook/回调租户路由表**：`github_integrations` 与 `callback_tokens` 未绑定 `workspace_id`，无法区分不同团队各自绑定的 GitHub App 与 CI 回调 Token。

### 1.3 运行调度与配额局限
- **全局混合并发队列**：`claim_next_run()` 按 `created_at` 全局先进先出领取 `eval_runs`，无法避免某一高频租户占满全部 `WORKER_CONCURRENCY` 槽位导致的「噪声邻居（Noisy Neighbor）」问题。
- **模型厂商与价格单点共享**：`model_providers` 的 `name` 全局唯一，多团队无法独立维护同名渠道（如各自配一个名为 `openai-prod` 的私密 API Key）。

---

## 2. 方案选型对比：共享表 + RLS vs 独立 Schema

| 评估维度 | 方案 A：共享表 + PostgreSQL Row Level Security (RLS)（推荐） | 方案 B：独立 Schema（Schema-per-Tenant） |
|---|---|---|
| **隔离保障机制** | **内核级强制策略**，由 PostgreSQL 引擎自动向每次查询注入租户谓词，即使应用层漏写 `WHERE` 也不越权 | **命名空间隔离**，每个租户独立表集合（`tenant_a.eval_runs`），通过 `search_path` 或显式前缀切换 |
| **与现有不可变触发器兼容度** | **极高**。现有 22 个不可变/状态机触发器及 `pg_notify` 通道仅维护一套定义 | **中低**。触发器、`EVAL_RUNS` 状态函数、枚举域需在每个租户 Schema 中复制维护 |
| **Schema 迁移（DDL）成本** | **O(1)**：一次迁移全站生效，与租户数量无关 | **O(N)**：1000 个租户意味着每次迁移需循环执行 1000 遍 DDL，部分失败回滚复杂度极高 |
| **数据库连接池复用度** | **高**。所有租户复用同一个 `pg.Pool` / PgBouncer 事务级连接池（配合 `SET LOCAL`） | **低/受限**。Prepared Statement 缓存按 Schema 膨胀，连接切换频繁改变 `search_path` 易触发缓存失效与内存暴涨 |
| **Worker 任务队列（`claim_next_run`）** | **原生统一队列**。Worker 通过一条 `claim_next_run()` 扫全表并按 `workspace_id` 公平调度 | **队列碎片化**。Worker 需轮询 N 个 Schema 或额外维护中心调度映射表，极易空转 |
| **单租户冷热备份 / 数据销毁** | 需按 `workspace_id` 条件导出或级联清理（且必须设计不可变表的合法合规删改通道） | 极其简单：直接 `pg_dump --schema=tenant_x` 或 `DROP SCHEMA tenant_x CASCADE` |
| **适用阶段** | **SaaS 多团队标准版（几十～数万租户）** | 仅适合极少数强合规隔离且数量很少（<50）的私有大客户 |

**架构裁定建议**：
未来多租户化应采用 **「共享表 + PostgreSQL Row Level Security (RLS) + 组合外键 `(workspace_id, id)`」** 为核心方案；针对有物理隔离诉求的极少数头部客户，保留独立的「单租户 Docker/K8s 部署实例 + 独立数据库」交付形态即可，不采用复杂的单库多 Schema 模式。

---

## 3. 核心改造蓝图（如果改用 RLS）

### 3.1 `workspace_id` 全表补齐与防跨租户引用设计

当前 `datasets` 和 `targets` 已有 `workspace_id text NOT NULL DEFAULT 'default'`，后续演进需按三阶段（Expand -> Backfill -> Enforce）推进：

1. **表级扩张与回填**：
   - 为其余业务实体表（`dataset_versions`、`dataset_cases`、`model_providers`、`model_prices`、`target_versions`、`evaluators`、`eval_runs`、`run_evaluators`、`eval_case_results`、`baselines`、`regression_gates`、`gate_evaluations`、`case_human_labels`、`gateway_idempotency`、`callback_tokens`、`outbound_dispatch_logs`、`github_integrations`、`webhook_deliveries`、`pr_trigger_rules`）统一增加 `workspace_id text NOT NULL DEFAULT 'default'`（新建工作区表 `workspaces(id, slug, plan, max_concurrency)` 并逐步去除写入默认值，要求显式传参）。
   - 将单列唯一约束改写为租户作用域复合唯一约束（例如 `model_providers`: `UNIQUE (workspace_id, name)`；`evaluators`: `UNIQUE (workspace_id, key)`）。
2. **组合外键封死引用穿透**：
   - 将主表主键或辅助唯一索引补充为 `UNIQUE (workspace_id, id)`；
   - 子表外键从 `REFERENCES targets(id)` 升级为 **`FOREIGN KEY (workspace_id, target_id) REFERENCES targets(workspace_id, id)`**。即使未来应用层被诱导传入属于租户 B 的 `targetVersionId` 或 `datasetVersionId`，PostgreSQL 外键约束也会直接拒绝写入，从存储层根除“跨租户拼接 Target + Dataset 发起评测”漏洞。
3. **系统公共价格与自定义价格并存（`model_prices`）**：
   - 若平台保留官方内置单价目录，可将 `model_prices.workspace_id` 设为可空（`NULL` 表示系统公共价格，只读），RLS 策略放行 `workspace_id IS NULL OR workspace_id = current_setting('app.current_tenant_id', true)`，写策略仅允许租户写入自有 `workspace_id`。

### 3.2 鉴权与身份链路演进（双 Key -> JWT / Tenant Key + `tenant_id`）

1. **Token 携带不可伪造的 `tenant_id`**：
   - **前端会话 / SSO 登录**：由网关或 Auth 服务签发标准 JWT（HMAC-SHA256 或 OIDC JWKS 非对称验签），Payload 约定：
     ```json
     {
       "sub": "usr_01J...",
       "tenant_id": "ws_team_alpha",
       "role": "A",
       "exp": 1796200000
     }
     ```
   - **CLI / CI 静态密钥升级**：保留 `x-api-key` 用法，但从环境变量双 Key 升级为数据库表 `workspace_api_keys (id, workspace_id, key_hash, role, revoked_at)`；校验哈希后解析出 `{ workspaceId, role }`，且不再信任前端或 HTTP 请求头中任意明文声明的 `x-tenant-id`。
2. **Edge Middleware 与 Route Handler 传递上下文**：
   - `middleware.ts` 验签通过后提取 `{ tenantId, userId, role }`；为避免伪造，Route Handler **不直接信任明文头**，而是复用同套 `resolveTenantAuth(req)` 读取已验签 JWT / HttpOnly Cookie / API Key 得到强类型上下文 `AuthContext { tenantId, userId, role }`。
3. **连接池安全注入（`withTenantTx` 模式）**：
   - Node.js 层复用 `pg.Pool` 时，严禁在池化连接上直接运行 `SET app.current_tenant_id = ...`（否则归还连接池后下一个租户的查询会残留上一个租户状态）。
   - 必须通过统一事务封装函数执行 **`SET LOCAL`**：
     ```ts
     export async function withTenantTx<T>(
       tenantId: string,
       fn: (client: PoolClient) => Promise<T>,
     ): Promise<T> {
       const client = await getPool().connect();
       try {
         await client.query('BEGIN');
         // 仅在当前事务生命周期内生效，COMMIT/ROLLBACK 后自动清除
         await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
         const result = await fn(client);
         await client.query('COMMIT');
         return result;
       } catch (err) {
         await client.query('ROLLBACK');
         throw err;
       } finally {
         client.release();
       }
     }
     ```
   - 同时为 `eval_runs` / 队列 Worker 增加公平调度机制：`claim_next_run()` 通过调度专用角色领取后，先读取 `run.workspace_id`，再在 `EXECUTE_CASE` 与落库阶段通过 `withTenantTx(run.workspace_id, ...)` 切换到目标租户视角。

---

## 4. 具体 PostgreSQL RLS 配置示例（DDL 草案）

> 注意：PostgreSQL 默认表所有者（Table Owner）及 `SUPERUSER` 会跳过 RLS。生产多租户必须严格分离「迁移角色（`eval_migrator`）」与「应用连接角色（`eval_app`，`NOBYPASSRLS`）」，并对核心表启用 `FORCE ROW LEVEL SECURITY`。

```sql
-- ============================================================================
-- 1. 角色分离：禁止应用连接串直接用 superuser / 表所有者登录
-- ============================================================================
CREATE ROLE eval_app NOINHERIT LOGIN PASSWORD '...';
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO eval_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO eval_app;

-- ============================================================================
-- 2. 安全上下文读取辅助函数（缺失时返回 NULL，确保 fail-closed 返回空集）
-- ============================================================================
CREATE OR REPLACE FUNCTION current_tenant_id() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.current_tenant_id', true), '')
$$;

-- ============================================================================
-- 3. 核心资产表 RLS（datasets 已有 workspace_id，需移除生产默认或强制校验）
-- ============================================================================
ALTER TABLE datasets ENABLE ROW LEVEL SECURITY;
ALTER TABLE datasets FORCE ROW LEVEL SECURITY;

CREATE POLICY p_datasets_tenant_isolation ON datasets
  AS RESTRICTIVE
  FOR ALL
  TO eval_app
  USING (workspace_id = current_tenant_id())
  WITH CHECK (workspace_id = current_tenant_id());

-- ============================================================================
-- 4. 核心运行表与不可变结果表 RLS（假设已补齐 workspace_id NOT NULL）
-- ============================================================================
ALTER TABLE eval_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE eval_runs FORCE ROW LEVEL SECURITY;

CREATE POLICY p_eval_runs_tenant_isolation ON eval_runs
  FOR ALL
  TO eval_app
  USING (workspace_id = current_tenant_id())
  WITH CHECK (workspace_id = current_tenant_id());

ALTER TABLE eval_case_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE eval_case_results FORCE ROW LEVEL SECURITY;

-- 结合现有 0016 trg_eval_case_results_no_update/no_delete：只允许本租户 SELECT 与 INSERT
CREATE POLICY p_eval_case_results_tenant_select ON eval_case_results
  FOR SELECT
  TO eval_app
  USING (workspace_id = current_tenant_id());

CREATE POLICY p_eval_case_results_tenant_insert ON eval_case_results
  FOR INSERT
  TO eval_app
  WITH CHECK (workspace_id = current_tenant_id());

-- ============================================================================
-- 5. 公共基准定价 + 租户自定义定价混合策略示例（model_prices）
-- ============================================================================
ALTER TABLE model_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE model_prices FORCE ROW LEVEL SECURITY;

-- 读：允许读取平台公共价格（workspace_id IS NULL）与本租户私有单价
CREATE POLICY p_model_prices_read ON model_prices
  FOR SELECT
  TO eval_app
  USING (workspace_id IS NULL OR workspace_id = current_tenant_id());

-- 写：禁止租户修改平台公共价格，仅允许插入所属租户的单价记录
CREATE POLICY p_model_prices_insert ON model_prices
  FOR INSERT
  TO eval_app
  WITH CHECK (workspace_id IS NOT NULL AND workspace_id = current_tenant_id());
```

---

## 5. 演进风险与落地校验清单

1. **不可变触发器交互校验**：`trg_eval_runs_guard`、`trg_*_no_update` 在表级先于或配合 RLS 执行；任何租户在 `eval_case_results` 的写策略仅开放 `INSERT`，不允许放开 `UPDATE`/`DELETE` 绕过不可变性设计。
2. **Fail-Closed 兜底测试**：必须新增 L2 集成测试，验证当连接未调用 `set_config('app.current_tenant_id', ...)` 时，`SELECT * FROM datasets` 与 `SELECT * FROM eval_runs` 均**返回 0 行**而非回落到 `'default'`，同时验证跨租户 `INSERT` 必抛 PostgreSQL RLS `42501` 错误。
3. **Worker 与管理员特权边界**：后台 `worker` 轮询队列可通过带 `BYPASSRLS` 的 `eval_worker_dispatcher` 读取待调度 `eval_runs(id, workspace_id)`，一旦领取到具体 `run`，必须进入事务并 `SET LOCAL ROLE eval_app` + `set_config('app.current_tenant_id', run.workspace_id, true)` 后再调用 `executeCase` 与解码厂商 API Key，确保多步 Agent 与 T2 回调全链路绝无跨租户串流。
