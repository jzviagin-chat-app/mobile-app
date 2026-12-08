import { newTraceparent, traceIdOf, type RandomSource } from './trace';

const TRACEPARENT = /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/;

const fixedRandom: RandomSource = {
  uuid: () => '0190f1a2-3b4c-4d5e-8f60-718293a4b5c6',
  bytes: (count) => Uint8Array.from({ length: count }, (_, i) => i * 17),
};

describe('newTraceparent', () => {
  it('is version 00, the UUID without dashes, 8 bytes as hex, sampled', () => {
    expect(newTraceparent(fixedRandom)).toBe(
      '00-0190f1a23b4c4d5e8f60718293a4b5c6-0011223344556677-01',
    );
  });

  it('writes small bytes with two digits', () => {
    const value = newTraceparent({
      ...fixedRandom,
      bytes: (count) => new Uint8Array(count).fill(5),
    });
    expect(value).toMatch(/-0505050505050505-01$/);
  });

  it('has the W3C format with the secure random source', () => {
    expect(newTraceparent()).toMatch(TRACEPARENT);
  });

  it('is new every time', () => {
    const first = newTraceparent();
    const second = newTraceparent();
    expect(traceIdOf(first)).not.toBe(traceIdOf(second));
    expect(first.split('-')[2]).not.toBe(second.split('-')[2]);
  });
});

describe('traceIdOf', () => {
  it('returns the trace id part', () => {
    expect(traceIdOf('00-0190f1a23b4c4d5e8f60718293a4b5c6-0011223344556677-01')).toBe(
      '0190f1a23b4c4d5e8f60718293a4b5c6',
    );
  });
});
