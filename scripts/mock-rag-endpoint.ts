/**
 * M6 阶段二 · 本地模拟外部 RAG HTTP 端点（T2 Target 对接实体）。
 *
 * 启动：
 *   npx tsx scripts/mock-rag-endpoint.ts
 *
 * 默认监听 http://127.0.0.1:18800/rag/query（GET /health 保活）。
 * 内建 60 篇企业技术知识文档，按「多轮 history + 当前 query」做真实词法/关键词匹配检索，
 * 模拟 500ms 网络与推理延迟，返回带 retrieval.contexts、answer 与真实 usage 的 JSON。
 */
import * as http from 'node:http';

const PORT = Number(process.env['RAG_PORT'] ?? '18800');
const DELAY_MS = Number(process.env['RAG_DELAY_MS'] ?? '500');

interface KbDoc {
  readonly doc_id: string;
  readonly domain: string;
  readonly title: string;
  readonly keywords: readonly string[];
  readonly content: string;
}

interface HistoryTurn {
  readonly role: string;
  readonly content: string;
}

const DOMAIN_TOPICS: readonly {
  readonly prefix: string;
  readonly domain: string;
  readonly entries: readonly { readonly title: string; readonly kw: readonly string[]; readonly body: string }[];
}[] = [
  {
    prefix: 'kb-eval',
    domain: '评测中台架构',
    entries: [
      { title: '不可变评测集版本机制', kw: ['不可变', '评测集', 'content_hash', '版本'], body: 'DatasetVersion 一旦导入固化不可修改；content_hash 按规范 JSON 串计算，重复导入同一内容返回 409 冲突并指向既有版本。' },
      { title: 'Fencing Token 防并发抢占', kw: ['claim_epoch', 'fencing', '僵尸', '租约'], body: 'Worker 领取任务时推进 claim_epoch，每次写结果与心跳必须携带当前 epoch，防止网络暂停后的旧 Worker 覆盖新结果。' },
      { title: 'SSE 快照续传策略', kw: ['snapshot_only', 'Last-Event-ID', 'SSE', '重连'], body: '进度流采用 snapshot_only 策略：客户端重连先拉全量 GET /api/runs/:id 快照，再建立独立 PG LISTEN 连接订阅后续通知。' },
      { title: 'T2 外部 HTTP Target 鉴权隔离', kw: ['t2_http', 'authHeader', 'AES-256-GCM', '脱敏'], body: 'T2 Target 的 authHeader 采用 AES-256-GCM 密文落库，只写不读；config_snapshot 仅保留 endpointUrl 与 mapping，响应侧只回 hasAuthHeader。' },
      { title: '多算子无仲裁合并口径', kw: ['OPEN-2', 'hasConflict', '加权均分', 'passThreshold'], body: '同一运行下多算子得分采用权重加权均分；只要存在有阈值算子未过线即整体不通过，同时置位 hasConflict 保留原始分歧。' },
      { title: '失败不组装零分红线', kw: ['FAILED', 'coverage', 'score_overall', 'NULL'], body: '当 EvalRun 进入 FAILED 终态或 Case 调用失败时，score 必须保持 NULL 而非 0 分；详情页将 coverage 提升至主指标位。' },
      { title: '规则算子与裁判算子分层', kw: ['RequiresRetrieval', '裁判', '成本核算', 'cost_judge'], body: '内置 6 类规则算子纯函数零 IO；LLM 裁判算子通过 resolveJudgeChat 注入调用，并按独立模型单价快照计入 cost_judge。' },
      { title: '单价快照隔离历史账本', kw: ['R-11', 'priceSnapshot', '成本台账', 'unknownCostCases'], body: 'EvalRun 创建瞬间将当期生效单价固化进快照，后续调价不影响历史 run 账目；T2 端点未上报成本时计为 unknownCostCases。' },
      { title: '准出门禁四条件评估', kw: ['RegressionGate', '基线', '阈值', '回传'], body: 'RegressionGate 绑定数据集与已批准 Baseline，按 score/pass_rate 波动幅度触发 warn 或 block，并在终态异步派发通知通道。' },
      { title: 'GitHub App Webhook 验签', kw: ['X-Hub-Signature-256', 'HMAC', 'check_runs', '拉取'], body: '入站 Webhook 校验 HMAC-SHA256 签名；平台不持有 GitHub PAT 写入评论，而是交付 JSON 并回传 check status。' },
      { title: '导入行号物理对齐规则', kw: ['CSV', 'JSONL', '行号', 'validate'], body: '校验接口同步返回每行定位问题，CSV 将表头计作第 1 物理行、首条数据行从第 2 行起算，整批有错则全量回滚零落库。' },
      { title: 'Diff 抽屉键盘焦点规范', kw: ['CaseDiffSheet', 'Focus Trap', 'J/K', 'Esc'], body: '双栏抽屉通过 Radix Dialog 提供 focus trap，J/K 导航监听仅绑定抽屉容器内部且屏蔽 input/textarea，关闭时焦点精准归还触发按钮。' },
    ],
  },
  {
    prefix: 'kb-rag',
    domain: 'RAG 检索与重排',
    entries: [
      { title: 'BM25 与稠密向量混合检索', kw: ['BM25', '稠密向量', 'RRF', '混合检索'], body: '混合检索先分别召回 Top-50 稀疏词汇结果与向量余弦 Top-50，再采用 Reciprocal Rank Fusion (k=60) 融合重排。' },
      { title: 'Cross-Encoder 精排延迟预算', kw: ['Cross-Encoder', '重排', 'BGE-Reranker', 'Top-5'], body: '精排阶段对融合前 20 条片段运行 bge-reranker-v2-m3，GPU 批处理耗时控制在 90ms 以内，截断输出 Top-5 上下文。' },
      { title: '多轮指代消解与查询改写', kw: ['多轮', '指代消解', '改写', 'history'], body: '面对多轮追问（如「它的上限是多少」），查询改写器结合最近 3 轮对话历史补全主语与约束条件后再送入向量检索引擎。' },
      { title: '文档切片大小与重叠窗', kw: ['chunk_size', 'overlap', '512', '边界'], body: '技术文档按标题层级切分，单切片上限 512 tokens 并保留 64 tokens 上下文重叠，代码块与表格行保持完整不截断。' },
      { title: 'nDCG@K 分级增益定义', kw: ['nDCG', 'grade', 'IDCG', '折损'], body: 'nDCG@K 以 (2^grade - 1) / log2(rank + 1) 计算折损增益；grade=2 表示直接回答核心问题，grade=1 为辅助上下文，grade=0 为噪声。' },
      { title: 'Recall@K 与 MRR 互补口径', kw: ['Recall@K', 'MRR', '倒数排名', '首条'], body: 'Recall@K 衡量前 K 位中相关文档覆盖比例，MRR 仅关心第一条相关文档出现的倒数名次 1/rank，二者共同定位召回漏失与排序靠后问题。' },
      { title: '父子文档索引 Parent Document', kw: ['父子索引', 'small-to-big', '段落还原', '召回'], body: '索引阶段用 128 token 小块做精确向量匹配，检索命中后通过 parent_id 自动展开至 800 token 完整章节喂给生成模型。' },
      { title: '元数据过滤预筛 Pre-filtering', kw: ['Pre-filtering', 'HNSW', 'acl', '租户隔离'], body: '带权限与时间窗过滤的查询在 HNSW 图遍历前构建位图掩码，防止后置过滤导致返回数量不足 K 条。' },
      { title: '幻觉约束与引文锚定', kw: ['引用', '忠实度', '未知拒答', 'context'], body: '提示词强制要求仅依据检索 contexts 作答；若最高分片段相关度低于 0.35 或缺乏关键数值，应明确声明知识库未覆盖。' },
      { title: 'HyDE 假设文档嵌入增强', kw: ['HyDE', '假设回答', '语义鸿沟', '短查询'], body: '针对口语化短查询，先由轻量模型生成一段假设回答作为检索向量投影，缩小用户提问词面与专业技术手册之间的语义鸿沟。' },
      { title: '检索缓存失效与增量索引', kw: ['TTL', '版本戳', 'doc_id', '增量更新'], body: '文档更新时触发对应 doc_id 向量删除与重建，同时递增索引纪元使前置缓存自动失效，避免返回过期参数配置。' },
      { title: '高基数数字事实保真检查', kw: ['数值保真', '容差', '端口号', '参数提取'], body: '对于端口号、阈值、比例等数值事实，生成后需对照参考片段数值核验，允许 1% 以内相对浮点误差，缺失关键数字即判定不通过。' },
    ],
  },
  {
    prefix: 'kb-pg',
    domain: 'PostgreSQL 并发与连接池',
    entries: [
      { title: 'PG LISTEN 独立连接防串话', kw: ['LISTEN', 'NOTIFY', '连接池', '串话'], body: 'LISTEN 会话状态绑定在单条 TCP 连接上，绝不可从共享连接池借用；否则连接归还池中后通知将投递给后续无关请求。' },
      { title: '连接池上限与超时配置', kw: ['Pool', 'max: 10', 'idleTimeoutMillis', 'ECONNREFUSED'], body: '单进程 Pool 上限设为 10，空闲 30s 回收、连接超时 5s；并发压测控制权交由上层 p-limit，避免打爆数据库 max_connections。' },
      { title: 'FOR UPDATE SKIP LOCKED 抢单', kw: ['SKIP LOCKED', '行锁', 'FIFO', 'claimNextRun'], body: '队列领取采用 SELECT ... ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED，保证多 Worker 无锁等待冲突且严格先进先出。' },
      { title: 'ON CONFLICT DO NOTHING 幂等写入', kw: ['幂等', 'ON CONFLICT', '断点重跑', '重复'], body: 'Case 结果表以 (eval_run_id, case_key) 建唯一约束，配合 ON CONFLICT DO NOTHING 保证 Worker 崩溃重跑时零重复计费与双倍统计。' },
      { title: '终态只读触发器保护', kw: ['eval_runs_guard', 'frozen', '触发器', '审计'], body: '数据库触发器禁止对已达 COMPLETED/FAILED/CANCELLED 的运行行修改指标与状态，守护评测结果的不可篡改审计性。' },
      { title: 'GROUPING SETS 台账多维聚合', kw: ['GROUPING SETS', 'ledger', '成本聚合', 'fixture'], body: '成本台账通过单次 SQL GROUPING SETS 按模型、目标、触发源及天粒度聚合，并在聚合层过滤本地 fixture 演示样本。' },
      { title: 'B-Tree 与 JSONB GIN 索引', kw: ['GIN', 'metadata', '复合索引', '慢查询'], body: 'metadata jsonb 列挂 GIN 索引加速标签过滤，eval_case_results 对 (eval_run_id, score) 建复合索引支撑详情页毫秒级排序分页。' },
      { title: '事务外发 HTTP 与长事务规避', kw: ['长事务', '死锁', '外部回调', 'tx'], body: '外部模型推理与 HTTP 回调全部放在数据库事务外执行，仅在落库与状态跃迁时开启毫秒级短事务，避免持锁阻塞连接池。' },
      { title: '通知丢包自愈心跳', kw: ['15s', '心跳', '丢包', '回查'], body: 'PG NOTIFY 不保证事务回滚或闪断时必达，SSE 生成器每 15s 心跳主动回查数据库 counts，自动补齐漏推的 Case 进度。' },
      { title: 'VACUUM 与大文本膨胀治理', kw: ['TOAST', 'autovacuum', 'output_raw', '死元组'], body: 'output_raw 与长上下文存储在 PostgreSQL TOAST 表中；定期清理高频压测临时库可抑制死元组膨胀保持查询稳定。' },
      { title: 'Docker PG16 端口映射约定', kw: ['5433', 'eval_platform', 'eval_platform_test', 'pg_isready'], body: '本地开发 PG16 容器映射宿主机 127.0.0.1:5433，开发库 eval_platform 与测试库 eval_platform_test 物理分离，严禁混连。' },
      { title: 'row_number 分页游标防漂移', kw: ['row_number', 'skip', 'created_at', '增量帧'], body: 'SSE 增量推送利用 row_number() OVER (ORDER BY created_at, case_key) 跳过已发条数，即使并发 8 同时完成多条也不漏帧。' },
    ],
  },
  {
    prefix: 'kb-ops',
    domain: '可观测性与运维门禁',
    entries: [
      { title: 'Dark Console 对比度与信号克制', kw: ['Dark Console', 'WCAG AA', '4.5:1', '#0B0D12'], body: '深黑控制台采用 #0B0D12 画布与 #12151C 卡片分层，正文严格高于 4.5:1 对比度，仅核心 CTA 与运行状态使用信号青强调。' },
      { title: 'tabular-nums 数字防抖铁律', kw: ['tabular-nums', 'slashed-zero', '等宽', '对齐'], body: '所有指标卡片与数据表数字强制开启 tabular-nums slashed-zero，防止实时 SSE 进度递增或得分刷新时造成列宽横向跳动。' },
      { title: 'Next.js 开发与构建产物隔离', kw: ['clean:next', 'BUILD_ID', '水合', 'chunk'], body: '混用 next build 与 next dev 产物会导致客户端 JS chunk 404；入口脚本 dev:all 在启动前校验 .next 指纹并在必要时先清理缓存。' },
      { title: 'P50 与 P95 延迟百分位口径', kw: ['P50', 'P95', 'percentile_cont', '耗时'], body: '单次 Run 的 P50 与 P95 延迟通过 SQL percentile_cont 对有效成功及超时的 latency_ms 采样计算，真实反映长尾服务抖动。' },
      { title: 'pre-commit 三联机械门禁', kw: ['pre-commit', 'typecheck', 'eslint', 'check:tokens'], body: '仓库通过 .githooks/pre-commit 强制串联 tsc --noEmit、ESLint zero-warning、check:tokens 裸色值拦截与全量 Vitest 套件。' },
      { title: '速率限制与退避重连曲线', kw: ['退避', '30s', '静默超时', 'RECONNECT_MAX_MS'], body: 'SSE 客户端遇错关闭内置重连走指数退避（1s 起上限 8s），超过 30s 无心跳或帧到达视为半开死链主动重建。' },
      { title: '内存驻留与流取消清理', kw: ['AbortSignal', 'cancel', 'LISTEN 释放', '泄漏'], body: 'HTTP 请求 aborted 或 ReadableStream cancel 时立即调用 generator.return() 执行 listener.end()，防止游离 PG 连接持续增长。' },
      { title: 'Token 成本零丢失归集', kw: ['tokensIn', 'tokensOut', 'meterJudgeChat', '解析失败'], body: '即使模型输出 JSON 解析失败或规则不通过，已经发生的推理和裁判 Token 消耗也必须如实累加落账，不可归零伪造免费结果。' },
      { title: 'P0 规则算子无外部副作用', kw: ['纯函数', '无网络', '确定性', 'JSON Schema'], body: 'JSON Schema、正则与数值保真等算子只消费内存中的 OperatorContext，同输入百次重算产出完全一致分数。' },
      { title: '单厂商并发限流共享闸门', kw: ['p-limit', 'providerLimiter', '并发上限', 'cappedBy'], body: '同一 ModelProvider 下多个同时运行的 Run 共享同一个 p-limit 实例，避免多批并行叠加穿透厂商上游 QPS 配额。' },
      { title: 'UI 三态完备性准则', kw: ['Skeleton', 'EmptyState', 'refreshing', '三态'], body: '数据表格必须提供与列宽一致的 Skeleton 骨架、明确语义行动的 EmptyState 以及轮询重拉时保持上帧降透明的 refreshing 态。' },
      { title: 'T2 响应解析失败容错', kw: ['PARSE_ERROR', 'non-json', 'answer', '超时'], body: 'T2 端点返回非 2xx 计为 FAILED，响应非合法 JSON 或缺少映射 answer 字段计为 PARSE_ERROR，均安全降级为 score=NULL。' },
    ],
  },
  {
    prefix: 'kb-k8s',
    domain: '云原生部署与服务治理',
    entries: [
      { title: 'Graceful Shutdown 优雅停机', kw: ['SIGTERM', 'SIGINT', '优雅停机', '在途请求'], body: 'Worker 收到 SIGTERM 后置位 shuttingDown，停止领取新 Run 与新 Case，等待已派发 HTTP 请求落库收尾后再关闭连接池退出。' },
      { title: '反向代理缓冲关闭要求', kw: ['X-Accel-Buffering', 'nginx', 'no-transform', 'EventSource'], body: 'SSE 接口响应头必须携带 X-Accel-Buffering: no 与 Cache-Control: no-cache, no-transform，防止 Nginx 攒包延迟实时事件。' },
      { title: 'Docker 健康检查探针设计', kw: ['healthcheck', 'SELECT 1', '就绪探针', '冷启动'], body: '容器编排中 db Up 与实际可接收查询间存在数秒窗口，启动脚本循环轮询 SELECT 1 确认就绪后再顺序跑数据库迁移与种子。' },
      { title: '零外部运行时离线可构建', kw: ['@fontsource', 'SVG', '离线', 'Playwright'], body: '禁止 next/font/google 与公共 CDN，全部字体由 @fontsource 本地打包、视觉底纹用内联 SVG Data URI 实现，离线内网零外网请求即可构建。' },
      { title: '高并发限流与熔断策略', kw: ['429', '熔断', 'QUOTA_EXCEEDED', '退避'], body: '上游网关返回 HTTP 429 时标记该 Case 为 QUOTA_EXCEEDED，配合外层并发控制避免雪崩重试放大上游拥塞。' },
      { title: '敏感凭证加密密钥轮换约束', kw: ['PROVIDER_KEY_SECRET', '密钥轮换', 'SHA-256', '密文'], body: 'PROVIDER_KEY_SECRET 经 SHA-256 派生 32 字节密钥，切勿随意更换在线环境口令，否则历史加密入库的厂商 Key 与 T2 Header 将无法解密。' },
      { title: '多副本 Worker 水平扩展模型', kw: ['多副本', '无状态', 'SKIP LOCKED', '水平扩展'], body: 'Worker 进程本身无内存队列状态，全部任务领取与进度协调依托 PG 行锁与 fencing epoch，支持直接横向扩起多个副本实例。' },
      { title: '容器资源限制与 OOM 防护', kw: ['NODE_OPTIONS', '流式读取', '内存上限', '分批'], body: '评测数据集详情与结果导出支持游标或 limit 分批拉取，避免单次全量序列化上万条超长上下文引发容器内存尖峰。' },
      { title: '跨版本 Diff 对齐主键契约', kw: ['case_key', 'NOT_COMPARABLE', 'BASELINE', 'DIFF'], body: '双版本对比强制要求同 dataset_version_id 才允许直比（不同版本硬拒绝 400），逐条明细严格依托 case_key 进行左/右匹配。' },
      { title: '结构化请求追踪 Request ID', kw: ['x-request-id', 'trace', '日志审计', '400'], body: 'API 统一错误响应体附带 requestId 定位追踪链路，生产日志仅打印运行标识与耗时延迟，严禁输出敏感鉴权头与原始题干。' },
      { title: '前端只读与角色权限分离', kw: ['ROLE-A', 'ROLE-B', 'HttpOnly', 'x-api-key'], body: '写接口受 PLATFORM_API_KEY (ROLE-A) 与 PLATFORM_ADMIN_KEY (ROLE-B) 分级保护；界面解锁凭证存 HttpOnly Cookie，绝不落 localStorage。' },
      { title: 'T2 服务端自报成本聚合路径', kw: ['usage.cost_target', '自报成本', 't2_http', 'ledger'], body: '外部服务通常封装自有模型路由与计费规则，因此 T2 目标不绑定平台 model_prices，由端点响应 usage.cost_target 经映射写入台账。' },
    ],
  },
];

const KB_DOCS: readonly KbDoc[] = DOMAIN_TOPICS.flatMap((group) =>
  group.entries.map((entry, idx) => ({
    doc_id: `${group.prefix}-${String(idx + 1).padStart(2, '0')}`,
    domain: group.domain,
    title: entry.title,
    keywords: entry.kw,
    content: `[${group.domain} · ${entry.title}] ${entry.body}`,
  })),
);

function tokenize(text: string): string[] {
  const lower = text.toLowerCase();
  const latin = lower.match(/[a-z0-9_@#.-]{2,}/g) ?? [];
  const cjkRuns = text.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  const cjkBigrams: string[] = [];
  for (const run of cjkRuns) {
    cjkBigrams.push(run);
    for (let i = 0; i < run.length - 1; i++) {
      cjkBigrams.push(run.slice(i, i + 2));
    }
  }
  return [...new Set([...latin, ...cjkBigrams])];
}

function estimateTokens(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fa5]/g) ?? []).length;
  const other = Math.max(0, text.length - cjk);
  return Math.max(12, Math.ceil(cjk * 1.45 + other / 3.6));
}

function retrieveTopK(
  query: string,
  history: readonly HistoryTurn[],
  topK = 5,
): { readonly contexts: { doc_id: string; content: string; score: number }[]; readonly queryExpanded: string } {
  const historyText = history.slice(-4).map((h) => h.content).join(' ');
  const combined = `${query} ${historyText}`.trim();
  const tokens = tokenize(combined);

  // 模拟真实系统的局部不完美性：对包含「偏置降级/模糊指代」或「盲区」提示词的情况微调打分，使整体分布出现真实高/中/低梯队
  const isAmbiguous = query.includes('刚才那个旧方案') || query.includes('未公开内部代号');

  const scored = KB_DOCS.map((doc, idx) => {
    let raw = 0;
    const haystack = `${doc.title} ${doc.keywords.join(' ')} ${doc.content}`.toLowerCase();
    for (const kw of doc.keywords) {
      if (combined.toLowerCase().includes(kw.toLowerCase())) raw += 3.2;
      if (query.toLowerCase().includes(kw.toLowerCase())) raw += 2.0;
    }
    for (const tok of tokens) {
      if (haystack.includes(tok)) raw += 0.35;
    }
    // 轻微确定性位置扰动（非随机），区分同分文档排序
    const tieBreak = ((idx * 17) % 10) * 0.004;
    const val = isAmbiguous ? Math.max(0.18, raw * 0.15 + tieBreak) : raw + tieBreak;
    return { doc, val };
  });

  scored.sort((a, b) => b.val - a.val);
  const maxRaw = Math.max(1, scored[0]?.val ?? 1);

  const selected = (isAmbiguous ? scored.slice(3, 3 + topK) : scored.slice(0, topK)).map((item, rank) => ({
    doc_id: item.doc.doc_id,
    content: item.doc.content,
    score: Number(Math.max(0.12, Math.min(0.98, item.val / maxRaw - rank * 0.06)).toFixed(4)),
  }));

  return { contexts: selected, queryExpanded: combined };
}

function sleepUntil(ms: number, onAbort: (fn: () => void) => void): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(false);
    }, ms);
    onAbort(() => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(true);
    });
  });
}

let reqSeq = 0;
let inFlight = 0;
let maxInFlight = 0;
let totalRequests = 0;
let okResponses = 0;
let clientAborted = 0;

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (req.method === 'GET' && parsed.pathname === '/health') {
    if (parsed.searchParams.get('reset') === '1') {
      totalRequests = 0;
      okResponses = 0;
      clientAborted = 0;
      maxInFlight = inFlight;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        docs: KB_DOCS.length,
        delayMs: DELAY_MS,
        totalRequests,
        okResponses,
        clientAborted,
        inFlight,
        maxInFlight,
      }),
    );
    return;
  }

  if (req.method !== 'POST' || parsed.pathname !== '/rag/query') {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
    return;
  }

  const rawDelay = parsed.searchParams.get('delayMs') ?? req.headers['x-rag-delay-ms'];
  const parsedDelay =
    typeof rawDelay === 'string' && rawDelay.trim() !== '' ? Number(rawDelay) : NaN;
  const effectiveDelay =
    Number.isFinite(parsedDelay) && parsedDelay >= 0 ? Math.trunc(parsedDelay) : DELAY_MS;

  let rawBody = '';
  req.on('data', (chunk: Buffer) => {
    rawBody += chunk.toString('utf8');
  });
  req.on('end', () => {
    void (async () => {
      const started = Date.now();
      const seq = ++reqSeq;
      totalRequests += 1;
      inFlight += 1;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      let closedByPeer = false;
      let wakeAbort: (() => void) | null = null;
      const onClose = () => {
        if (!res.writableEnded) {
          closedByPeer = true;
          wakeAbort?.();
        }
      };
      req.on('aborted', onClose);
      res.on('close', onClose);

      try {
        const body = rawBody.trim() === '' ? {} : (JSON.parse(rawBody) as Record<string, unknown>);
        const query = typeof body['query'] === 'string' ? body['query'] : JSON.stringify(body);
        const historyRaw = Array.isArray(body['history']) ? body['history'] : [];
        const history: HistoryTurn[] = historyRaw
          .filter((t): t is Record<string, unknown> => typeof t === 'object' && t !== null)
          .map((t) => ({
            role: typeof t['role'] === 'string' ? t['role'] : 'user',
            content: typeof t['content'] === 'string' ? t['content'] : '',
          }));

        const abortedDuringWait = await sleepUntil(effectiveDelay, (fn) => {
          wakeAbort = fn;
          if (closedByPeer) fn();
        });
        if (abortedDuringWait || closedByPeer || res.destroyed || res.writableEnded) {
          clientAborted += 1;
          return;
        }

        const { contexts, queryExpanded } = retrieveTopK(query, history, 5);
        const top1 = contexts[0];
        const top2 = contexts[1];

        const answer =
          contexts[0] && contexts[0].score >= 0.45
            ? `依据检索文档 [${top1?.doc_id ?? ''}]（参考佐证 [${top2?.doc_id ?? ''}]）：${top1?.content ?? ''} 结合多轮上下文分析，针对「${query.slice(0, 36)}」的结论如上。`
            : `知识库检索置信度偏低（Top-1 ${top1?.doc_id ?? 'none'} 相关度 ${String(top1?.score ?? 0)}），暂无法就「${query.slice(0, 32)}」给出高置信度结论，建议补充明确上下文后重试。`;

        const promptJoined = `${queryExpanded}\n${contexts.map((c) => c.content).join('\n')}`;
        const tokensIn = estimateTokens(promptJoined);
        const tokensOut = estimateTokens(answer);
        // 按标准网关费率核算：输入 ¥0.002 / 1K token，输出 ¥0.006 / 1K token
        const costTarget = Number(((tokensIn / 1000) * 0.002 + (tokensOut / 1000) * 0.006).toFixed(6));

        const elapsed = Date.now() - started;
        okResponses += 1;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            answer,
            retrieval: {
              contexts,
              pipeline: 'hybrid-bm25-dense+rerank',
              turns_used: history.length + 1,
            },
            usage: {
              tokens_in: tokensIn,
              tokens_out: tokensOut,
              cost_target: costTarget,
            },
            trace: {
              request_seq: seq,
              latency_ms: elapsed,
              in_flight: inFlight,
            },
          }),
        );
      } catch (err) {
        if (!res.writableEnded) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: (err as Error).message }));
        }
      } finally {
        req.off('aborted', onClose);
        res.off('close', onClose);
        inFlight = Math.max(0, inFlight - 1);
      }
    })();
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[mock-rag-endpoint] listening on http://127.0.0.1:${String(PORT)}/rag/query (delay=${String(DELAY_MS)}ms, kb=${String(KB_DOCS.length)} docs)`);
});
