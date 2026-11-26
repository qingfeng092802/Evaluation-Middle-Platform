import type { Metadata } from 'next';
import type * as React from 'react';

export const metadata: Metadata = { title: '算子库' };

export default function EvaluatorsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>): React.ReactElement {
  return <>{children}</>;
}
