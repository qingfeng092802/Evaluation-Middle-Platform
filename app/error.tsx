'use client';

import * as React from 'react';
import { ErrorFallbackView, reportFrontendError } from '@/components/shell/error-boundary-view';

export default function AppSegmentError({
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
      message: error.message || 'App segment runtime error',
      stack: error.stack ?? null,
      digest: error.digest ?? null,
    });
  }, [error]);

  return (
    <ErrorFallbackView
      digest={error.digest}
      onReset={() => {
        reset();
      }}
    />
  );
}
