import * as React from 'react';
import { AppShellWithTheme } from '@/components/shell/app-shell';
import { ApiDocsViewer } from '@/components/api-docs/swagger-viewer';
import { loadOpenApiSpec, summarizeOpenApiSpec } from '@/lib/api/openapi';

export const dynamic = 'force-dynamic';

/**
 * `/api-docs` —— OpenAPI 交互式 API 文档控制台。
 *
 * 直接从服务端读取并解析 `contracts/openapi.yaml`，保持与单一契约源零漂移。
 */
export default async function ApiDocsPage(): Promise<React.ReactElement> {
  const spec = await loadOpenApiSpec();
  const summary = summarizeOpenApiSpec(spec);

  return (
    <AppShellWithTheme breadcrumbs={[{ label: 'API 文档', href: '/api-docs' }]}>
      <ApiDocsViewer spec={spec} summary={summary} />
    </AppShellWithTheme>
  );
}
