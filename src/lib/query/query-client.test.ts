import { ApiError, NetworkError, SignedOutError, type ErrorCode } from '@/lib/api';

import { createQueryClient, MAX_RETRIES, shouldRetry } from './query-client';

const apiError = (status: number, code: ErrorCode) => new ApiError(status, code);

describe('shouldRetry', () => {
  it.each([
    ['offline', new NetworkError('offline')],
    ['a timeout', new NetworkError('timeout')],
    ['a 500', apiError(500, 'internal_error')],
    ['a 503', apiError(503, 'tokens_unavailable')],
  ])('retries %s', (_name, error) => {
    expect(shouldRetry(0, error)).toBe(true);
    expect(shouldRetry(MAX_RETRIES - 1, error)).toBe(true);
    expect(shouldRetry(MAX_RETRIES, error)).toBe(false);
  });

  it.each([
    ['a 400', apiError(400, 'invalid_request')],
    ['a 401', apiError(401, 'invalid_token')],
    ['a 403', apiError(403, 'action_not_allowed')],
    ['a 404', apiError(404, 'not_found')],
    ['a sign-out', new SignedOutError()],
    ['a bug', new TypeError('x is undefined')],
  ])('never retries %s', (_name, error) => {
    expect(shouldRetry(0, error)).toBe(false);
  });

  it('is the default of the app QueryClient', () => {
    expect(createQueryClient().getDefaultOptions().queries?.retry).toBe(shouldRetry);
  });
});
