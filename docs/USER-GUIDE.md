# 评测中台（Evaluation Middle Platform）用户操作手册

> 适用版本：M1–M7 完整闭环（确定性评测、LLM 裁判、A/B 对比与基线审批、CI 门禁、GitHub Webhook、AI 数据集合成、人工盲评 Kappa 校准、Agent Trace 观测、Prompt 自动优化 APO）。

---

## 1. 快速启动（Quickstart）

在源码仓库 `src/` 目录下执行对应平台的一键脚本：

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

脚本将依次完成以下 6 个步骤：
1. 检查本机 Docker 守护进程与 Node.js (>= 20) 工具链。
2. 如缺失 `.env`，自动由 `.env.example` 复制初始化开发环境配置。
3. 启动 PostgreSQL 16 容器（`127.0.0.1:5433/eval_platform`）并等待 `pg_isready` 就绪。
4. 执行 `npm run db:migrate` 应用全量顺序迁移。
5. 执行 `npm run db:seed` 初始化演示模型厂商、单价表及默认评测集。
6. 清理冲突构建产物后启动 `npm run dev:all`（含 Fixture 网关 `:18787`、Worker 队列与 Web 控制台 `:3000`）。

启动完成后，浏览器访问：
- **评测控制台**：`http://127.0.0.1:3000`
- **交互式 API 文档**：`http://127.0.0.1:3000/api-docs`（或点击页面右上角「API 文档」入口）

---

## 2. 解锁写权限与管理员权限（Key 解锁）

平台所有读接口（`GET`）默认放行，所有写接口（`POST` / `PUT` / `PATCH` / `DELETE`）均受 `middleware.ts` 恒定时间双 Key 鉴权保护（fail-closed，未解锁状态发起变更操作会返回 `401`）。

### 2.1 角色权限分级

| 环境变量 | 映射角色 | 适用人群与权限范围 |
|---|---|---|
| `PLATFORM_API_KEY` | `ROLE-A` | 研发工程师：可创建数据集、配置 Target、发起与取消评测、提交人工盲评、使用 AI 合成与 APO 优化、提名基线 |
| `PLATFORM_ADMIN_KEY` | `ROLE-B` | 管理员：包含 `ROLE-A` 全部写权限，并额外拥有**基线确认 / 驳回裁定**与系统级管理权限 |

> 本地开发环境可在 `src/.env` 中查看或修改这两项 Key 值。

### 2.2 控制台操作步骤

1. 在任意页面右上角顶栏（移动端位于左侧抽屉底部）找到「未解锁」输入框。
2. 填入 `PLATFORM_API_KEY`（`ROLE-A`）或 `PLATFORM_ADMIN_KEY`（`ROLE-B`），点击右侧 **解锁** 按钮。
3. 后端验证通过后自动签发 12 小时有效的 `HttpOnly` + `SameSite=Lax` 签名会话 Cookie，顶部状态条切换为绿色 **已解锁 · ROLE-A** 或 **已解锁 · ROLE-B**。
4. 如需降权或退出登录，点击 **锁定** 按钮即可吊销会话 Cookie。

> CLI / 自动化脚本调用写接口时，可在请求头附加 `x-api-key: <KEY>`，无需 Cookie。

---

## 3. 创建与导入评测数据集（`/datasets` · PG-05）

所有数据集版本在数据库层面受不可变触发器约束：已发布版本只读冻结，新增或修正题目只能追加创建新版本（`v1`, `v2`, ...）。

### 3.1 方式一：AI 自动合成测试题目

1. 确保已完成 **Key 解锁**，且 `.env` 中已配置大模型凭据（如 `SCNET_BASE_URL` / `SCNET_API_KEY` / `SCNET_MODEL_ID`）或平台存在活跃模型厂商。
2. 进入左侧导航 **资产 > 评测集**，点击右上角 **AI 合成题目**。
3. 在弹窗内粘贴行业背景、技术文档或岗位 JD，选择目标生成条数（`3` / `5` / `10` / `15` / `20`），点击生成。
4. 系统强制模型返回结构化用例并统计真实输入/输出 Token 消耗；生成完成后可点击 **一键填入上传区** 直接转入版本导入流程，或下载标准 `.jsonl` 文件留档。

### 3.2 方式二：文件导入或文本粘贴生成新版本

标准 JSONL 每行代表一条独立评测样本，示例结构：

```json
{"case_key":"rag-001","input":{"query":"退换货运费谁承担？"},"reference":{"golden_answer":"非质量问题退货由买家承担运费"},"retrieval":{"relevant":["doc_policy_03"]}}
```

操作步骤：
1. 如尚未建集，先在列表上方或已有空白处创建「目标评测集」容器，或在下拉框中选择已有评测集（如演示种子集 `RAG 基准集（演示用最小集）`）。
2. 在页面下方 **导入评测集** 卡片中选择 `.jsonl` / `.csv` 文件，或在「文件内容（可直接粘贴）」区域粘贴 JSONL 文本。
3. 点击 **校验**，由服务端解析器返回合规条数与精确错误行号；校验通过（`failedCount = 0`）后点击 **生成新版本** 完成落库。

---

## 4. 发起并发跑批与 Agent Trace 过程观测（`/runs/new` · PG-02）

### 4.1 跑批前置配置

1. **模型与单价（`/settings`）**：确认至少存在一个活跃厂商（本地可直接使用种子自带的 `local-fixture` `:18787`，真实模型需在 `.env` 配好 `PROVIDER_KEY_SECRET` 后保存厂商 API Key 与 `model_prices` 单价，平台成本核算以 `model_prices` 为唯一事实源）。
2. **待测目标（`/targets`）**：创建 **T1（平台内置模型 + Prompt 模板）** 目标；如需评测多步 Agent 或外部微服务，选择 **T2（外部 HTTP Endpoint）** 并在 `responseMapping` JSON 中映射轨迹字段（默认 `"trace": "trace"`）。

### 4.2 四步发起并发跑批

进入 **运行 > 发起评测**（`/runs/new`），按向导顺序完成配置：

1. **步骤 1 · 选评测集**：选定评测集及不可变版本号。
2. **步骤 2 · 选待测目标**：选定 Target 及对应版本。
3. **步骤 3 · 配算子与权重**：
   - **规则算子**：可添加检索算子（`recall_at_k` / `mrr` / `ndcg_at_k`）、确定性校验算子（`json_schema` / `regex` / `numeric_fidelity`）以及过程路径算子（`tool_sequence_match`，配置预期工具序列 `expectedTools` 如 `["search", "calculate"]`）。
   - **LLM 裁判算子**：可追加大模型打分算子并分配聚合权重与通过阈值。
4. **步骤 4 · 确认并发并启动**：设置批处理 **并发数**（单机默认 `4`，受 `WORKER_CONCURRENCY` 与厂商限流信号量 `p-limit` 双重约束），点击启动评测。

> **过程轨迹说明**：当配置了 `tool_sequence_match` 且实际样本未返回 `trace` 字段时，该算子返回 `score: null` 且不计入总分分母（避免虚假稀释总分）；若样本仅配置该算子且无轨迹，Case 将标记为 `SKIPPED`。

### 4.3 运行监控与 Trace 时间轴观测

启动后页面跳转至运行详情（`/runs/[runId]` · PG-03）：
- 通过 SSE（`snapshot_only` 协议）实时刷新进度条、P50/P95 延迟、Token 累计、分列「待测成本」与「裁判成本」。
- 表格末尾 **轨迹** 列展示执行路径状态指示器；点击任意行打开 **PG-04 诊断抽屉**，可在 `TraceTimeline` 纯 SVG 时间轴中逐节点检查 Thought 思考、Tool Call 工具入参/耗时及最终 Final 节点。
- 运行中如发现配置失误，可点击 **取消评测** 触发协作式边界中止（终态 `CANCELLED`）。

---

## 5. 人工盲评与 Cohen's Kappa 一致性校准（PG-03 & PG-04）

为确保自动评分器（特别是 LLM-as-a-Judge）与人类专家判定对齐，可在运行时或终态后随时开展人工盲评：

1. 进入 `/runs/[runId]` 明细表，在目标行 **人工盲评** 列点击 **通过**（`good`）或 **不通过**（`bad`），也可在打开 PG-04 详情抽屉后进行标注。
2. **只增不改审计保障**：受底层数据库约束保护，每次打标都会向 `case_human_labels` 表追加一条不可变记录；若对同一样本改判，校准统计只提取该样本在当前 Run 下的最新一条记录。
3. **Kappa 实时计算**：每次提交后顶部 **Kappa 一致性** 指标卡自动刷新（基于 `GET /api/runs/{runId}/calibration`，以 `score >= 0.6` 作为机评正类，对比人工 `good`/`bad` 计算二分类 Cohen's Kappa）：
   - 当无有效配对样本时，状态为 `INSUFFICIENT_DATA`，指标卡显示 `—`。
   - 当全部标注均为同一边或机评完全一致导致期望一致率分母 `1 - Pe == 0` 时，状态为 `ZERO_VARIANCE`，指标卡显示 `—` 并通过 Tooltip 提示零方差状态（绝不输出 `NaN` 或虚构数值）。

---

## 6. 对比退化样本与 APO 自动优化 Prompt 闭环（`/runs/compare` · PG-08）

当变更 Prompt 或切换模型导致部分题退化时，可使用自动 Prompt 优化（APO）完成「定位退化 -> 自动归因改写 -> 复制升级再回归」的闭环：

1. **发起对比**：进入 **运行 > 评测运行台**（`/runs`），在列表中勾选恰好 **2 条基于同一数据集版本**的评测记录（先勾选的作为 `[BASE]` 基线，后勾选的作为 `[CAND]` 当前候选），点击顶部 **对比所选** 进入 `/runs/compare`。
2. **定位退化样本**：
   - 在汇总对比与算子对比表/雷达图确认总体指标升降；
   - 在逐条对比列表中筛选或定位状态标注为 **`REGRESSED`**（相对基线退化）的样本行。
3. **一键优化 Prompt**：
   - 方式 A：在逐条对比表格该行操作列直接点击 **一键优化** 按钮。
   - 方式 B：点击 **查看 Diff** 打开 PG-04 双栏对比抽屉，核查逐行差异后点击底部的 **一键优化 Prompt**。
   - **T2 目标兜底**：若当前待测目标为外部 T2 HTTP 服务、平台库中无内置 Prompt 模板，弹窗将提示并开放文本区，允许手动粘贴原系统 Prompt 后继续优化。
4. **审阅与闭环回归**：
   - 系统调用服务端 `.env` 配置的强模型分析「输入 / 基线回答 / 退化输出 / 标准参考答案」，返回结构化退化原因诊断、改写后的新 Prompt 以及精确的输入/输出 Token 消耗。
   - 弹窗内左侧只读展示原始 Prompt，右侧高亮展示优化后新 Prompt；审阅无误后点击 **复制新 Prompt**，前往 **资产 > 待测目标**（`/targets`）新建一个不可变版本，重新发起评测并再次对比确认退化消失。
   - 确认新版本全面达标后，可由研发（`ROLE-A`）发起基线提名，并由管理员（`ROLE-B`）在 **管理配置 > 基线管理** 中完成最终批准。
