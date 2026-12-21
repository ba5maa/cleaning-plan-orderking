import { TIMEZONE } from './config';

const opt = (o: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions => ({ timeZone: TIMEZONE, ...o });

export const fmtDate = (iso: string): string => new Date(iso).toLocaleDateString('en-GB', opt({ weekday: 'short', day: 'numeric', month: 'short' }));
export const fmtTime = (iso: string): string => new Date(iso).toLocaleTimeString('en-GB', opt({ hour: '2-digit', minute: '2-digit' }));
export const fmtTimeSec = (iso: string): string => new Date(iso).toLocaleTimeString('en-GB', opt({ hour: '2-digit', minute: '2-digit', second: '2-digit' }));
export const fmtWhen = (iso: string): string => `${fmtDate(iso)} · ${fmtTime(iso)}`;
export const fmtFull = (iso: string): string => `${fmtDate(iso)} · ${fmtTimeSec(iso)}`;

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function frequencyLabel(frequency: string | undefined, days: number[] | null | undefined): string {
  if (frequency === 'daily') return 'Every day';
  if (frequency === 'weekdays') return 'Weekdays (Mon-Fri)';
  if (frequency === 'weekly') return `Weekly: ${(days ?? []).map((d) => DAYS[d - 1] ?? '?').join(', ')}`;
  return '-';
}

/** "5 min ago", "2 h ago", or a date for older. */
export function ago(iso: string, now = Date.now()): string {
  const min = Math.round((now - Date.parse(iso)) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.round(min / 60)} h ago`;
  return fmtWhen(iso);
}

export const errorText = (e: unknown, fallback = 'Please try again'): string => (e instanceof Error ? e.message : fallback);
