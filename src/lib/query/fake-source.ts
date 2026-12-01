// For tests: a Source the test drives (src/root/test-deps.ts and the lib/query tests use it).
import type { Source } from './managers';

/** `emit(value)` reaches every subscriber; `listeners` shows who still listens. */
export type FakeSource<T> = Source<T> & {
  emit(value: T): void;
  listeners: Set<(value: T) => void>;
};

export function fakeSource<T>(): FakeSource<T> {
  const listeners = new Set<(value: T) => void>();
  return {
    listeners,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(value) {
      listeners.forEach((listener) => listener(value));
    },
  };
}
