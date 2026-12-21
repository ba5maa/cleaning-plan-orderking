import { HttpError } from './errors.js';
import { addDays, parseLocalDate, startOfLocalDayMs } from './tz.js';

/**
 * Resolve a from/to filter into [fromIso, toIso). A plain date means the whole local day in
 * APP_TIMEZONE (`to` inclusive); a full ISO datetime is used as given.
 */
export function resolvePeriod(from: string | undefined, to: string | undefined, tz: string): { fromIso?: string; toIso?: string } {
  const out: { fromIso?: string; toIso?: string } = {};
  if (from) out.fromIso = new Date(from.length === 10 ? startOfLocalDayMs(parseLocalDate(from), tz) : Date.parse(from)).toISOString();
  if (to) out.toIso = new Date(to.length === 10 ? startOfLocalDayMs(addDays(parseLocalDate(to), 1), tz) : Date.parse(to)).toISOString();
  if (out.fromIso && out.toIso && out.fromIso >= out.toIso) throw new HttpError(400, '`from` must be before `to`', 'invalid_period');
  return out;
}
