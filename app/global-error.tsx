'use client';

import * as React from 'react';
import './globals.css';
import { ErrorFallbackView, reportFrontendError } from '@/components/shell/error-boundary-view';

export default function GlobalError({
  error,
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}): React.ReactElement {
  const reportedRef = React.useRef(false);

  React.useEffect(() => {
    if (reportedRef.current) return;
    reportedRef.current = true;
    reportFrontendError({
      message: error.message || 'Global root runtime error',
      stack: error.stack ?? null,
      digest: error.digest ?? null,
    });
  }, [error]);

  return (
    <html lang="zh-CN" className="dark">
      <body>
        <ErrorFallbackView
          digest={error.digest}
          onReset={() => {
            reset();
          }}
        />
      </body>
    </html>
  );
}
