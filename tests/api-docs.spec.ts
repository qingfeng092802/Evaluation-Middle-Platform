import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadOpenApiSpec, summarizeOpenApiSpec } from '../lib/api/openapi.js';
import { NAV_SECTIONS } from '../lib/ui/nav.js';
import { AppShellWithTheme } from '../components/shell/app-shell';
import { ApiDocsViewer } from '../components/api-docs/swagger-viewer';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('OpenAPI 契约加载与统计（lib/api/openapi）', () => {
  it('能无错解析 contracts/openapi.yaml 并可安全序列化给客户端', async () => {
    const spec = await loadOpenApiSpec(ROOT);
    expect(spec['openapi']).toBe('3.1.0');
    expect(typeof (spec['info'] as Record<string, unknown>)?.['title']).toBe('string');
    expect(spec['paths']).toBeTypeOf('object');
    expect(() => JSON.stringify(spec)).not.toThrow();

    const summary = summarizeOpenApiSpec(spec);
    expect(summary.title).toContain('Evaluation Middle Platform');
    expect(summary.version).toBe('0.1.0');
    expect(summary.specVersion).toBe('3.1.0');
    expect(summary.pathCount).toBeGreaterThanOrEqual(40);
    expect(summary.operationCount).toBeGreaterThanOrEqual(45);
    expect(summary.schemaCount).toBeGreaterThanOrEqual(60);
    expect(summary.tagCount).toBeGreaterThanOrEqual(10);
  });
});

describe('顶栏 API 文档入口（不破坏侧栏 4 分区硬约束）', () => {
  it('NAV_SECTIONS 仍严格保持 4 个分区', () => {
    expect(NAV_SECTIONS).toHaveLength(4);
  });

  it('AppShellWithTheme 顶栏渲染 /api-docs 链接与 Book SVG 图标', () => {
    const html = renderToStaticMarkup(
      React.createElement(AppShellWithTheme, {
        breadcrumbs: [{ label: 'API 文档', href: '/api-docs' }],
        children: React.createElement('div', null, 'body'),
      }),
    );
    expect(html).toContain('href="/api-docs"');
    expect(html).toContain('API 文档');
    expect(html).toContain('<svg');
  });
});

describe('/api-docs Dark Console 视图组件', () => {
  it('渲染 OpenAPI 遥测摘要与 Dark Console 容器且符合 AS-2 禁令', async () => {
    const spec = await loadOpenApiSpec(ROOT);
    const summary = summarizeOpenApiSpec(spec);
    const html = renderToStaticMarkup(
      React.createElement(ApiDocsViewer, { spec, summary }),
    );

    expect(html).toContain('eval-swagger');
    expect(html).toContain(summary.specVersion);
    expect(html).toContain(String(summary.pathCount));
    expect(html).toContain(String(summary.schemaCount));
    expect(html).toContain('num-mono');
    expect(html).not.toMatch(/\bstyle="/i);
  });
});

describe('Quickstart 一键启动脚本契约', () => {
  it('quickstart.ps1 与 quickstart.sh 存在、无 CRLF 破坏且含完整六步流程', async () => {
    const ps1 = await readFile(resolve(ROOT, 'quickstart.ps1'), 'utf8');
    const sh = await readFile(resolve(ROOT, 'quickstart.sh'), 'utf8');

    expect(sh).not.toContain('\r');
    for (const content of [ps1, sh]) {
      expect(content).toContain('docker info');
      expect(content).toContain('.env.example');
      expect(content).toContain('docker compose up -d db');
      expect(content).toContain('db:migrate');
      expect(content).toContain('db:seed');
      expect(content).toContain('dev:all');
    }
  });
});
