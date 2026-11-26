import type { Metadata } from 'next';
import type * as React from 'react';

export const metadata: Metadata = { title: '成本台账' };

export default function LedgerLayout({
  children,
}: Readonly<{ children: React.ReactNode }>): React.ReactElement {
  return <>{children}</>;
}
