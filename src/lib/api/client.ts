import createClient from 'openapi-fetch';

import { log } from '../log';
import { ApiError, NetworkError, toApiError, toRateLimit, type RateLimit } from './errors';
import type { components, paths } from './schema';
import { newTraceparent, traceIdOf } from './trace';

type Schemas = components['schemas'];
export type DeviceIn = Schemas['DeviceIn'];
export type LoggedIn = Schemas['LoggedInOut'];
export type RegistrationRequired = Schemas['RegistrationRequiredOut'];
/** One of the account's active devices, as GET /auth/devices returns it (`current` = the device asking). */
export type DeviceOut = Schemas['DeviceOut'];
/**
 * The 202 of otp/request. `limit` names the window that set `resend_after_seconds` when it's longer than the
 * cooldown (this code used a window's last slot), as in a 429: `ip_hour` / `ip_day` lock every number on this
 * network. Without it the wait is the number's. An unknown value is dropped (`toRateLimit`).
 */
export type CodeSent = Omit<Schemas['OtpRequestOut'], 'limit'> & { limit?: RateLimit };

export type AuthApiOptions = {
  /** e.g. https://jzviagin-chat-app.158-178-250-154.sslip.io (no trailing slash). */
  baseUrl: string;
  /** Injected in tests. */
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
};

/**
 * The calls the app makes to auth-service, typed from its OpenAPI schema. Every call either returns the
 * success body or throws ApiError (the server said no) / NetworkError (no answer). Every request carries a
 * new W3C `traceparent` header (./trace.ts). Never logs bodies or headers (they carry phone numbers, codes
 * and tokens), only the trace id.
 */
export type AuthApi = ReturnType<typeof createAuthApi>;

export function createAuthApi({ baseUrl, fetch, timeoutMs = 15_000 }: AuthApiOptions) {
  const client = createClient<paths>({
    baseUrl,
    // Resolve fetch per call, so tests and dev tools that replace globalThis.fetch are honoured.
    fetch: (request) => (fetch ?? globalThis.fetch)(request),
  });

  // Runs for every request the client sends (each call, each retry: a new request, a new trace id).
  client.use({
    onRequest({ request }) {
      request.headers.set('traceparent', newTraceparent());
    },
    onResponse({ request, response, schemaPath }) {
      logCall(request, schemaPath, response.status);
    },
    onError({ request, schemaPath }) {
      // No answer at all: our timeout aborted it, or there is no connection.
      logCall(request, schemaPath, request.signal.aborted ? 'timeout' : 'offline');
    },
  });

  /** Runs one request with a timeout, mapping failures to ApiError / NetworkError. */
  async function send<T>(
    call: (signal: AbortSignal) => Promise<{ data?: T; error?: unknown; response: Response }>,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let result: { data?: T; error?: unknown; response: Response };
    try {
      result = await call(controller.signal);
    } catch {
      // fetch rejects only when there is no HTTP answer at all (or when we aborted it).
      throw new NetworkError(controller.signal.aborted ? 'timeout' : 'offline');
    } finally {
      clearTimeout(timer);
    }
    if (!result.response.ok) throw toApiError(result.response, result.error);
    return result.data as T;
  }

  return {
    /** POST /auth/otp/request: sends an SMS code. */
    async requestCode(phone: string): Promise<CodeSent> {
      const sent = await send((signal) =>
        client.POST('/auth/otp/request', { body: { phone }, signal }),
      );
      const { resend_after_seconds, expires_in_seconds } = sent;
      const limit = toRateLimit(sent.limit);
      return limit
        ? { resend_after_seconds, expires_in_seconds, limit }
        : { resend_after_seconds, expires_in_seconds };
    },

    /** POST /auth/otp/verify: logged in (known number) or registration required (new number). */
    verifyCode(
      phone: string,
      code: string,
      device: DeviceIn,
    ): Promise<LoggedIn | RegistrationRequired> {
      return send((signal) =>
        client.POST('/auth/otp/verify', { body: { phone, code, device }, signal }),
      );
    },

    /** POST /auth/register: a new number's display name → account + tokens. */
    register(registrationToken: string, displayName: string, device: DeviceIn): Promise<LoggedIn> {
      return send((signal) =>
        client.POST('/auth/register', {
          body: { registration_token: registrationToken, display_name: displayName, device },
          signal,
        }),
      );
    },

    /**
     * POST /auth/token/refresh: swaps the refresh token for a new pair. Retrying with the same token after a
     * lost reply is safe (auth-service README §7); save the new refresh token before using it.
     */
    refreshTokens(refreshToken: string): Promise<LoggedIn> {
      return send((signal) =>
        client.POST('/auth/token/refresh', { body: { refresh_token: refreshToken }, signal }),
      );
    },

    /** POST /auth/logout: signs this device out (always 204). */
    async logout(accessToken: string): Promise<void> {
      await send((signal) =>
        client.POST('/auth/logout', {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal,
        }),
      );
    },

    /** GET /auth/devices: the account's active devices (only the primary may list them). */
    async listDevices(accessToken: string): Promise<DeviceOut[]> {
      const { devices } = await send((signal) =>
        client.GET('/auth/devices', {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal,
        }),
      );
      return devices;
    },

    /** DELETE /auth/devices/{id}: signs one of the account's other devices out (only the primary may). */
    async removeDevice(accessToken: string, deviceId: string): Promise<void> {
      await send((signal) =>
        client.DELETE('/auth/devices/{device_id}', {
          params: { path: { device_id: deviceId } },
          headers: { Authorization: `Bearer ${accessToken}` },
          signal,
        }),
      );
    },
  };
}

/**
 * Development builds only (log.debug): one line per call, to find it in Grafana by its trace id. The path is
 * the template (`/auth/devices/{device_id}`), never the URL with values; no bodies, no other headers.
 */
function logCall(request: Request, schemaPath: string, result: number | 'offline' | 'timeout') {
  log.debug('auth-service call', {
    call: `${request.method} ${schemaPath}`,
    result,
    traceId: traceIdOf(request.headers.get('traceparent') ?? ''),
  });
}

export { ApiError, NetworkError };
