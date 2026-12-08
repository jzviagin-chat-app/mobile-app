import { ApiError, createAuthApi, NetworkError } from '.';

const device = { platform: 'android', name: 'Test S22' } as const;

/** A fake fetch that records requests and answers with the given response. */
function fakeFetch(answer: () => Response | Promise<Response>) {
  const requests: { url: string; method: string; body: unknown; auth: string | null }[] = [];
  const traceparents: (string | null)[] = [];
  const fetch = jest.fn(async (input: RequestInfo | URL) => {
    const request = input as Request;
    traceparents.push(request.headers.get('traceparent'));
    const text = await request.text();
    requests.push({
      url: request.url,
      method: request.method,
      body: text ? JSON.parse(text) : undefined,
      auth: request.headers.get('authorization'),
    });
    return answer();
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, requests, traceparents };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

const api = (fetch: typeof globalThis.fetch, timeoutMs?: number) =>
  createAuthApi({ baseUrl: 'https://auth.test', fetch, timeoutMs });

describe('createAuthApi', () => {
  it.each([
    ['ip_hour', { limit: 'ip_hour' }],
    ['phone_day', { limit: 'phone_day' }],
    ['an unknown name', {}],
    ['a wrong type', {}],
    ['null', {}],
  ])('requestCode reads the limit of a long wait in the 202 (%s)', async (_case, expected) => {
    const odd: Record<string, unknown> = {
      'an unknown name': 'moon',
      'a wrong type': 7,
      null: null,
    };
    const limit = _case in odd ? odd[_case] : _case;
    const { fetch } = fakeFetch(() =>
      json(202, { resend_after_seconds: 3000, expires_in_seconds: 300, limit }),
    );
    await expect(api(fetch).requestCode('+972502345678')).resolves.toEqual({
      resend_after_seconds: 3000,
      expires_in_seconds: 300,
      ...expected,
    });
  });

  it('requestCode posts the phone and returns the timers', async () => {
    const { fetch, requests } = fakeFetch(() =>
      json(202, { resend_after_seconds: 60, expires_in_seconds: 300 }),
    );
    await expect(api(fetch).requestCode('+972502345678')).resolves.toEqual({
      resend_after_seconds: 60,
      expires_in_seconds: 300,
    });
    expect(requests).toEqual([
      {
        url: 'https://auth.test/auth/otp/request',
        method: 'POST',
        body: { phone: '+972502345678' },
        auth: null,
      },
    ]);
  });

  it('verifyCode sends phone, code and device', async () => {
    const { fetch, requests } = fakeFetch(() =>
      json(200, { status: 'registration_required', registration_token: 'r', expires_in: 600 }),
    );
    const result = await api(fetch).verifyCode('+972502345678', '123456', device);
    expect(result.status).toBe('registration_required');
    expect(requests[0]?.body).toEqual({ phone: '+972502345678', code: '123456', device });
  });

  it('register sends the registration token and display name', async () => {
    const tokens = {
      status: 'logged_in',
      access_token: 'a',
      token_type: 'Bearer',
      expires_in: 900,
      refresh_token: 'r',
    };
    const { fetch, requests } = fakeFetch(() => json(201, tokens));
    await expect(api(fetch).register('reg', 'Jacob', device)).resolves.toEqual(tokens);
    expect(requests[0]?.body).toEqual({
      registration_token: 'reg',
      display_name: 'Jacob',
      device,
    });
  });

  it('logout sends the access token as a Bearer header', async () => {
    const { fetch, requests } = fakeFetch(() => new Response(null, { status: 204 }));
    await api(fetch).logout('access-1');
    expect(requests[0]).toMatchObject({
      url: 'https://auth.test/auth/logout',
      auth: 'Bearer access-1',
    });
  });

  it('listDevices sends the access token and returns the devices', async () => {
    const phone = {
      id: '0190f1a2-0000-7000-8000-000000000001',
      platform: 'android',
      name: 'Galaxy S22',
      role: 'primary',
      created_at: '2026-11-03T10:00:00Z',
      last_seen_at: '2026-12-01T12:03:00Z',
      current: true,
    };
    const { fetch, requests } = fakeFetch(() => json(200, { devices: [phone] }));
    await expect(api(fetch).listDevices('access-1')).resolves.toEqual([phone]);
    expect(requests[0]).toMatchObject({
      url: 'https://auth.test/auth/devices',
      method: 'GET',
      auth: 'Bearer access-1',
    });
  });

  it('removeDevice deletes the device with the access token', async () => {
    const { fetch, requests } = fakeFetch(() => new Response(null, { status: 204 }));
    await api(fetch).removeDevice('access-1', 'tablet-1');
    expect(requests[0]).toMatchObject({
      url: 'https://auth.test/auth/devices/tablet-1',
      method: 'DELETE',
      auth: 'Bearer access-1',
    });
  });

  it('turns an error body into ApiError with its code', async () => {
    const { fetch } = fakeFetch(() =>
      json(400, { error: 'invalid_code', message: 'Wrong code, 4 tries left' }),
    );
    const error = await api(fetch)
      .verifyCode('+972502345678', '000000', device)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: 'invalid_code' });
    expect((error as Error).message).not.toContain('tries'); // never the server's text
  });

  it('reads Retry-After on 429', async () => {
    const { fetch } = fakeFetch(() =>
      json(429, { error: 'rate_limited', message: 'Slow down' }, { 'Retry-After': '42' }),
    );
    await expect(api(fetch).requestCode('+972502345678')).rejects.toMatchObject({
      code: 'rate_limited',
      retryAfterSeconds: 42,
    });
  });

  // The exact answers from auth-service#14 (local ENVIRONMENT=dev server).
  it('reads the 429 limit and wait from the body', async () => {
    const { fetch } = fakeFetch(() =>
      json(
        429,
        {
          error: 'rate_limited',
          message: 'Too many code requests; try again later',
          limit: 'phone_hour',
          retry_after_seconds: 3599,
        },
        { 'Retry-After': '3599' },
      ),
    );
    const error = (await api(fetch)
      .requestCode('+972502345678')
      .catch((e: unknown) => e)) as ApiError;
    expect(error.details).toEqual({ limit: 'phone_hour', retryAfterSeconds: 3599 });
  });

  it.each([
    [
      {
        error: 'invalid_code',
        message: 'Wrong code; 4 attempts left',
        attempts_left: 4,
        resend_after_seconds: 60,
      },
      { attemptsLeft: 4, resendAfterSeconds: 60 },
    ],
    [
      { error: 'too_many_attempts', message: 'Too many wrong tries', resend_after_seconds: 60 },
      { resendAfterSeconds: 60 },
    ],
    [
      {
        error: 'code_expired',
        message: "This code can't be used anymore",
        resend_after_seconds: 0,
      },
      { resendAfterSeconds: 0 },
    ],
  ])('reads the verify error fields of %j', async (body, details) => {
    const { fetch } = fakeFetch(() => json(400, body));
    const error = (await api(fetch)
      .verifyCode('+972502345678', '000000', device)
      .catch((e: unknown) => e)) as ApiError;
    expect(error.code).toBe(body.error);
    expect(error.details).toEqual(details);
  });

  it('drops wrong or unknown field values instead of trusting them', async () => {
    const { fetch } = fakeFetch(() =>
      json(429, {
        error: 'rate_limited',
        limit: 'galaxy_day',
        retry_after_seconds: -5,
        attempts_left: '3',
        resend_after_seconds: 1.5,
      }),
    );
    const error = (await api(fetch)
      .requestCode('+972502345678')
      .catch((e: unknown) => e)) as ApiError;
    expect(error.details).toEqual({});
  });

  it('the daily SMS cap: 503 with Retry-After only in the header', async () => {
    const { fetch } = fakeFetch(() =>
      json(503, { error: 'sms_unavailable', message: "Can't send" }, { 'Retry-After': '2133' }),
    );
    await expect(api(fetch).requestCode('+972502345678')).rejects.toMatchObject({
      code: 'sms_unavailable',
      retryAfterSeconds: 2133,
    });
  });

  it('maps a non-JSON error (e.g. a proxy 502 page) to unknown', async () => {
    const { fetch } = fakeFetch(() => new Response('<html>Bad gateway</html>', { status: 502 }));
    await expect(api(fetch).requestCode('+972502345678')).rejects.toMatchObject({
      status: 502,
      code: 'unknown',
    });
  });

  it('maps an unknown error code to unknown', async () => {
    const { fetch } = fakeFetch(() => json(418, { error: 'teapot', message: '' }));
    await expect(api(fetch).requestCode('+972502345678')).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('reports no connection as NetworkError(offline)', async () => {
    const fetch = jest.fn(() => Promise.reject(new TypeError('Network request failed')));
    const error = await api(fetch as unknown as typeof globalThis.fetch)
      .requestCode('+972502345678')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetworkError);
    expect(error).toMatchObject({ reason: 'offline' });
  });

  it('aborts after the timeout with NetworkError(timeout)', async () => {
    const fetch = jest.fn(
      (input: RequestInfo | URL) =>
        new Promise<Response>((_resolve, reject) => {
          (input as Request).signal.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    await expect(
      api(fetch as unknown as typeof globalThis.fetch, 20).requestCode('+972502345678'),
    ).rejects.toMatchObject({ name: 'NetworkError', reason: 'timeout' });
  });
});

describe('createAuthApi: refreshTokens', () => {
  const loggedIn = {
    status: 'logged_in',
    access_token: 'access-2',
    token_type: 'Bearer',
    expires_in: 900,
    refresh_token: 'refresh-2',
  };

  it('posts the refresh token, without an Authorization header, and returns the new pair', async () => {
    const { fetch, requests } = fakeFetch(() => json(200, loggedIn));
    await expect(api(fetch).refreshTokens('refresh-1')).resolves.toEqual(loggedIn);
    expect(requests).toEqual([
      {
        url: 'https://auth.test/auth/token/refresh',
        method: 'POST',
        body: { refresh_token: 'refresh-1' },
        auth: null,
      },
    ]);
  });

  it.each([
    [401, 'invalid_refresh_token'],
    [403, 'account_blocked'],
    [503, 'tokens_unavailable'],
  ])('maps %i %s to an ApiError', async (status, code) => {
    const { fetch } = fakeFetch(() => json(status, { error: code, message: 'no' }));
    await expect(api(fetch).refreshTokens('refresh-1')).rejects.toEqual(
      new ApiError(status, code as never),
    );
  });
});

describe('createAuthApi: traceparent', () => {
  const TRACEPARENT = /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/;
  const loggedIn = {
    status: 'logged_in',
    access_token: 'access-2',
    token_type: 'Bearer',
    expires_in: 900,
    refresh_token: 'refresh-2',
  };

  /** One fake answer that fits every call (the body is only parsed by calls that read it). */
  const answer = () =>
    json(200, {
      ...loggedIn,
      resend_after_seconds: 60,
      expires_in_seconds: 300,
      devices: [],
    });

  const everyCall: [string, (auth: ReturnType<typeof api>) => Promise<unknown>][] = [
    ['requestCode', (a) => a.requestCode('+972502345678')],
    ['verifyCode', (a) => a.verifyCode('+972502345678', '123456', device)],
    ['register', (a) => a.register('reg', 'Jacob', device)],
    ['refreshTokens', (a) => a.refreshTokens('refresh-1')],
    ['logout', (a) => a.logout('access-1')],
    ['listDevices', (a) => a.listDevices('access-1')],
    ['removeDevice', (a) => a.removeDevice('access-1', 'tablet-1')],
  ];

  it.each(everyCall)('%s sends a traceparent header', async (_name, call) => {
    const { fetch, traceparents } = fakeFetch(answer);
    await call(api(fetch));
    expect(traceparents).toHaveLength(1);
    expect(traceparents[0]).toMatch(TRACEPARENT);
  });

  it('sends a new traceparent with every request, also when the same call is repeated', async () => {
    const { fetch, traceparents } = fakeFetch(answer);
    const auth = api(fetch);
    await auth.refreshTokens('refresh-1');
    await auth.refreshTokens('refresh-1');
    await auth.listDevices('access-1');
    expect(new Set(traceparents).size).toBe(3);
  });

  it('keeps the Authorization header next to it', async () => {
    const { fetch, requests, traceparents } = fakeFetch(answer);
    await api(fetch).removeDevice('access-1', 'tablet-1');
    expect(requests[0]?.auth).toBe('Bearer access-1');
    expect(traceparents[0]).toMatch(TRACEPARENT);
  });

  describe('the development log line', () => {
    let debug: jest.SpyInstance;
    beforeEach(() => {
      debug = jest.spyOn(console, 'debug').mockImplementation(() => undefined);
    });
    afterEach(() => debug.mockRestore());

    it('names the call by its path template, the status and the full trace id', async () => {
      const { fetch, traceparents } = fakeFetch(() => new Response(null, { status: 204 }));
      await api(fetch).removeDevice('access-secret-token-123456789', 'tablet-1');
      const traceId = traceparents[0]?.split('-')[1];
      expect(debug).toHaveBeenCalledTimes(1);
      expect(debug).toHaveBeenCalledWith('auth-service call', {
        call: 'DELETE /auth/devices/{device_id}',
        result: '204',
        traceId,
      });
      const line = JSON.stringify(debug.mock.calls);
      expect(line).not.toContain('access-secret-token');
      expect(line).not.toContain('tablet-1');
    });

    it('logs an error status without the body, the phone or the code', async () => {
      const { fetch } = fakeFetch(() =>
        json(400, { error: 'invalid_code', message: 'Wrong code' }),
      );
      await api(fetch)
        .verifyCode('+972502345678', '123456', device)
        .catch(() => undefined);
      expect(debug).toHaveBeenCalledWith('auth-service call', {
        call: 'POST /auth/otp/verify',
        result: '400',
        traceId: expect.stringMatching(/^[0-9a-f]{32}$/),
      });
      const line = JSON.stringify(debug.mock.calls);
      expect(line).not.toContain('502345678');
      expect(line).not.toContain('123456');
      expect(line).not.toContain('invalid_code');
    });

    it('logs offline when there is no answer', async () => {
      const fetch = jest.fn(() => Promise.reject(new TypeError('Network request failed')));
      await api(fetch as unknown as typeof globalThis.fetch)
        .requestCode('+972502345678')
        .catch(() => undefined);
      expect(debug).toHaveBeenCalledWith('auth-service call', {
        call: 'POST /auth/otp/request',
        result: 'offline',
        traceId: expect.stringMatching(/^[0-9a-f]{32}$/),
      });
    });

    it('logs timeout when the request was aborted', async () => {
      const fetch = jest.fn(
        (input: RequestInfo | URL) =>
          new Promise<Response>((_resolve, reject) => {
            (input as Request).signal.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          }),
      );
      await api(fetch as unknown as typeof globalThis.fetch, 20)
        .refreshTokens('refresh-1')
        .catch(() => undefined);
      expect(debug).toHaveBeenCalledWith(
        'auth-service call',
        expect.objectContaining({ call: 'POST /auth/token/refresh', result: 'timeout' }),
      );
    });
  });
});
