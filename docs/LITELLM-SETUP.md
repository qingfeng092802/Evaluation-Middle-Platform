# LiteLLM Sidecar 容器接入与真模型配置指引

本指引说明如何在评测中台接入真实大模型网关（或通过 LiteLLM Proxy 容器统一路由限流），完成厂商密钥加密落库、模型单价配置与首轮 T1 评测。

> **架构红线（`TS-2`）**
> 1. **成本唯一事实源为我方 `model_prices` 表**：所有成本只按 `tokens_in / tokens_out × model_prices 单价` 计算，绝不采信 LiteLLM 返回的费用字段。
> 2. **重试仅由我方 `lib/gateway/index.ts` 控制**：生成出的 `config.generated.yaml` 强制 `num_retries: 0`，避免双端重试叠加。
> 3. **Key 零明文落盘与零回显**：平台侧使用 `PROVIDER_KEY_SECRET` 以 AES-256-GCM 加密存库；容器侧通过独立 `.env`（`tools/litellm/gateway.env`）和 `os.environ/...` 注入，不进 Git。

---

## 一、前置准备（`.env` 必填变量）

复制 `.env.example` 为 `.env` 后，确认至少包含以下关键配置：

```dotenv
# 数据库与静态加密口令（≥32 位随机字符）
DATABASE_URL=postgres://eval:eval_local_dev_only@127.0.0.1:5433/eval_platform
PROVIDER_KEY_SECRET=<随机 32+ 字节密钥>

# 平台写接口双 Key 鉴权（阶段二上线：所有 POST/PATCH/PUT/DELETE 均强制校验）
PLATFORM_API_KEY=<随机研发 Key，映射 ROLE-A>
PLATFORM_ADMIN_KEY=<随机管理员 Key，映射 ROLE-B>
```

---

## 二、录入真实厂商与模型单价（UI 或 API 二选一）

只有 **已启用（`isActive = true`）且在 `model_prices` 中有报价** 的模型才会被写入 LiteLLM 路由表，避免出现「请求通了但成本恒为 0」的假象。

### 方式 A：通过管理台 UI 录入

1. 启动平台：`npm run dev:all`（PostgreSQL + Worker + Next dev）。
2. 访问 `http://127.0.0.1:3000/settings`。
3. 在顶部栏「未解锁」输入框中填入 `.env` 里的 `PLATFORM_API_KEY`（或 `PLATFORM_ADMIN_KEY`）点击 **解锁**（换取 `HttpOnly` 会话 Cookie）。
4. 在 **「模型网关」** Tab 下：
   - **新建厂商**：填写名称、`kind`（OpenAI 兼容接口选 `openai_compatible`）、`baseUrl`（例如 `https://api.deepseek.com` 或 `https://api.scnet.cn/api/llm`；注意不带末尾 `/v1/chat/completions`，由网关客户端自动拼 `/v1/chat/completions`）、真实 `apiKey`、并发上限，确认启用。
   - **新增模型单价**：选中上述厂商，录入 `modelId`（如 `deepseek-chat`）、展示名、输入/输出每 1K tokens 单价及币种（`CNY` / `USD`）。
5. 点击厂商行内的 **连通性测试** 确认 `/v1/models` 与 `/v1/chat/completions` 探针正常。

### 方式 B：通过平台 HTTP API 录入

所有写请求必须携带 `x-api-key: $PLATFORM_API_KEY`：

```bash
# 1. 创建厂商（记录返回的 provider id）
curl -X POST http://127.0.0.1:3000/api/providers \
  -H "Content-Type: application/json" \
  -H "x-api-key: $PLATFORM_API_KEY" \
  -d '{
    "name": "DeepSeek Official",
    "kind": "openai_compatible",
    "baseUrl": "https://api.deepseek.com",
    "apiKey": "sk-your-real-provider-key",
    "maxConcurrency": 4
  }'

# 2. 录入模型单价（替换 <PROVIDER_UUID>）
curl -X POST http://127.0.0.1:3000/api/prices \
  -H "Content-Type: application/json" \
  -H "x-api-key: $PLATFORM_API_KEY" \
  -d '{
    "modelProviderId": "<PROVIDER_UUID>",
    "modelId": "deepseek-chat",
    "displayName": "DeepSeek Chat",
    "inputPricePer1k": 0.002,
    "outputPricePer1k": 0.008,
    "currency": "CNY"
  }'

# 3. 探针校验连通性
curl -X POST http://127.0.0.1:3000/api/providers/<PROVIDER_UUID>/probe \
  -H "Content-Type: application/json" \
  -H "x-api-key: $PLATFORM_API_KEY" \
  -d '{"modelId": "deepseek-chat"}'
```

---

## 三、生成网关配置并启动 LiteLLM Sidecar 容器

> 若仅由 Worker 直连 OpenAI 兼容厂商（`LITELLM_BASE_URL` 留空），可跳过本节直接运行第四节脚本；如需多厂商统一限流/RPM/TPM 路由，按下面步骤拉起 sidecar。

1. **由数据库生成路由配置**：

   ```bash
   npm run gateway:config
   ```

   脚本读取 `model_providers` 与 `model_prices`，生成 `tools/litellm/config.generated.yaml`（已 `.gitignore`，只含 `os.environ/LITELLM_PROVIDER_KEY_<UUID>` 占位），并在终端打印需要注入的变量名，例如：

   ```text
   [gateway:config] 启用路由：1 家厂商 / 1 个模型
   [gateway:config] 需要注入：LITELLM_PROVIDER_KEY_45A63A3210034703A44CB16FCBA51162（厂商「...」）
   ```

2. **创建容器密钥文件** `tools/litellm/gateway.env`（已 `.gitignore`，绝不入库）：

   ```dotenv
   LITELLM_PROVIDER_KEY_45A63A3210034703A44CB16FCBA51162=sk-your-real-provider-key
   ```

3. **拉起 LiteLLM 容器**：

   ```bash
   docker compose --profile gateway up -d litellm
   ```

   容器仅暴露 `127.0.0.1:4000` 本机回环端口（见 `docker-compose.yml`）。可用以下命令确认就绪：

   ```bash
   curl http://127.0.0.1:4000/v1/models
   ```

4. **（可选）将平台评测请求改投 Sidecar**：

   在根 `.env` 中取消注释并重启 `npm run dev:all`：

   ```dotenv
   LITELLM_BASE_URL=http://127.0.0.1:4000
   ```

---

## 四、运行真实 T1 首跑脚本验证端到端闭环

在 `npm run dev:all` 就绪后，运行真实模型端到端脚本（脚本读取 `.env` 中的 `REAL_PROVIDER_*` 或 `SCNET_*`）：

```bash
npx tsx scripts/e2e-real-t1.ts
```

脚本将依次执行：`创建/更新 Provider` → `录入 model_prices 单价` → `连通性 Probe` → `创建 T1 Target` → `创建评测集与导入样本` → `发起 Run` → `轮询至终态 COMPLETED`，并在终端打印真实模型回答、`tokens_in` / `tokens_out` 以及由平台单价核算出的 `cost_target`。
