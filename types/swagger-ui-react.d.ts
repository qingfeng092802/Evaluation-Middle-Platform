declare module 'swagger-ui-react' {
  import type * as React from 'react';

  export interface SwaggerUIProps {
    readonly spec?: Record<string, unknown> | string;
    readonly url?: string;
    readonly docExpansion?: 'list' | 'full' | 'none';
    readonly defaultModelsExpandDepth?: number;
    readonly defaultModelExpandDepth?: number;
    readonly filter?: boolean | string;
    readonly displayRequestDuration?: boolean;
    readonly tryItOutEnabled?: boolean;
    readonly persistAuthorization?: boolean;
    readonly withCredentials?: boolean;
    readonly deepLinking?: boolean;
  }

  const SwaggerUI: React.ComponentType<SwaggerUIProps>;
  export default SwaggerUI;
}
