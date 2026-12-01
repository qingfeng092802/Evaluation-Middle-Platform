/**
 * M6 阶段三 · 容灾与高并发演练（超时熔断 + 200 题并发 32 压测 + 50% 真实取消）。
 *
 * 前置：
 *  1. `npm run dev:all` 已启动在 http://127.0.0.1:3000
 *  2. `npx tsx scripts/mock-rag-endpoint.ts` 已启动在 http://127.0.0.1:18800
 *
 * 执行：
 *   npx tsx scripts/m6-resilience-drill.ts
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from 'pg';

const execFileAsync = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(join(HERE, '..', '.env'));
} catch {
  // 无 .env 时回退默认环境变量
}

const BASE = process.env['E2E_BASE'] ?? 'http://127.0.0.1:3000';
const RAG_BASE = process.env['RAG_BASE_URL'] ?? 'http://127.0.0.1:18800';
const API_KEY = (process.env['PLATFORM_API_KEY'] ?? '').trim();
const DB_URL =
  process.env['DATABASE_URL'] ?? 'postgres://eval:eval_local_dev_only@127.0.0.1:5433/eval_platform';
const REPORT_OUT =
  process.env['M6_RESILIENCE_OUT'] ?? join(HERE, 'data', 'm6-resilience-report.json');

interface CaseRecord {
  case_key: string;
  input: { query: string; history: Array<{ role: string; content: string }> };
  reference: { golden_answer: string };
  retrieval: { relevant: Array<{ doc_id: string; grade: number }> };
  metadata: Record<string, unknown>;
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
  elapsedMs: number;
  cancelAckAtMs?: number;
  cancelAtCompletedCount?: number;
  cancelToSseTerminalMs?: number;
}

interface RunDetailDto {
  id: string;
  status: string;
  concurrency: number;
  claimEpoch: number;
  counts: {
    totalCases: number;
    succeededCases: number;
    failedCases: number;
    skippedCases: number;
  };
  metrics: {
    scoreOverall: number | null;
    passRate: number | null;
    coverage: number | null;
    latencyP50Ms: number | null;
    latencyP95Ms: number | null;
    tokensInTotal: number;
    tokensOutTotal: number;
    costTarget: number;
    costJudge: number;
    costTotal: number;
  };
  cancelRequestedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

interface CaseRowDto {
  caseKey: string;
  status: string;
  errorMessage: string | null;
  score: number | null;
  latencyMs: number | null;
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const isWrite = (init?.method ?? 'GET').toUpperCase() !== 'GET';
  const authHeader: Record<string, string> =
    isWrite && API_KEY !== '' ? { 'x-api-key': API_KEY } : {};
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...authHeader,
      ...(init?.headers instanceof Headers ? {} : ((init?.headers as Record<string, string> | undefined) ?? {})),
    },
  });
  const body = (await res.json().catch(() => null)) as T | null;
  if (!res.ok || body === null) {
    throw new Error(`${init?.method ?? 'GET'} ${path} → HTTP ${String(res.status)}: ${JSON.stringify(body)}`);
  }
  return body;
}

async function ragHealth(reset = false): Promise<Record<string, unknown>> {
  const res = await fetch(`${RAG_BASE}/health${reset ? '?reset=1' : ''}`);
  if (!res.ok) throw new Error(`/health → HTTP ${String(res.status)}`);
  return (await res.json()) as Record<string, unknown>;
}

async function sampleNodeMemoryMb(): Promise<{
  totalRssMb: number;
  processCount: number;
  maxSingleMb: number;
  workerRssMb: number;
}> {
  try {
    const { stdout } = await execFileAsync('powershell', [
      '-NoProfile',
      '-Command',
      "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*Evaluation Middle Platform*' } | ForEach-Object { [PSCustomObject]@{ rss=[math]::Round($_.WorkingSetSize/1048576,1); isWorker=($_.CommandLine -like '*worker*') } } | ConvertTo-Json -Compress",
    ]);
    const trimmed = stdout.trim();
    if (!trimmed) return { totalRssMb: 0, processCount: 0, maxSingleMb: 0, workerRssMb: 0 };
    const parsed = JSON.parse(trimmed) as
      | { rss: number; isWorker: boolean }
      | Array<{ rss: number; isWorker: boolean }>;
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const total = list.reduce((acc, x) => acc + x.rss, 0);
    const max = list.reduce((acc, x) => Math.max(acc, x.rss), 0);
    const worker = list.filter((x) => x.isWorker).reduce((acc, x) => acc + x.rss, 0);
    return {
      totalRssMb: Number(total.toFixed(1)),
      processCount: list.length,
      maxSingleMb: Number(max.toFixed(1)),
      workerRssMb: Number(worker.toFixed(1)),
    };
  } catch {
    return { totalRssMb: -1, processCount: 0, maxSingleMb: -1, workerRssMb: -1 };
  }
}

async function consumeSse(
  runId: string,
  opts?: {
    onProgress?: (completedCount: number, elapsedMs: number) => Promise<void> | void;
  },
): Promise<SseSummary> {
  const started = Date.now();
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
    elapsedMs: 0,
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

  const processBlock = async (block: string): Promise<boolean> => {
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
      if (c) {
        summary.lastCompletedCount =
          (c['succeededCases'] ?? 0) + (c['failedCases'] ?? 0) + (c['skippedCases'] ?? 0);
      }
      const st = data['status'];
      if (typeof st === 'string' && ['COMPLETED', 'PARTIAL_FAILED', 'FAILED', 'CANCELLED'].includes(st)) {
        summary.terminalStatus = st;
        return true;
      }
    } else if (event === 'case') {
      summary.caseEvents += 1;
      if (typeof data['completedCount'] === 'number') {
        summary.lastCompletedCount = data['completedCount'];
        if (opts?.onProgress) {
          await opts.onProgress(data['completedCount'], Date.now() - started);
        }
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
      const finished = await processBlock(block);
      if (finished) {
        summary.elapsedMs = Date.now() - started;
        await reader.cancel().catch(() => undefined);
        return summary;
      }
    }
  }
  summary.elapsedMs = Date.now() - started;
  return summary;
}

async function createTarget(name: string, endpointUrl: string): Promise<{ targetId: string; targetVersionId: string }> {
  const target = await apiJson<{ id: string; currentVersion: { id: string } }>('/api/targets', {
    method: 'POST',
    body: JSON.stringify({
      name,
      config: {
        kind: 't2_http',
        endpointUrl,
        authHeader: 'Bearer m6-resilience-token',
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
  return { targetId: target.id, targetVersionId: target.currentVersion.id };
}

async function importJsonlDataset(name: string, jsonl: string): Promise<{ datasetId: string; versionId: string; caseCount: number }> {
  const ds = await apiJson<{ id: string }>('/api/datasets', {
    method: 'POST',
    body: JSON.stringify({ name, description: name }),
  });
  const version = await apiJson<{ id: string; caseCount: number }>(`/api/datasets/${ds.id}/imports`, {
    method: 'POST',
    body: JSON.stringify({ content: jsonl, format: 'jsonl', source: 'import' }),
  });
  return { datasetId: ds.id, versionId: version.id, caseCount: version.caseCount };
}

async function startRagRun(params: {
  name: string;
  datasetVersionId: string;
  targetVersionId: string;
  concurrency: number;
}): Promise<RunDetailDto> {
  return apiJson<RunDetailDto>('/api/runs', {
    method: 'POST',
    body: JSON.stringify({
      name: params.name,
      datasetVersionId: params.datasetVersionId,
      targetVersionId: params.targetVersionId,
      concurrency: params.concurrency,
      evaluators: [
        { config: { key: 'recall_at_k', k: 5, gradeThreshold: 1 }, weight: 0.4, passThreshold: 0.6 },
        { config: { key: 'mrr', gradeThreshold: 1 }, weight: 0.3 },
        { config: { key: 'ndcg_at_k', k: 5, gainFormula: 'standard' }, weight: 0.3 },
      ],
    }),
  });
}

async function main(): Promise<void> {
  // 0. 等待平台 (:3000) 和 RAG 端点 (:18800) 就绪
  for (let i = 0; i < 30; i++) {
    try {
      await apiJson<{ items: unknown[] }>('/api/runs?limit=1');
      await ragHealth(true);
      break;
    } catch {
      if (i === 29) throw new Error('平台或 mock-rag-endpoint 未就绪');
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  const db = new Client({ connectionString: DB_URL });
  await db.connect();

  try {
    const raw50 = await readFile(join(HERE, 'data', 'm6-rag-50-cases.jsonl'), 'utf8');
    const base50 = raw50
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line) as CaseRecord);

    const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');

    // =========================================================================
    // 演练 1：超时熔断 + 不可达地址故障演练
    // =========================================================================
    console.log('\n=== [演练 1A] 15s 延迟超时熔断 (T2 默认 10s 超时) ===');
    await ragHealth(true);
    const timeoutCases = base50.slice(0, 5).map((c, idx) =>
      JSON.stringify({
        ...c,
        case_key: `m6-to-${stamp}-${String(idx + 1).padStart(2, '0')}`,
      }),
    );
    const dsTimeout = await importJsonlDataset(`M6 演练1A · 15s延迟超时集 (${stamp})`, timeoutCases.join('\n'));
    const targetSlow = await createTarget(
      `M6 · 15s延迟端点 (${stamp})`,
      `${RAG_BASE}/rag/query?delayMs=15000`,
    );
    const runTimeoutStarted = Date.now();
    const runTimeout = await startRagRun({
      name: `M6 演练1A · 15s超时熔断 (${stamp})`,
      datasetVersionId: dsTimeout.versionId,
      targetVersionId: targetSlow.targetVersionId,
      concurrency: 5,
    });
    const sseTimeout = await consumeSse(runTimeout.id);
    const timeoutWallMs = Date.now() - runTimeoutStarted;
    const detailTimeout = await apiJson<RunDetailDto>(`/api/runs/${runTimeout.id}`);
    const casesTimeout = await apiJson<{ items: CaseRowDto[] }>(`/api/runs/${runTimeout.id}/cases?limit=20`);
    const healthAfterTimeout = await ragHealth(false);
    console.log(
      `✓ 1A 完成: wall=${String(timeoutWallMs)}ms status=${detailTimeout.status} ` +
        `caseStatuses=${casesTimeout.items.map((x) => x.status).join(',')} health=${JSON.stringify(healthAfterTimeout)}`,
    );

    console.log('\n=== [演练 1B] 不可达端口故障捕获 ===');
    const dsUnreachCases = base50.slice(0, 3).map((c, idx) =>
      JSON.stringify({
        ...c,
        case_key: `m6-unreach-${stamp}-${String(idx + 1).padStart(2, '0')}`,
      }),
    );
    const dsUnreach = await importJsonlDataset(`M6 演练1B · 不可达集 (${stamp})`, dsUnreachCases.join('\n'));
    const targetDead = await createTarget(
      `M6 · 不可达端口 (${stamp})`,
      'http://127.0.0.1:59998/rag/query',
    );
    const runDeadStarted = Date.now();
    const runDead = await startRagRun({
      name: `M6 演练1B · 不可达端口 (${stamp})`,
      datasetVersionId: dsUnreach.versionId,
      targetVersionId: targetDead.targetVersionId,
      concurrency: 3,
    });
    const sseDead = await consumeSse(runDead.id);
    const deadWallMs = Date.now() - runDeadStarted;
    const detailDead = await apiJson<RunDetailDto>(`/api/runs/${runDead.id}`);
    const casesDead = await apiJson<{ items: CaseRowDto[] }>(`/api/runs/${runDead.id}/cases?limit=20`);
    console.log(
      `✓ 1B 完成: wall=${String(deadWallMs)}ms status=${detailDead.status} ` +
        `caseStatuses=${casesDead.items.map((x) => x.status).join(',')}`,
    );

    // =========================================================================
    // 演练 2：200 题最大并发 (concurrency = 32) 高并发压测
    // =========================================================================
    console.log('\n=== [演练 2] 200 题 concurrency=32 高并发压测 ===');
    await ragHealth(true);
    const cases200: string[] = [];
    for (let i = 0; i < 200; i++) {
      const seed = base50[i % base50.length]!;
      const batchRound = Math.floor(i / 50) + 1;
      cases200.push(
        JSON.stringify({
          ...seed,
          case_key: `m6-stress-${stamp}-${String(i + 1).padStart(3, '0')}`,
          input: {
            query: `${seed.input.query} [压测批次#${String(batchRound)}]`,
            history: seed.input.history,
          },
          metadata: { ...seed.metadata, stressRound: batchRound },
        }),
      );
    }
    const jsonl200Path = join(HERE, 'data', 'm6-resilience-200-cases.jsonl');
    await writeFile(jsonl200Path, `${cases200.join('\n')}\n`, 'utf8');
    const ds200 = await importJsonlDataset(`M6 演练2 · 200题高并发基准 (${stamp})`, cases200.join('\n'));
    const targetNormal = await createTarget(`M6 · 正常RAG端点 (${stamp})`, `${RAG_BASE}/rag/query`);

    const memBefore = await sampleNodeMemoryMb();
    let maxPgActive = 0;
    let maxPgTotal = 0;
    let maxPgWaiting = 0;
    let maxNodeRssMb = memBefore.totalRssMb;
    const pgSamples: Array<{ tMs: number; total: number; active: number; idle: number; waiting: number }> = [];
    const stressStarted = Date.now();
    let sampling = true;
    const pgMonitorLoop = (async () => {
      while (sampling) {
        const res = await db.query<{ state: string | null; wait_event_type: string | null; cnt: string }>(
          `SELECT state, wait_event_type, count(*)::text AS cnt
             FROM pg_stat_activity
            WHERE datname = current_database() AND pid <> pg_backend_pid()
            GROUP BY state, wait_event_type`,
        );
        let total = 0;
        let active = 0;
        let idle = 0;
        let waiting = 0;
        for (const r of res.rows) {
          const n = Number(r.cnt);
          total += n;
          if (r.state === 'active') active += n;
          if (r.state === 'idle') idle += n;
          if (r.wait_event_type === 'Lock') waiting += n;
        }
        maxPgTotal = Math.max(maxPgTotal, total);
        maxPgActive = Math.max(maxPgActive, active);
        maxPgWaiting = Math.max(maxPgWaiting, waiting);
        pgSamples.push({ tMs: Date.now() - stressStarted, total, active, idle, waiting });
        await new Promise((r) => setTimeout(r, 150));
      }
    })();
    const memMonitorLoop = (async () => {
      while (sampling) {
        const m = await sampleNodeMemoryMb();
        if (m.totalRssMb > maxNodeRssMb) maxNodeRssMb = m.totalRssMb;
        await new Promise((r) => setTimeout(r, 800));
      }
    })();

    const run200 = await startRagRun({
      name: `M6 演练2 · 200题并发32压测 (${stamp})`,
      datasetVersionId: ds200.versionId,
      targetVersionId: targetNormal.targetVersionId,
      concurrency: 32,
    });
    const sse200 = await consumeSse(run200.id);
    const stressWallMs = Date.now() - stressStarted;
    sampling = false;
    await Promise.all([pgMonitorLoop, memMonitorLoop]);
    const memAfter = await sampleNodeMemoryMb();
    const healthAfter200 = await ragHealth(false);
    const detail200 = await apiJson<RunDetailDto>(`/api/runs/${run200.id}`);
    console.log(
      `✓ 200题压测完成: wall=${String(stressWallMs)}ms status=${detail200.status} ` +
        `completed=${String(detail200.counts.succeededCases)}/${String(detail200.counts.totalCases)} ` +
        `maxInFlight=${String(healthAfter200['maxInFlight'])} maxPgTotal=${String(maxPgTotal)} maxPgActive=${String(maxPgActive)} ` +
        `RSS=${String(memBefore.totalRssMb)}→峰值${String(maxNodeRssMb)}→${String(memAfter.totalRssMb)}MB`,
    );

    // =========================================================================
    // 演练 3：200 题跑到 ~50% 时真实发起 Cancel
    // =========================================================================
    console.log('\n=== [演练 3] 200 题跑到 ~50% 时发起真实 Cancel ===');
    await ragHealth(true);
    const runCancel = await startRagRun({
      name: `M6 演练3 · 200题半程取消 (${stamp})`,
      datasetVersionId: ds200.versionId,
      targetVersionId: targetNormal.targetVersionId,
      concurrency: 20,
    });

    let cancelTriggered = false;
    let cancelAckAtMs = 0;
    let cancelAtCompletedCount = 0;
    const cancelRunStarted = Date.now();
    const sseCancel = await consumeSse(runCancel.id, {
      onProgress: async (completedCount) => {
        if (!cancelTriggered && completedCount >= 95) {
          cancelTriggered = true;
          cancelAtCompletedCount = completedCount;
          await apiJson<RunDetailDto>(`/api/runs/${runCancel.id}/cancel`, {
            method: 'POST',
            body: JSON.stringify({ reason: 'M6 阶段三 50% 进度中止演练' }),
          });
          cancelAckAtMs = Date.now() - cancelRunStarted;
          console.log(`  → 已在 completed=${String(completedCount)}/200 发出 cancel (t=${String(cancelAckAtMs)}ms)`);
        }
      },
    });
    const cancelWallMs = Date.now() - cancelRunStarted;
    sseCancel.cancelAckAtMs = cancelAckAtMs;
    sseCancel.cancelAtCompletedCount = cancelAtCompletedCount;
    sseCancel.cancelToSseTerminalMs = sseCancel.elapsedMs - cancelAckAtMs;

    const detailCancel = await apiJson<RunDetailDto>(`/api/runs/${runCancel.id}`);
    const dbCancelCounts = await db.query<{ total_rows: string; ok_rows: string; non_ok_rows: string }>(
      `SELECT count(*)::text AS total_rows,
              count(*) FILTER (WHERE status = 'OK')::text AS ok_rows,
              count(*) FILTER (WHERE status <> 'OK')::text AS non_ok_rows
         FROM eval_case_results WHERE eval_run_id = $1`,
      [runCancel.id],
    );
    const healthAfterCancel = await ragHealth(false);
    console.log(
      `✓ 取消演练完成: wall=${String(cancelWallMs)}ms cancel→SSE终态=${String(sseCancel.cancelToSseTerminalMs)}ms ` +
        `status=${detailCancel.status} counts=${JSON.stringify(detailCancel.counts)} dbRows=${JSON.stringify(dbCancelCounts.rows[0])}`,
    );

    if (sse200.caseEvents !== 200) {
      throw new Error(`压测 SSE 帧数不匹配：expected 200 caseEvents, got ${String(sse200.caseEvents)}`);
    }
    if (sseCancel.caseEvents !== detailCancel.counts.succeededCases) {
      throw new Error(
        `取消演练 SSE 帧数不匹配：expected ${String(detailCancel.counts.succeededCases)}, got ${String(sseCancel.caseEvents)}`,
      );
    }

    const report = {
      generatedAt: new Date().toISOString(),
      drill1_timeout_and_unreachable: {
        timeout15s: {
          runId: runTimeout.id,
          wallMs: timeoutWallMs,
          status: detailTimeout.status,
          counts: detailTimeout.counts,
          metrics: detailTimeout.metrics,
          sse: sseTimeout,
          endpointHealth: healthAfterTimeout,
          sampleErrors: casesTimeout.items.slice(0, 3),
        },
        unreachablePort: {
          runId: runDead.id,
          wallMs: deadWallMs,
          status: detailDead.status,
          counts: detailDead.counts,
          metrics: detailDead.metrics,
          sse: sseDead,
          sampleErrors: casesDead.items,
        },
      },
      drill2_200_cases_concurrency_32: {
        runId: run200.id,
        jsonlPath: jsonl200Path,
        wallMs: stressWallMs,
        throughputCasesPerSec: Number((200 / (stressWallMs / 1000)).toFixed(2)),
        status: detail200.status,
        claimEpoch: detail200.claimEpoch,
        counts: detail200.counts,
        metrics: detail200.metrics,
        sse: sse200,
        endpointHealth: healthAfter200,
        pgConnectionPoolMetrics: {
          configuredPoolMax: 10,
          maxPgTotalConnectionsObserved: maxPgTotal,
          maxPgActiveQueriesObserved: maxPgActive,
          maxLockWaitersObserved: maxPgWaiting,
          sampleCount: pgSamples.length,
        },
        nodeProcessMemoryMb: {
          before: memBefore,
          peakTotalRssMb: maxNodeRssMb,
          after: memAfter,
          deltaAfterVsBeforeMb: Number((memAfter.totalRssMb - memBefore.totalRssMb).toFixed(1)),
        },
      },
      drill3_cancel_at_50_percent: {
        runId: runCancel.id,
        wallMs: cancelWallMs,
        cancelRequestedAt: detailCancel.cancelRequestedAt,
        cancelTriggeredAtCompleted: cancelAtCompletedCount,
        cancelToSseTerminalMs: sseCancel.cancelToSseTerminalMs,
        status: detailCancel.status,
        counts: detailCancel.counts,
        metrics: detailCancel.metrics,
        dbResultRowsAudit: dbCancelCounts.rows[0],
        sse: sseCancel,
        endpointHealth: healthAfterCancel,
      },
    };

    await mkdir(dirname(REPORT_OUT), { recursive: true });
    await writeFile(REPORT_OUT, JSON.stringify(report, null, 2), 'utf8');
    console.log(`\n✓ M6 阶段三完整演练报告已输出：${REPORT_OUT}`);
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error('[m6-resilience-drill] 失败：', err);
  process.exit(1);
});
