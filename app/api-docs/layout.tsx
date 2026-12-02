import type { Metadata } from 'next';
import type * as React from 'react';
import 'swagger-ui-react/swagger-ui.css';

export const metadata: Metadata = { title: 'API 文档' };

export default function ApiDocsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>): React.ReactElement {
  return <>{children}</>;
}
