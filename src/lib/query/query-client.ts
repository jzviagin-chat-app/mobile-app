import { QueryClient } from '@tanstack/query-core';

import { ApiError, NetworkError } from '@/lib/api';

/** Retries after the first failure, for the errors worth retrying. */
export const MAX_RETRIES = 2;

/**
 * Retry only what may work a moment later: no answer (offline, timeout) and server errors (5xx). Never a
 * 4xx (the request itself is wrong, or `authorized` already renewed the token after a 401) and never a
 * sign-out (`SignedOutError`: there is no session to retry with).
 */
export function shouldRetry(failureCount: number, error: Error): boolean {
  if (failureCount >= MAX_RETRIES) return false;
  if (error instanceof NetworkError) return true;
  return error instanceof ApiError && error.status >= 500;
}

/**
 * The app's QueryClient. Apart from the retry rule, TanStack's defaults: data is stale at once (`staleTime`
 * 0) and refetched when a screen shows it again, when the app returns to the foreground and when the network
 * returns (`src/lib/query/managers.ts`); unused data is dropped after 5 minutes (`gcTime`). A store sets its
 * own `staleTime` per query when that's too eager.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: shouldRetry } } });
}
