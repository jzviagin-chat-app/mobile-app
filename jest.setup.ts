import '@/root/mobx-config';

// The keyboard library's own mock (no native module in Node).
jest.mock('react-native-keyboard-controller', () =>
  jest.requireActual('react-native-keyboard-controller/jest'),
);

// expo-crypto's native module isn't in Node: the same calls from Node's own Web Crypto.
jest.mock('expo-crypto', () => ({
  randomUUID: () => globalThis.crypto.randomUUID(),
  getRandomValues: (array: Uint8Array<ArrayBuffer>) => globalThis.crypto.getRandomValues(array),
}));
