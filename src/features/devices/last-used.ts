export type LastUsed =
  { day: 'today' | 'yesterday'; time: string } | { day: 'date'; date: string; time: string };

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/**
 * "today 14:03", "yesterday 14:03" or "3 Nov 14:03" (the year only when it isn't this year), in the phone's
 * time zone and the app's language. The caller puts the parts into a translated sentence.
 */
export function describeLastUsed(at: number, now: number, language: string): LastUsed {
  const when = new Date(at);
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const time = new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit' }).format(
    when,
  );
  if (sameDay(when, today)) return { day: 'today', time };
  if (sameDay(when, yesterday)) return { day: 'yesterday', time };
  const date = new Intl.DateTimeFormat(language, {
    day: 'numeric',
    month: 'short',
    ...(when.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
  }).format(when);
  return { day: 'date', date, time };
}
