/**
 * M6 阶段二 · 50 题真实全链路跑批驱动脚本（RAG + 多轮对话 + T2 HTTP + SSE）。
 *
 * 前置：
 *  1. `npm run dev:all` 已启动在 http://127.0.0.1:3000
 *  2. `npx tsx scripts/mock-rag-endpoint.ts` 已启动在 http://127.0.0.1:18800
 *
 * 执行：
 *   npx tsx scripts/m6-rag-50-run.ts
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(join(HERE, '..', '.env'));
} catch {
  // 无 .env 时使用环境默认
}

const BASE = process.env['E2E_BASE'] ?? 'http://127.0.0.1:3000';
const RAG_ENDPOINT = process.env['RAG_URL'] ?? 'http://127.0.0.1:18800/rag/query';
const RAG_HEALTH = process.env['RAG_HEALTH_URL'] ?? 'http://127.0.0.1:18800/health';
const API_KEY = (process.env['PLATFORM_API_KEY'] ?? '').trim();

interface CaseSeed {
  readonly case_key: string;
  readonly domain: string;
  readonly query: string;
  readonly history: readonly { role: string; content: string }[];
  readonly golden_answer: string;
  readonly relevant: readonly { doc_id: string; grade: number }[];
  readonly turns: number;
}

const SEEDS: readonly CaseSeed[] = [
  // ---- 域 1：评测中台架构（10 题）----
  {
    case_key: 'm6-eval-01',
    domain: 'eval',
    query: '那它计算 content_hash 重复导入时接口返回什么状态码？',
    history: [
      { role: 'user', content: '我想了解一下不可变评测集版本机制。' },
      { role: 'assistant', content: 'DatasetVersion 一经导入不可修改，内部会计算规范 JSON 的 content_hash。' },
    ],
    golden_answer: '返回 409 冲突并指向既有版本号，保障不可变评测集幂等。',
    relevant: [{ doc_id: 'kb-eval-01', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-eval-02',
    domain: 'eval',
    query: '发生网络暂停后旧 Worker 会不会把新结果覆盖掉？靠什么字段防抢占？',
    history: [
      { role: 'user', content: '分布式抢单如果遇到 GC 卡顿引发僵尸回收怎么办？' },
      { role: 'assistant', content: 'Worker 领取运行任务时会推进单调递增的租约字段。' },
    ],
    golden_answer: '不会，靠 claim_epoch Fencing Token 在写结果和续约时校验当前纪元防抢占。',
    relevant: [{ doc_id: 'kb-eval-02', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-eval-03',
    domain: 'eval',
    query: '客户端断线重连第一步拉什么，为什么不直接按 Last-Event-ID 回放？',
    history: [
      { role: 'user', content: '我们在做实时跑批详情页 SSE 推送。' },
      { role: 'assistant', content: '协议约定采用 snapshot_only 模式维护实时进度一致性。' },
      { role: 'user', content: '断流重连时的恢复顺序怎么保障不双倍计数？' },
    ],
    golden_answer: '采用 snapshot_only，先拉全量 GET /api/runs/:id 快照再重建独立 PG LISTEN 订阅，不做事件回放。',
    relevant: [{ doc_id: 'kb-eval-03', grade: 2 }, { doc_id: 'kb-pg-01', grade: 1 }],
    turns: 3,
  },
  {
    case_key: 'm6-eval-04',
    domain: 'eval',
    query: 'T2 外部 HTTP Target 的 authHeader 怎么加密落库？快照里能看到吗？',
    history: [
      { role: 'user', content: '准备接入外部部署的 RAG 接口作为 t2_http 目标。' },
    ],
    golden_answer: '使用 AES-256-GCM 密文落库、只写不读，config_snapshot 脱敏仅留 hasAuthHeader 标记。',
    relevant: [{ doc_id: 'kb-eval-04', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-eval-05',
    domain: 'eval',
    query: '如果规则算子和裁判算子打分矛盾，系统会怎么做仲裁或合并？',
    history: [
      { role: 'user', content: '我们在同一次 Run 挂了正则算子和 LLM 裁判。' },
      { role: 'assistant', content: '两条算子各自独立打分后进入 OPEN-2 合成步骤。' },
    ],
    golden_answer: '不做仲裁、采用权重加权均分并用 AND 判 passed，同时置位 hasConflict 保留原始分歧。',
    relevant: [{ doc_id: 'kb-eval-05', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-eval-06',
    domain: 'eval',
    query: '运行整体失败（FAILED）时 score_overall 为何不能填 0？PG-03 主位指标显示什么？',
    history: [
      { role: 'user', content: '网关超时导致运行直接判 FAILED。' },
    ],
    golden_answer: '失败绝不组装成 0 分而保持 NULL，详情页把 coverage 提到主位展示执行覆盖情况。',
    relevant: [{ doc_id: 'kb-eval-06', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-eval-07',
    domain: 'eval',
    query: '裁判模型自身产生 Token 费用会算进目标成本还是单列？',
    history: [
      { role: 'user', content: '启用裁判算子跑 50 题后账本怎么拆？' },
      { role: 'assistant', content: '目标侧与裁判侧使用不同调用链计量。' },
    ],
    golden_answer: '裁判模型通过 resolveJudgeChat 注入，按自身模型单价快照独立计入 cost_judge。',
    relevant: [{ doc_id: 'kb-eval-07', grade: 2 }, { doc_id: 'kb-eval-08', grade: 1 }],
    turns: 2,
  },
  {
    case_key: 'm6-eval-08',
    domain: 'eval',
    query: '昨天我调高了模型单价，之前跑完的 EvalRun 成本会跟着变吗？T2 没报成本怎么记？',
    history: [
      { role: 'user', content: '关于 R-11 单价快照与成本台账。' },
    ],
    golden_answer: '历史 Run 读取建 run 时的 priceSnapshot 不变；T2 未上报成本计入 unknownCostCases。',
    relevant: [{ doc_id: 'kb-eval-08', grade: 2 }, { doc_id: 'kb-k8s-12', grade: 1 }],
    turns: 2,
  },
  {
    case_key: 'm6-eval-09',
    domain: 'eval',
    query: '刚才那个旧方案里的打分仲裁器是哪一年废弃的？',
    history: [
      { role: 'user', content: '我想问之前讨论过的一个临时草稿设计。' },
    ],
    golden_answer: '系统采用 OPEN-2 无仲裁口径，具体历史草稿缺乏对应检索文档支持。',
    relevant: [{ doc_id: 'kb-eval-05', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-eval-10',
    domain: 'eval',
    query: 'CSV 导入第 47 条数据格式出错时校验报告报错在第几行？',
    history: [
      { role: 'user', content: '对比 CSV 和 JSONL 的导入校验行为。' },
      { role: 'assistant', content: '两种格式均做整批事务级预检，有错一行都不落库。' },
    ],
    golden_answer: 'CSV 把表头计入第 1 物理行，第 47 条数据报第 48 行，JSONL 报第 47 行。',
    relevant: [{ doc_id: 'kb-eval-11', grade: 2 }],
    turns: 2,
  },

  // ---- 域 2：RAG 检索与重排（10 题）----
  {
    case_key: 'm6-rag-01',
    domain: 'rag',
    query: '混合检索里稀疏 BM25 与稠密向量各自取多少条再用什么算法融合？',
    history: [
      { role: 'user', content: '设计企业知识库召回流水线。' },
    ],
    golden_answer: '各召回 Top-50 后用 Reciprocal Rank Fusion (RRF, k=60) 融合重排。',
    relevant: [{ doc_id: 'kb-rag-01', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-rag-02',
    domain: 'rag',
    query: 'BGE-Reranker 精排阶段只对多少条候选重排？延迟要求在多少毫秒内？',
    history: [
      { role: 'user', content: 'RRF 融合排好后直接送精排吗？' },
      { role: 'assistant', content: '是的，使用 Cross-Encoder bge-reranker-v2-m3 做二次精排。' },
    ],
    golden_answer: '对前 20 条融合片段精排，GPU 批处理延迟控制在 90ms 以内输出 Top-5。',
    relevant: [{ doc_id: 'kb-rag-02', grade: 2 }, { doc_id: 'kb-rag-01', grade: 1 }],
    turns: 2,
  },
  {
    case_key: 'm6-rag-03',
    domain: 'rag',
    query: '用户问「它的延迟呢」，检索改写器会参考几轮对话历史？',
    history: [
      { role: 'user', content: '系统目前用了混合检索加 Cross-Encoder 精排。' },
      { role: 'assistant', content: '收到，我们已经配置了多轮指代消解模块。' },
    ],
    golden_answer: '查询改写器结合最近 3 轮对话 history 补全主语与约束条件再检索向量库。',
    relevant: [{ doc_id: 'kb-rag-03', grade: 2 }, { doc_id: 'kb-rag-02', grade: 1 }],
    turns: 3,
  },
  {
    case_key: 'm6-rag-04',
    domain: 'rag',
    query: '技术手册切片的 chunk_size 和 overlap 分别是多少 token？怎么处理代码块？',
    history: [
      { role: 'user', content: '构建索引前要配置文本分块器。' },
    ],
    golden_answer: '按标题切分上限 512 tokens，保留 64 tokens 重叠，代码块与表格行保持完整不截断。',
    relevant: [{ doc_id: 'kb-rag-04', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-rag-05',
    domain: 'rag',
    query: 'nDCG@K 计算 DCG 时分子怎么用 grade，grade=0 代表什么？',
    history: [
      { role: 'user', content: '我们需要用分级相关性评价排序质量。' },
      { role: 'assistant', content: '平台支持 Recall@K、MRR 与 nDCG@K 三个检索算子。' },
    ],
    golden_answer: '使用 (2^grade - 1)/log2(rank+1) 计算折损增益，grade=0 表示已召回但与答案无关的噪声。',
    relevant: [{ doc_id: 'kb-rag-05', grade: 2 }, { doc_id: 'kb-rag-06', grade: 1 }],
    turns: 2,
  },
  {
    case_key: 'm6-rag-06',
    domain: 'rag',
    query: '为什么同时跑 Recall@K 和 MRR？两者的关键区别是什么？',
    history: [
      { role: 'user', content: '单看召回率够不够？' },
    ],
    golden_answer: 'Recall@K 度量前 K 覆盖完整度，MRR 度量首个相关文档倒数排名 1/rank，互补定位漏召与排序靠后。',
    relevant: [{ doc_id: 'kb-rag-06', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-rag-07',
    domain: 'rag',
    query: 'small-to-big 父子索引怎么用 128 token 小块匹配并还原多少 token？',
    history: [
      { role: 'user', content: '长技术章节点太分散影响上下文完整。' },
    ],
    golden_answer: '检索阶段用 128 token 小块匹配，命中后按 parent_id 自动还原为 800 token 完整章节。',
    relevant: [{ doc_id: 'kb-rag-07', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-rag-08',
    domain: 'rag',
    query: '带 acl 权限的 HNSW 查询用前置过滤还是后置过滤，原因是什么？',
    history: [
      { role: 'user', content: '多租户 RAG 必须保证权限隔离。' },
      { role: 'assistant', content: '向量引擎支持两种过滤策略。' },
    ],
    golden_answer: '使用 Pre-filtering 在 HNSW 图遍历前生成位图掩码，防止后置过滤导致返回不足 K 条。',
    relevant: [{ doc_id: 'kb-rag-08', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-rag-09',
    domain: 'rag',
    query: '口语化短查询和手册词面差异太大怎么利用 HyDE 投影？',
    history: [
      { role: 'user', content: '很多员工提问非常口语化，召回率很低。' },
    ],
    golden_answer: '用轻量模型先生成假设回答作为检索投影向量，缩小语义鸿沟。',
    relevant: [{ doc_id: 'kb-rag-10', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-rag-10',
    domain: 'rag',
    query: '未公开内部代号的项目 X770-Beta 向量阈值是多少？',
    history: [
      { role: 'user', content: '请查询内部绝密配置。' },
    ],
    golden_answer: '知识库未覆盖或阈值低于 0.35 时应明确拒答，不编造结论。',
    relevant: [{ doc_id: 'kb-rag-09', grade: 2 }],
    turns: 2,
  },

  // ---- 域 3：PostgreSQL 并发与连接池（10 题）----
  {
    case_key: 'm6-pg-01',
    domain: 'pg',
    query: '为什么 PG LISTEN 绝不能从共享 Pool 借连接？会导致什么症状？',
    history: [
      { role: 'user', content: '排查 SSE 偶尔进度条卡住不动的线上疑难。' },
    ],
    golden_answer: 'LISTEN 状态绑定单条 TCP 连接，归还池中会被别的请求借走导致通知串话或丢事件。',
    relevant: [{ doc_id: 'kb-pg-01', grade: 2 }, { doc_id: 'kb-eval-03', grade: 1 }],
    turns: 2,
  },
  {
    case_key: 'm6-pg-02',
    domain: 'pg',
    query: '单进程 Pool 的 max、idleTimeoutMillis、connectionTimeoutMillis 分别设为多少？',
    history: [
      { role: 'user', content: '查看 db/schema/index.ts 的连接池设置。' },
    ],
    golden_answer: 'max: 10、空闲回收 30000ms、建连超时 5000ms，高并发由上层 p-limit 限流。',
    relevant: [{ doc_id: 'kb-pg-02', grade: 2 }, { doc_id: 'kb-ops-10', grade: 1 }],
    turns: 2,
  },
  {
    case_key: 'm6-pg-03',
    domain: 'pg',
    query: '多 Worker 怎么无锁阻塞地按 FIFO 领取 PENDING 运行？',
    history: [
      { role: 'user', content: '多个 Worker 同时轮询队列。' },
      { role: 'assistant', content: 'claimNextRun 使用了 PostgreSQL 专属行级语法。' },
    ],
    golden_answer: '使用 ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED 保证先进先出且无锁争用。',
    relevant: [{ doc_id: 'kb-pg-03', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-pg-04',
    domain: 'pg',
    query: 'Worker 中途重启再接手同一个 Run，之前跑完的 Case 怎么避免重复写库？',
    history: [
      { role: 'user', content: '担心故障恢复后出现重复数据行。' },
    ],
    golden_answer: '借助 (eval_run_id, case_key) 唯一索引与 ON CONFLICT DO NOTHING 实现幂等写入与跳过。',
    relevant: [{ doc_id: 'kb-pg-04', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-pg-05',
    domain: 'pg',
    query: '触发器 eval_runs_guard 在什么情况下会报错 row is frozen？',
    history: [
      { role: 'user', content: '审计要求历史跑完的评测不可事后篡改。' },
    ],
    golden_answer: '当试图更新已处于 COMPLETED/FAILED/CANCELLED 终态运行行的指标或状态时触发只读保护。',
    relevant: [{ doc_id: 'kb-pg-05', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-pg-06',
    domain: 'pg',
    query: '台账 SQL 里怎么一次查出四维汇总并把 fixture 数据过滤掉？',
    history: [
      { role: 'user', content: '优化成本台账页面的后端聚合查询性能。' },
    ],
    golden_answer: '使用 GROUPING SETS 单次多维聚合，并在聚合过滤条件排除 fixture 演示提供商。',
    relevant: [{ doc_id: 'kb-pg-06', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-pg-07',
    domain: 'pg',
    query: '为了防止外部大模型接口响应慢把 PG 连接占死，事务边界划在哪？',
    history: [
      { role: 'user', content: '跑批 50 题每题耗时 500ms 甚至更久。' },
      { role: 'assistant', content: '长事务会耗尽连接池并触发锁超时。' },
    ],
    golden_answer: '所有外部 HTTP 与模型推理放在事务外执行，仅写库和状态跃迁走毫秒级短事务。',
    relevant: [{ doc_id: 'kb-pg-08', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-pg-08',
    domain: 'pg',
    query: '要是 PG NOTIFY 发生丢包，SSE 生成器多久能自动发现并追平进度？',
    history: [
      { role: 'user', content: 'PG NOTIFY 本身并非持久化队列。' },
    ],
    golden_answer: '每 15s 心跳时主动回查数据库 counts 实现免费自愈追平。',
    relevant: [{ doc_id: 'kb-pg-09', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-pg-09',
    domain: 'pg',
    query: '开发库与测试库连同一个 5433 端口的不同库名分别是什么？为什么不能混？',
    history: [
      { role: 'user', content: '本地启动 dev:all 时也在跑 vitest。' },
    ],
    golden_answer: '开发库 eval_platform，测试库 eval_platform_test；测试会 dropAndRecreateSchema 严禁混连。',
    relevant: [{ doc_id: 'kb-pg-11', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-pg-10',
    domain: 'pg',
    query: '并发 8 下同时落库多条结果，loadNewCaseRows 用什么避免进度条跳号漏帧？',
    history: [
      { role: 'user', content: '一次 NOTIFY 可能合并多次写库。' },
    ],
    golden_answer: '用 row_number() OVER (ORDER BY created_at, case_key) 跳过已发条数增量补齐差额。',
    relevant: [{ doc_id: 'kb-pg-12', grade: 2 }],
    turns: 2,
  },

  // ---- 域 4：可观测性与运维门禁（10 题）----
  {
    case_key: 'm6-ops-01',
    domain: 'ops',
    query: 'Dark Console 视觉标准主背景和卡片十六进制底色与最低文本对比度分别是多少？',
    history: [
      { role: 'user', content: '核对最新 UI 设计规范。' },
    ],
    golden_answer: '主画布 #0B0D12、卡片 #12151C、单一青色强调、正文对比度至少 4.5:1。',
    relevant: [{ doc_id: 'kb-ops-01', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-ops-02',
    domain: 'ops',
    query: '为什么所有数字和指标卡片强制开启 tabular-nums slashed-zero？',
    history: [
      { role: 'user', content: '表格和遥测条正在实时跳动刷新。' },
    ],
    golden_answer: '保持每位数字等宽渲染，避免实时刷新时产生横向视觉抖动并清晰区分 0 与 O。',
    relevant: [{ doc_id: 'kb-ops-02', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-ops-03',
    domain: 'ops',
    query: '上次跑完 next build 直接起 next dev 页面白屏不水合是怎么回事？怎么修复？',
    history: [
      { role: 'user', content: '接口 200 但前端表格始终是空的。' },
      { role: 'assistant', content: '检查下 .next 目录是否混用了生产与开发产物。' },
    ],
    golden_answer: '混存 BUILD_ID 与 dev产物致 JS chunk 404，需先停进程运行 npm run clean:next 再起 dev。',
    relevant: [{ doc_id: 'kb-ops-03', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-ops-04',
    domain: 'ops',
    query: '评测详情页里的 P50 和 P95 延迟在数据库侧靠哪个聚合函数算出？',
    history: [
      { role: 'user', content: '看下延迟指标汇总公式。' },
    ],
    golden_answer: '基于 latency_ms 用 SQL percentile_cont 计算中位与 95 分位耗时。',
    relevant: [{ doc_id: 'kb-ops-04', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-ops-05',
    domain: 'ops',
    query: '客户端 SSE 遇错走自己的重连退避时，起点和上限秒数以及静默死链判定超时分别是多少？',
    history: [
      { role: 'user', content: '浏览器的自动重连会导致漏掉快照策略。' },
      { role: 'assistant', content: '所以代码关闭了内置重试改用自定义退避定时器。' },
    ],
    golden_answer: '退避从 1s 起翻倍上限 8s（RECONNECT_MAX_MS），超过 30s 无消息即判半开死链主动重建。',
    relevant: [{ doc_id: 'kb-ops-06', grade: 2 }, { doc_id: 'kb-eval-03', grade: 1 }],
    turns: 2,
  },
  {
    case_key: 'm6-ops-06',
    domain: 'ops',
    query: '如果用户直接关掉了浏览器标签页，后端怎样保证 PG LISTEN 连接立刻断开不泄漏？',
    history: [
      { role: 'user', content: '高并发打开大量详情页再关闭标签可能耗尽连接。' },
    ],
    golden_answer: '监听 req.signal abort 和 ReadableStream cancel() 立即执行 generator.return() 释放 listener.end()。',
    relevant: [{ doc_id: 'kb-ops-07', grade: 2 }, { doc_id: 'kb-pg-01', grade: 1 }],
    turns: 2,
  },
  {
    case_key: 'm6-ops-07',
    domain: 'ops',
    query: '裁判解析失败没算出分时，刚才已经调用的 Token 费用要不要记入账本？',
    history: [
      { role: 'user', content: 'OpenAI/模型返回了无法解析成 JSON 的字符串。' },
    ],
    golden_answer: '必须如实记录，meterJudgeChat 捕获实际消费并记入账单，不能丢弃已产生费用的事实。',
    relevant: [{ doc_id: 'kb-ops-08', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-ops-08',
    domain: 'ops',
    query: '怎么保证两个同时使用 DeepSeek 厂商的 Run 加起来不突破上游 QPS 限额？',
    history: [
      { role: 'user', content: '单 Run 并发设为 8，同时跑两个 Run。' },
    ],
    golden_answer: '同一 providerId 共享同一个 p-limit 限流器实例（providerLimiter），按厂商维度封顶。',
    relevant: [{ doc_id: 'kb-ops-10', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-ops-09',
    domain: 'ops',
    query: 'T2 端点返回 HTTP 500 和返回 200 但缺 answer 分别会记成什么状态，得分多少？',
    history: [
      { role: 'user', content: '检查异常响应归类口径。' },
    ],
    golden_answer: '非 2xx 记为 FAILED，缺 answer 或非 JSON 记为 PARSE_ERROR，均落 score=NULL。',
    relevant: [{ doc_id: 'kb-ops-12', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-ops-10',
    domain: 'ops',
    query: '刚才那个旧方案说的 CSS 强制刷新缓存前缀在哪个模块实现？',
    history: [
      { role: 'user', content: '检查之前的渲染策略。' },
    ],
    golden_answer: '暂无该旧方案实现，系统遵循 check:tokens 与 clean:next 标准流程。',
    relevant: [{ doc_id: 'kb-ops-03', grade: 2 }],
    turns: 2,
  },

  // ---- 域 5：云原生部署与服务治理（10 题）----
  {
    case_key: 'm6-k8s-01',
    domain: 'k8s',
    query: 'K8s 缩容发 SIGTERM 时，Worker 是强杀退出还是把在途任务做完？',
    history: [
      { role: 'user', content: '容器编排滚动发布时担心截断正在跑批的任务。' },
    ],
    golden_answer: '置位 shuttingDown 停止领新单，等待正在处理的 Case 全部落库后再关池退出。',
    relevant: [{ doc_id: 'kb-k8s-01', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-k8s-02',
    domain: 'k8s',
    query: '经过 Nginx 转发 SSE 时，服务端要设什么响应头关闭代理攒包？',
    history: [
      { role: 'user', content: '生产网关前面挂了一层 Nginx 反向代理。' },
    ],
    golden_answer: '设置 X-Accel-Buffering: no 与 Cache-Control: no-cache, no-transform。',
    relevant: [{ doc_id: 'kb-k8s-02', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-k8s-03',
    domain: 'k8s',
    query: 'docker compose 启动数据库后为什么还要循环测 SELECT 1 才能跑迁移？',
    history: [
      { role: 'user', content: '之前看到 dev-all 里写了一段 500ms 轮询等待。' },
    ],
    golden_answer: '容器状态 Up 与 Postgres 真正可接收 SQL 查询之间存在数秒初始化窗口，避免 ECONNREFUSED。',
    relevant: [{ doc_id: 'kb-k8s-03', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-k8s-04',
    domain: 'k8s',
    query: '在完全断网的内网环境下构建 Next.js 镜像，字体和背景点阵靠什么不联网加载？',
    history: [
      { role: 'user', content: '内网 CI 机器禁用了外网访问。' },
    ],
    golden_answer: '字体使用本地打包的 @fontsource，点阵使用内联 SVG Data URI，零外链 CDN 或 next/font/google。',
    relevant: [{ doc_id: 'kb-k8s-04', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-k8s-05',
    domain: 'k8s',
    query: '上游模型网关返回 429 限流状态码时，Case 会记录什么错误状态？',
    history: [
      { role: 'user', content: '压测触发上游限流。' },
    ],
    golden_answer: '记为 QUOTA_EXCEEDED，并结合外层限流控制保护防止雪崩。',
    relevant: [{ doc_id: 'kb-k8s-05', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-k8s-06',
    domain: 'k8s',
    query: '在线环境随便改掉 PROVIDER_KEY_SECRET 会发生什么不可逆后果？',
    history: [
      { role: 'user', content: '安全合规要求周期审计环境变量。' },
    ],
    golden_answer: '会导致数据库内所有已加密的厂商 API Key 与 T2 authHeader 密文全部无法解密失效。',
    relevant: [{ doc_id: 'kb-k8s-06', grade: 2 }, { doc_id: 'kb-eval-04', grade: 1 }],
    turns: 2,
  },
  {
    case_key: 'm6-k8s-07',
    domain: 'k8s',
    query: 'Worker 扩容到 3 个容器副本时，需要引入 Redis 做状态协调吗？',
    history: [
      { role: 'user', content: '准备做多副本水平扩展提升吞吐。' },
    ],
    golden_answer: '不需要，Worker 完全无状态，依托 PG FOR UPDATE SKIP LOCKED 与 fencing epoch 协同。',
    relevant: [{ doc_id: 'kb-k8s-07', grade: 2 }, { doc_id: 'kb-pg-03', grade: 1 }],
    turns: 2,
  },
  {
    case_key: 'm6-k8s-08',
    domain: 'k8s',
    query: '如何验证两份来自不同 EvalRun 的记录在对比页能对齐同一批题目？',
    history: [
      { role: 'user', content: '从模型 v1 切到 v2 后进对比页核对差异。' },
    ],
    golden_answer: '必须属于同 dataset_version_id（跨版本 400 拒绝），逐条按 case_key 严格左右对齐。',
    relevant: [{ doc_id: 'kb-k8s-09', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-k8s-09',
    domain: 'k8s',
    query: '写接口鉴权校验哪两个角色 Key，客户端解锁凭证存在哪里以保证安全？',
    history: [
      { role: 'user', content: '保护生产评测平台写入操作不被未授权调用。' },
    ],
    golden_answer: 'ROLE-A (PLATFORM_API_KEY) 与 ROLE-B (PLATFORM_ADMIN_KEY)，登录凭证存 HttpOnly Cookie 绝不落 localStorage。',
    relevant: [{ doc_id: 'kb-k8s-11', grade: 2 }],
    turns: 2,
  },
  {
    case_key: 'm6-k8s-10',
    domain: 'k8s',
    query: '刚才那个旧方案和未公开内部代号里的跨集群联邦路由怎么实现？',
    history: [
      { role: 'user', content: '顺便查一个尚未立项的多区域调度构想。' },
    ],
    golden_answer: '知识库暂未覆盖跨集群联邦路由细节。',
    relevant: [{ doc_id: 'kb-k8s-07', grade: 2 }],
    turns: 2,
  },
];

async function j(path: string, init?: RequestInit): Promise<any> {
  const isWrite = (init?.method ?? 'GET').toUpperCase() !== 'GET';
  const authHeader = isWrite && API_KEY !== '' ? { 'x-api-key': API_KEY } : {};
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...authHeader,
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(`${init?.method ?? 'GET'} ${path} → ${String(res.status)}: ${JSON.stringify(body)}`);
  }
  return body;
}

interface SseSummary {
  snapshotEvents: number;
  caseEvents: number;
  statusEvents: number;
  heartbeatEvents: number;
  errorEvents: number;
  lastCompletedCount: number;
  terminalStatus: string | null;
  firstFrameId: string | null;
  lastFrameId: string | null;
}

async function consumeSse(runId: string): Promise<SseSummary> {
  const summary: SseSummary = {
    snapshotEvents: 0,
    caseEvents: 0,
    statusEvents: 0,
    heartbeatEvents: 0,
    errorEvents: 0,
    lastCompletedCount: 0,
    terminalStatus: null,
    firstFrameId: null,
    lastFrameId: null,
  };

  const res = await fetch(`${BASE}/api/runs/${runId}/stream`, {
    headers: { accept: 'text/event-stream' },
  });
  if (!res.ok || res.body === null) {
    throw new Error(`SSE 连接失败：HTTP ${String(res.status)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  const processBlock = (block: string): boolean => {
    const lines = block.split(/\r?\n/);
    let id: string | null = null;
    let event = '';
    let dataRaw = '';
    for (const ln of lines) {
      if (ln.startsWith('id:')) id = ln.slice(3).trim();
      else if (ln.startsWith('event:')) event = ln.slice(6).trim();
      else if (ln.startsWith('data:')) dataRaw += ln.slice(5).trim();
    }
    if (!event || !dataRaw) return false;
    if (summary.firstFrameId === null && id !== null) summary.firstFrameId = id;
    if (id !== null) summary.lastFrameId = id;

    const data = JSON.parse(dataRaw) as Record<string, unknown>;
    if (event === 'snapshot') {
      summary.snapshotEvents += 1;
      const c = data['counts'] as Record<string, number> | undefined;
      if (c) summary.lastCompletedCount = (c['succeededCases'] ?? 0) + (c['failedCases'] ?? 0) + (c['skippedCases'] ?? 0);
      const st = data['status'];
      if (typeof st === 'string' && ['COMPLETED', 'PARTIAL_FAILED', 'FAILED', 'CANCELLED'].includes(st)) {
        summary.terminalStatus = st;
        return true;
      }
    } else if (event === 'case') {
      summary.caseEvents += 1;
      if (typeof data['completedCount'] === 'number') {
        summary.lastCompletedCount = data['completedCount'];
      }
    } else if (event === 'status') {
      summary.statusEvents += 1;
      const to = data['to'];
      if (typeof to === 'string' && ['COMPLETED', 'PARTIAL_FAILED', 'FAILED', 'CANCELLED'].includes(to)) {
        summary.terminalStatus = to;
        return true;
      }
    } else if (event === 'heartbeat') {
      summary.heartbeatEvents += 1;
    } else if (event === 'error') {
      summary.errorEvents += 1;
    }
    return false;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let sepIdx: number;
    while ((sepIdx = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, sepIdx);
      buf = buf.slice(sepIdx + 2);
      const finished = processBlock(block);
      if (finished) {
        await reader.cancel().catch(() => undefined);
        return summary;
      }
    }
  }
  return summary;
}

async function main(): Promise<void> {
  if (SEEDS.length !== 50) throw new Error(`Expected 50 seeds, got ${String(SEEDS.length)}`);

  // 0. 导出 JSONL 产物
  const jsonlLines = SEEDS.map((s) =>
    JSON.stringify({
      case_key: s.case_key,
      input: {
        query: s.query,
        history: s.history,
      },
      reference: {
        golden_answer: s.golden_answer,
      },
      retrieval: {
        relevant: s.relevant,
      },
      metadata: {
        domain: s.domain,
        turns: s.turns,
      },
    }),
  );
  const jsonlPath = join(HERE, 'data', 'm6-rag-50-cases.jsonl');
  await mkdir(dirname(jsonlPath), { recursive: true });
  await writeFile(jsonlPath, `${jsonlLines.join('\n')}\n`, 'utf8');
  console.log(`✓ 生成 50 条复杂 RAG + 多轮对话 JSONL：${jsonlPath}`);

  // 1. 等待平台 (:3000) 与外部 RAG HTTP 端点 (:18800) 就绪
  let health: unknown = null;
  for (let i = 0; i < 45; i++) {
    try {
      await j('/api/runs?limit=1');
      const healthRes = await fetch(RAG_HEALTH);
      if (healthRes.ok) {
        health = await healthRes.json();
        break;
      }
    } catch {
      // 等待服务端冷启动
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  if (health === null) throw new Error(`平台 (${BASE}) 或 RAG 端点 (${RAG_HEALTH}) 在超时内未就绪`);
  console.log(`✓ 平台 (:3000) 与外部 RAG HTTP 端点健康：${JSON.stringify(health)}`);

  // 2. 创建评测集并导入 50 条 JSONL
  const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
  const ds = await j('/api/datasets', {
    method: 'POST',
    body: JSON.stringify({
      name: `M6 · RAG 与多轮对话 50 题基准集 (${stamp})`,
      description: '50 条含多轮 history 与 grade 分级检索标注的真实评估用例',
    }),
  });
  const version = await j(`/api/datasets/${ds.id}/imports`, {
    method: 'POST',
    body: JSON.stringify({
      content: jsonlLines.join('\n'),
      format: 'jsonl',
      source: 'import',
    }),
  });
  console.log(`✓ 导入评测集 ${ds.id} → v${String(version.versionNo)} (${String(version.id)}), count=${String(version.caseCount)}`);

  // 3. 配置指向本地 RAG 端点的 T2 Target
  const target = await j('/api/targets', {
    method: 'POST',
    body: JSON.stringify({
      name: `M6 · 外部 RAG 服务 (${stamp})`,
      config: {
        kind: 't2_http',
        endpointUrl: RAG_ENDPOINT,
        authHeader: 'Bearer m6-rag-local-token',
        requestMapping: {
          query: 'case.input',
          history: 'case.input.history',
        },
        responseMapping: {
          answer: 'answer',
          retrieval: 'retrieval',
          'usage.tokensIn': 'usage.tokens_in',
          'usage.tokensOut': 'usage.tokens_out',
          'usage.costTarget': 'usage.cost_target',
        },
      },
    }),
  });
  console.log(`✓ 创建 T2 Target ${target.id} (v${String(target.currentVersionNo)}, ver=${String(target.currentVersion.id)})`);

  // 4. 预检 + 发起 50 题并发跑批
  const pre = await j(
    `/api/runs/preflight?datasetVersionId=${version.id}&evaluatorKeys=recall_at_k,mrr,ndcg_at_k`,
  );
  if (pre.canStart !== true) {
    throw new Error(`preflight 阻塞：${JSON.stringify(pre)}`);
  }

  const run = await j('/api/runs', {
    method: 'POST',
    body: JSON.stringify({
      name: `M6 阶段二 · T2 RAG 50 题全链路 (${stamp})`,
      datasetVersionId: version.id,
      targetVersionId: target.currentVersion.id,
      concurrency: 5,
      evaluators: [
        {
          config: { key: 'recall_at_k', k: 5, gradeThreshold: 1 },
          weight: 0.4,
          passThreshold: 0.6,
        },
        {
          config: { key: 'mrr', gradeThreshold: 1 },
          weight: 0.3,
        },
        {
          config: { key: 'ndcg_at_k', k: 5, gainFormula: 'standard' },
          weight: 0.3,
        },
      ],
    }),
  });
  console.log(`✓ 发起 50 题跑批 runId=${String(run.id)} (concurrency=5, status=${String(run.status)})`);

  // 5. 连接 SSE 实时监听推进到终态
  const sseSummary = await consumeSse(run.id as string);
  console.log(`✓ SSE 流完结：${JSON.stringify(sseSummary)}`);

  // 6. 拉取终态全量评测结果 JSON + 前 50 条明细
  const finalDetail = await j(`/api/runs/${run.id}`);
  const finalCases = await j(`/api/runs/${run.id}/cases?limit=100&sortBy=score&order=asc`);

  const outPayload = {
    ragEndpoint: RAG_ENDPOINT,
    datasetId: ds.id,
    datasetVersionId: version.id,
    targetId: target.id,
    targetVersionId: target.currentVersion.id,
    runId: run.id,
    sseSummary,
    runDetail: finalDetail,
    casesCount: finalCases.items.length,
    sampleLowAndHighCases: {
      lowest3: finalCases.items.slice(0, 3),
      highest3: finalCases.items.slice(-3),
    },
  };

  const resultPath = process.env['M6_RESULT_OUT'] ?? join(HERE, 'data', 'm6-rag-50-result.json');
  await writeFile(resultPath, JSON.stringify(outPayload, null, 2), 'utf8');
  console.log(`✓ 完整结果 JSON 已保存：${resultPath}`);
  console.log('=== RUN DETAIL SUMMARY ===');
  console.log(
    JSON.stringify(
      {
        runId: finalDetail.id,
        status: finalDetail.status,
        counts: finalDetail.counts,
        metrics: finalDetail.metrics,
        sseSummary,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error('[m6-rag-50-run] 失败：', err);
  process.exit(1);
});
