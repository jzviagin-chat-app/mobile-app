/* eslint-disable no-console -- the one place allowed to write to the console */

// App logging. Rule: never log tokens, SMS codes or full phone numbers. Callers pass a short message and a
// small object of fields; both are masked as a safety net, in two ways:
// - the message is free text: phone numbers and token-like strings are masked wherever they appear in it;
// - each field value is judged whole (never searched inside): an id is kept, a phone number masked, a
//   token-like value redacted, anything else kept. Numbers and booleans are judged as text too.
// Ids (trace ids, UUIDs) are not secrets and are only useful unmasked (searched for in Grafana), so they
// belong in fields: in the message a token or phone rule could catch them, or part of them.

const PHONE_SHAPE = String.raw`\+?\d[\d\s-]{7,}\d`;
// A JWT (header.payload[.signature]) or any long opaque base64url value (refresh / registration tokens).
const TOKEN_SHAPE = String.raw`[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]{8,}){1,2}|[A-Za-z0-9_-]{24,}`;

// Anywhere in a text (the message).
const PHONE = new RegExp(PHONE_SHAPE, 'g');
const LONG_TOKEN = new RegExp(TOKEN_SHAPE, 'g');
// The whole value (a field).
const WHOLE_PHONE = new RegExp(`^(?:${PHONE_SHAPE})$`);
const WHOLE_TOKEN = new RegExp(`^(?:${TOKEN_SHAPE})$`);
// A W3C trace id (32 hex digits) or a UUID.
const WHOLE_ID = /^(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** +972501234567 → +97250***4567; fewer than 9 digits are left as they are. */
function maskPhone(match: string): string {
  const digits = match.replace(/\D/g, '');
  const plus = match.startsWith('+') ? '+' : '';
  if (digits.length < 9) return match;
  return `${plus}${digits.slice(0, 5)}***${digits.slice(-4)}`;
}

/** Masks phone numbers (+97250***4567) and long token-like strings in free text. */
export function mask(text: string): string {
  return text.replace(LONG_TOKEN, '[redacted]').replace(PHONE, maskPhone);
}

type Fields = Record<string, string | number | boolean | null | undefined>;
type CleanFields = Record<string, string | null | undefined>;

/** One field value, judged whole: an id is kept, a phone number masked, a token redacted, the rest kept. */
function cleanValue(value: Fields[string]): CleanFields[string] {
  if (value == null) return value;
  const text = String(value);
  if (WHOLE_ID.test(text)) return text;
  if (WHOLE_PHONE.test(text)) return maskPhone(text);
  if (WHOLE_TOKEN.test(text)) return '[redacted]';
  return text;
}

function clean(fields?: Fields): CleanFields | undefined {
  if (!fields) return undefined;
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, cleanValue(value)]));
}

export const log = {
  debug(message: string, fields?: Fields) {
    if (__DEV__) console.debug(mask(message), clean(fields) ?? '');
  },
  info(message: string, fields?: Fields) {
    console.info(mask(message), clean(fields) ?? '');
  },
  warn(message: string, fields?: Fields) {
    console.warn(mask(message), clean(fields) ?? '');
  },
  error(message: string, fields?: Fields) {
    console.error(mask(message), clean(fields) ?? '');
  },
};
