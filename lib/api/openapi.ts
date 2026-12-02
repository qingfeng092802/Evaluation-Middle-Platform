import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import yaml from 'js-yaml';

const HTTP_METHODS = new Set([
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'options',
  'head',
  'trace',
]);

export interface OpenApiSummary {
  readonly title: string;
  readonly version: string;
  readonly specVersion: string;
  readonly pathCount: number;
  readonly operationCount: number;
  readonly schemaCount: number;
  readonly tagCount: number;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 读取并解析仓库唯一的 OpenAPI 契约骨架（`contracts/openapi.yaml`）。
 *
 * 通过 `JSON.parse(JSON.stringify(...))` 归一为纯 JSON 对象，确保可安全从
 * Next.js Server Component 作为 props 序列化传给客户端渲染器。
 */
export async function loadOpenApiSpec(
  rootDir: string = process.cwd(),
): Promise<Record<string, unknown>> {
  const filePath = resolve(rootDir, 'contracts', 'openapi.yaml');
  const rawYaml = await readFile(filePath, 'utf8');
  const parsed = yaml.load(rawYaml);
  if (!isPlainRecord(parsed) || typeof parsed['openapi'] !== 'string' || !isPlainRecord(parsed['paths'])) {
    throw new Error('contracts/openapi.yaml 缺少合法的 openapi 或 paths 定义');
  }
  return JSON.parse(JSON.stringify(parsed)) as Record<string, unknown>;
}

/** 提取 `/api-docs` 顶栏遥测条所需的统计摘要。 */
export function summarizeOpenApiSpec(spec: Record<string, unknown>): OpenApiSummary {
  const info = isPlainRecord(spec['info']) ? spec['info'] : {};
  const paths = isPlainRecord(spec['paths']) ? spec['paths'] : {};
  const components = isPlainRecord(spec['components']) ? spec['components'] : {};
  const schemas = isPlainRecord(components['schemas']) ? components['schemas'] : {};
  const tags = Array.isArray(spec['tags']) ? spec['tags'] : [];

  const pathEntries = Object.values(paths);
  let operationCount = 0;
  for (const item of pathEntries) {
    if (!isPlainRecord(item)) continue;
    for (const key of Object.keys(item)) {
      if (HTTP_METHODS.has(key.toLowerCase())) {
        operationCount += 1;
      }
    }
  }

  return {
    title: typeof info['title'] === 'string' ? info['title'] : 'Evaluation Middle Platform API',
    version: typeof info['version'] === 'string' ? info['version'] : '0.1.0',
    specVersion: typeof spec['openapi'] === 'string' ? spec['openapi'] : '3.1.0',
    pathCount: pathEntries.length,
    operationCount,
    schemaCount: Object.keys(schemas).length,
    tagCount: tags.length,
  };
}
