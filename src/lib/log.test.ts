import { log, mask } from './log';

describe('mask', () => {
  it('masks E.164 phone numbers', () => {
    expect(mask('login for +972501234567')).toBe('login for +97250***4567');
  });

  it('masks national phone numbers with separators', () => {
    expect(mask('number 050-123-4567')).toBe('number 05012***4567');
  });

  it('redacts token-like strings (JWTs, refresh tokens)', () => {
    const jwt = 'eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJ1c2VyLWlkLTEyMyJ9.c2lnbmF0dXJlLXNpZ25hdHVyZQ';
    expect(mask(`token ${jwt}`)).toBe('token [redacted]');
    expect(mask('refresh Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0')).toBe('refresh [redacted]');
  });

  it('leaves ordinary text and short numbers alone', () => {
    expect(mask('retry in 60 seconds, attempt 3')).toBe('retry in 60 seconds, attempt 3');
  });
});

describe('log', () => {
  it('masks message and string fields before writing', () => {
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    log.warn('otp failed for +972501234567', { phone: '+972501234567', attempts: 2 });
    expect(spy).toHaveBeenCalledWith('otp failed for +97250***4567', {
      phone: '+97250***4567',
      attempts: '2',
    });
  });
});

describe('log: field values are judged whole', () => {
  const traceId = '0190f1a23b4c4d5e8f60718293a4b5c6';
  const uuid = '0190f1a2-3b4c-7d5e-8f60-718293a4b5c6';
  const jwt = 'eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJ1c2VyLWlkLTEyMyJ9.c2lnbmF0dXJlLXNpZ25hdHVyZQ';
  const refresh = 'Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Zm9vYmFy'; // 43 characters, like auth's tokens

  /** The fields object log.info writes for these fields. */
  function logged(fields: Parameters<typeof log.info>[1]) {
    const spy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    log.info('call', fields);
    return spy.mock.calls[0]?.[1];
  }

  it('keeps ids: a trace id, a UUID, an upper-case UUID', () => {
    const fields = { traceId, deviceId: uuid, other: uuid.toUpperCase() };
    expect(logged(fields)).toEqual(fields);
  });

  it('keeps random trace ids and UUIDs whole (a phone-like digit run inside is not masked)', () => {
    for (let i = 0; i < 300; i++) {
      const id = globalThis.crypto.randomUUID();
      const fields = { uuid: id, traceId: id.replaceAll('-', '') };
      expect(logged(fields)).toEqual(fields);
      jest.restoreAllMocks();
    }
  });

  it('masks a phone number, as text and as a number', () => {
    expect(logged({ phone: '+972584654123', digits: 972584654123 })).toEqual({
      phone: '+97258***4123',
      digits: '97258***4123',
    });
  });

  it('redacts tokens: a JWT, a 43-character token, one with a 32-hex run inside', () => {
    expect(logged({ jwt, refresh, mixed: `Zm9vYmFy${traceId}xyz` })).toEqual({
      jwt: '[redacted]',
      refresh: '[redacted]',
      mixed: '[redacted]',
    });
  });

  it('writes numbers and booleans as text, keeps ordinary text, null and undefined', () => {
    expect(
      logged({ status: 200, ok: true, call: 'POST /auth/otp/verify', a: null, b: undefined }),
    ).toEqual({ status: '200', ok: 'true', call: 'POST /auth/otp/verify', a: null, b: undefined });
  });

  it('still masks phones and tokens inside the message', () => {
    const spy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    log.info(`refresh ${refresh} for +972584654123 failed`);
    expect(spy).toHaveBeenCalledWith('refresh [redacted] for +97258***4123 failed', '');
  });
});
