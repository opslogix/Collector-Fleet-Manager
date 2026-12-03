import { QueryClient } from '@tanstack/react-query';
import { ConnectError } from '@connectrpc/connect';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        // Don't hammer the backend on deterministic failures.
        if (error instanceof ConnectError && [3, 5, 7, 16].includes(error.code)) {
          return false;
        }
        return failureCount < 2;
      },
    },
  },
});

/** Human-readable message for an API error. */
export function errorMessage(error: unknown): string {
  if (error instanceof ConnectError) {
    return error.rawMessage || error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
