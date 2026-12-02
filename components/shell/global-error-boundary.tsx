'use client';

import * as React from 'react';
import { ErrorFallbackView, reportFrontendError } from './error-boundary-view';

interface GlobalErrorBoundaryProps {
  readonly children: React.ReactNode;
}

interface GlobalErrorBoundaryState {
  readonly hasError: boolean;
  readonly digest?: string | undefined;
}

/**
 * React 类组件全局异常边界，兜底客户端子树运行时抛错。
 */
export class GlobalErrorBoundary extends React.Component<
  GlobalErrorBoundaryProps,
  GlobalErrorBoundaryState
> {
  constructor(props: GlobalErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): GlobalErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const digestProp = (error as Error & { digest?: string }).digest;
    if (digestProp !== undefined) {
      this.setState({ digest: digestProp });
    }
    reportFrontendError({
      message: error.message || 'Unhandled React rendering error',
      stack: error.stack ?? null,
      componentStack: info.componentStack ?? null,
      digest: digestProp ?? null,
    });
  }

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <ErrorFallbackView
          digest={this.state.digest}
          onReset={() => {
            this.setState({ hasError: false, digest: undefined });
            if (typeof window !== 'undefined') {
              window.location.reload();
            }
          }}
        />
      );
    }
    return this.props.children;
  }
}
