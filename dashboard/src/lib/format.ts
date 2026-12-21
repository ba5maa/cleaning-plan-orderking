export const TZ = import.meta.env.VITE_APP_TIMEZONE ?? 'Africa/Cairo';

const dt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const tm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const fmtDateTime = (iso: string): string => dt.format(new Date(iso));
export const fmtTime = (iso: string): string => tm.format(new Date(iso));

/** Local calendar date (YYYY-MM-DD) in the app timezone. */
export function localDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
}
export function daysAgo(n: number): string {
  return localDate(new Date(Date.now() - n * 86_400_000));
}

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function describeFrequency(f: string, days: number[] | null): string {
  if (f === 'daily') return 'Every day';
  if (f === 'weekdays') return 'Mon – Fri';
  return (days ?? []).map((d) => DAY_NAMES[d - 1]).join(', ');
}

export const qrPayload = (roomId: string, token: string): string => `orderking://room/${roomId}/${token}`;
