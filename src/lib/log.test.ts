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
      attempts: 2,
    });
  });
});

describe('log: traceId', () => {
  const traceId = '0190f1a23b4c4d5e8f60718293a4b5c6';

  it('keeps a W3C trace id in the traceId field', () => {
    const spy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    log.info('call', { traceId });
    expect(spy).toHaveBeenCalledWith('call', { traceId });
  });

  it('masks the same value in any other field or in the message', () => {
    const spy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    log.info(`call ${traceId}`, { other: traceId });
    expect(spy).toHaveBeenCalledWith('call [redacted]', { other: '[redacted]' });
  });

  it('masks a token passed as traceId', () => {
    const spy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    log.info('call', { traceId: 'Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0' });
    expect(spy).toHaveBeenCalledWith('call', { traceId: '[redacted]' });
  });
});
