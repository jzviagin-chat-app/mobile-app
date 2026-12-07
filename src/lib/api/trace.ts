import { getRandomValues, randomUUID } from 'expo-crypto';

// W3C Trace Context (https://www.w3.org/TR/trace-context/): every call to auth-service carries a
// `traceparent` header, so one request can be followed in Grafana by its trace id: HAProxy's access log,
// auth-service's spans in Tempo and its log lines. The app sends no spans of its own (later: app
// observability), so Tempo shows the app's span as missing.

/** Where the random ids come from: secure random on the phone, a fake in tests. */
export type RandomSource = {
  /** A UUID v4 in lowercase, with dashes. */
  uuid: () => string;
  /** `count` random bytes. */
  bytes: (count: number) => Uint8Array;
};

const secureRandom: RandomSource = {
  uuid: randomUUID,
  bytes: (count) => getRandomValues(new Uint8Array(count)),
};

/**
 * A new `traceparent` value: `00-<trace id>-<span id>-01`.
 * - trace id: 32 hex digits, a random UUID without its dashes;
 * - span id: 16 hex digits from 8 random bytes;
 * - `01` = sampled: auth-service records a trace only when its caller's is sampled.
 */
export function newTraceparent(random: RandomSource = secureRandom): string {
  const traceId = random.uuid().replaceAll('-', '');
  const spanId = Array.from(random.bytes(8), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `00-${traceId}-${spanId}-01`;
}

/** The trace id inside a `traceparent` value (the part to search for in Grafana). */
export function traceIdOf(traceparent: string): string {
  return traceparent.split('-')[1] ?? '';
}
