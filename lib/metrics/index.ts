/**
 * Prometheus 可观测性指标注册与采样中心（`@prometheus-io/client` 单例）。
 *
 * 使用 `globalThis` 保存唯一 Registry，避免 Next.js dev HMR 热重载重复注册指标报错；
 * 数据库 `eval_runs_total{status}` 与 `db_pool_*` 每次拉取指标时实时查询 PostgreSQL 与连接池。
 */
import { collectDefaultMetrics, Gauge, Histogram, Registry } from '@prometheus-io/client';
import { getPool } from '../../db/schema/index.js';

const RUN_STATUSES = [
  'PENDING',
  'RUNNING',
  'COMPLETED',
  'PARTIAL_FAILED',
  'FAILED',
  'CANCELLED',
] as const;

const HISTOGRAM_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const MAX_DURATION_SAMPLES = 1000;

interface MetricsBundle {
  readonly register: Registry;
  readonly evalRunsTotal: Gauge<'status'>;
  readonly evalActiveRuns: Gauge;
  readonly httpRequestDurationSeconds: Histogram<'method' | 'status_code'>;
  readonly dbPoolTotalConnections: Gauge;
  readonly dbPoolIdleConnections: Gauge;
  readonly dbPoolActiveConnections: Gauge;
  readonly dbPoolWaitingClients: Gauge;
  readonly dbPoolUtilizationRatio: Gauge;
  readonly durationRing: number[];
  requestsTotal: number;
}

const globalForMetrics = globalThis as unknown as { __evalMetrics?: MetricsBundle };

function createMetricsBundle(): MetricsBundle {
  const register = new Registry();
  collectDefaultMetrics({ register });

  const evalRunsTotal = new Gauge({
    name: 'eval_runs_total',
    help: 'Total evaluation runs in PostgreSQL grouped by status',
    labelNames: ['status'] as const,
    registers: [register],
  });
  for (const status of RUN_STATUSES) {
    evalRunsTotal.set({ status }, 0);
  }

  const evalActiveRuns = new Gauge({
    name: 'eval_active_runs',
    help: 'Current number of PENDING or RUNNING evaluation runs',
    registers: [register],
  });
  evalActiveRuns.set(0);

  const httpRequestDurationSeconds = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP API request duration in seconds',
    labelNames: ['method', 'status_code'] as const,
    buckets: HISTOGRAM_BUCKETS,
    registers: [register],
  });
  // 初始化零值系列，确保冷启动首次抓取即暴露 Histogram 结构且计数保持 0
  httpRequestDurationSeconds.zero({ method: 'API', status_code: '200' });

  const dbPoolTotalConnections = new Gauge({
    name: 'db_pool_total_connections',
    help: 'Total connections currently held by the pg Pool',
    registers: [register],
  });
  dbPoolTotalConnections.set(0);
  const dbPoolIdleConnections = new Gauge({
    name: 'db_pool_idle_connections',
    help: 'Idle connections currently in the pg Pool',
    registers: [register],
  });
  dbPoolIdleConnections.set(0);
  const dbPoolActiveConnections = new Gauge({
    name: 'db_pool_active_connections',
    help: 'Active connections currently in use by the pg Pool',
    registers: [register],
  });
  dbPoolActiveConnections.set(0);
  const dbPoolWaitingClients = new Gauge({
    name: 'db_pool_waiting_clients',
    help: 'Clients waiting for a pg Pool connection',
    registers: [register],
  });
  dbPoolWaitingClients.set(0);
  const dbPoolUtilizationRatio = new Gauge({
    name: 'db_pool_utilization_ratio',
    help: 'Active connection ratio relative to pg Pool max size',
    registers: [register],
  });
  dbPoolUtilizationRatio.set(0);

  return {
    register,
    evalRunsTotal,
    evalActiveRuns,
    httpRequestDurationSeconds,
    dbPoolTotalConnections,
    dbPoolIdleConnections,
    dbPoolActiveConnections,
    dbPoolWaitingClients,
    dbPoolUtilizationRatio,
    durationRing: [],
    requestsTotal: 0,
  };
}

function getBundle(): MetricsBundle {
  if (globalForMetrics.__evalMetrics === undefined) {
    globalForMetrics.__evalMetrics = createMetricsBundle();
  }
  return globalForMetrics.__evalMetrics;
}

/** 记录单次 API 请求耗时（秒）与响应状态码。 */
export function observeHttpRequest(method: string, statusCode: number, durationSeconds: number): void {
  const bundle = getBundle();
  const safeDuration = Number.isFinite(durationSeconds) && durationSeconds >= 0 ? durationSeconds : 0;
  bundle.httpRequestDurationSeconds.observe(
    { method: method.toUpperCase(), status_code: String(statusCode) },
    safeDuration,
  );
  bundle.requestsTotal += 1;
  bundle.durationRing.push(safeDuration);
  if (bundle.durationRing.length > MAX_DURATION_SAMPLES) {
    bundle.durationRing.shift();
  }
}

function computeP95(samples: readonly number[]): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1));
  const value = sorted[idx];
  return value === undefined ? null : Number(value.toFixed(6));
}

async function refreshDynamicMetrics(): Promise<{
  readonly totalByStatus: Record<string, number>;
  readonly activeRuns: number;
  readonly dbPool: {
    readonly total: number;
    readonly idle: number;
    readonly active: number;
    readonly waiting: number;
    readonly max: number;
    readonly utilizationRatio: number;
  };
}> {
  const bundle = getBundle();
  const pool = getPool();

  const totalByStatus: Record<string, number> = {};
  for (const status of RUN_STATUSES) {
    totalByStatus[status] = 0;
  }

  const res = await pool.query<{ status: string; cnt: number }>(
    `SELECT status, COUNT(*)::int AS cnt FROM eval_runs GROUP BY status`,
  );
  for (const row of res.rows) {
    totalByStatus[row.status] = row.cnt;
  }
  for (const [status, count] of Object.entries(totalByStatus)) {
    bundle.evalRunsTotal.set({ status }, count);
  }

  const activeRuns = (totalByStatus['PENDING'] ?? 0) + (totalByStatus['RUNNING'] ?? 0);
  bundle.evalActiveRuns.set(activeRuns);

  const total = pool.totalCount;
  const idle = pool.idleCount;
  const waiting = pool.waitingCount;
  const max = typeof pool.options.max === 'number' && pool.options.max > 0 ? pool.options.max : 10;
  const active = Math.max(0, total - idle);
  const utilizationRatio = Number((active / max).toFixed(4));

  bundle.dbPoolTotalConnections.set(total);
  bundle.dbPoolIdleConnections.set(idle);
  bundle.dbPoolActiveConnections.set(active);
  bundle.dbPoolWaitingClients.set(waiting);
  bundle.dbPoolUtilizationRatio.set(utilizationRatio);

  return {
    totalByStatus,
    activeRuns,
    dbPool: {
      total,
      idle,
      active,
      waiting,
      max,
      utilizationRatio,
    },
  };
}

/** 渲染 Prometheus `text/plain; version=0.0.4; charset=utf-8` 指标文本与 Content-Type。 */
export async function renderPrometheusMetrics(): Promise<{
  readonly body: string;
  readonly contentType: string;
}> {
  await refreshDynamicMetrics();
  const bundle = getBundle();
  return {
    body: await bundle.register.metrics(),
    contentType: bundle.register.contentType,
  };
}

function readSingleMetricValue(
  metrics: Awaited<ReturnType<Registry['getMetricsAsJSON']>>,
  name: string,
): number | null {
  const found = metrics.find((m) => m.name === name);
  const first = found?.values[0];
  return typeof first?.value === 'number' && Number.isFinite(first.value) ? first.value : null;
}

/** 采集结构化 JSON 快照（供 `Accept: application/json` 监控消费）。 */
export async function collectMetricsJson(): Promise<{
  readonly timestamp: string;
  readonly process: {
    readonly cpuUserSecondsTotal: number;
    readonly cpuSystemSecondsTotal: number;
    readonly heapSizeUsedBytes: number;
    readonly heapSizeTotalBytes: number;
    readonly rssBytes: number;
  };
  readonly evalRuns: {
    readonly totalByStatus: Record<string, number>;
    readonly activeRuns: number;
  };
  readonly http: {
    readonly requestsTotal: number;
    readonly durationP95Seconds: number | null;
    readonly buckets: { le: string; count: number }[];
  };
  readonly dbPool: {
    readonly total: number;
    readonly idle: number;
    readonly active: number;
    readonly waiting: number;
    readonly max: number;
    readonly utilizationRatio: number;
  };
}> {
  const dynamicState = await refreshDynamicMetrics();
  const bundle = getBundle();
  const allMetrics = await bundle.register.getMetricsAsJSON();

  const cpuUsage = process.cpuUsage();
  const mem = process.memoryUsage();

  const cpuUserSecondsTotal =
    readSingleMetricValue(allMetrics, 'process_cpu_user_seconds_total') ??
    Number((cpuUsage.user / 1_000_000).toFixed(6));
  const cpuSystemSecondsTotal =
    readSingleMetricValue(allMetrics, 'process_cpu_system_seconds_total') ??
    Number((cpuUsage.system / 1_000_000).toFixed(6));
  const heapSizeUsedBytes =
    readSingleMetricValue(allMetrics, 'nodejs_heap_size_used_bytes') ?? mem.heapUsed;
  const heapSizeTotalBytes =
    readSingleMetricValue(allMetrics, 'nodejs_heap_size_total_bytes') ?? mem.heapTotal;
  const rssBytes = readSingleMetricValue(allMetrics, 'process_resident_memory_bytes') ?? mem.rss;

  const bucketCounts = new Map<string, number>();
  const histMetric = allMetrics.find((m) => m.name === 'http_request_duration_seconds');
  if (histMetric !== undefined) {
    for (const v of histMetric.values) {
      const mName = (v as { metricName?: string }).metricName;
      if (mName !== 'http_request_duration_seconds_bucket') continue;
      const le = v.labels['le'];
      if (le === undefined) continue;
      const leStr = String(le);
      bucketCounts.set(leStr, (bucketCounts.get(leStr) ?? 0) + Math.trunc(v.value));
    }
  }

  const buckets = [...bucketCounts.entries()].map(([le, count]) => ({ le, count }));

  return {
    timestamp: new Date().toISOString(),
    process: {
      cpuUserSecondsTotal,
      cpuSystemSecondsTotal,
      heapSizeUsedBytes,
      heapSizeTotalBytes,
      rssBytes,
    },
    evalRuns: {
      totalByStatus: dynamicState.totalByStatus,
      activeRuns: dynamicState.activeRuns,
    },
    http: {
      requestsTotal: bundle.requestsTotal,
      durationP95Seconds: computeP95(bundle.durationRing),
      buckets,
    },
    dbPool: dynamicState.dbPool,
  };
}
