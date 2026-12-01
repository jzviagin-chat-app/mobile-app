import { isOnline } from './network-state';

describe('isOnline', () => {
  it.each([
    [{ type: 'WIFI', isConnected: true }, true],
    [{ type: 'CELLULAR', isConnected: true }, true],
    [{ type: 'NONE', isConnected: false }, false],
    [{ type: 'UNKNOWN', isConnected: false }, true], // unknown: don't block
    [{ isConnected: false }, false],
    [{}, true],
  ] as const)('%j → %s', (state, expected) => {
    expect(isOnline(state as Parameters<typeof isOnline>[0])).toBe(expected);
  });
});
