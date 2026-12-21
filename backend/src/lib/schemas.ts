import { z } from 'zod';

export const uuid = z.uuid();
export const timeHHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Use HH:MM (24h)');
export const password = z.string().min(8, 'At least 8 characters').max(72);
export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const personName = z.string().trim().min(1).max(100);

export const checklistSchema = z
  .array(z.object({ label: z.string().trim().min(1).max(120), checked: z.boolean(), note: z.string().trim().max(500).optional() }))
  .max(30)
  .default([]);

export const scanInput = z.object({
  scan_id: uuid,
  qr_token: z.string().min(16).max(256).regex(/^[A-Za-z0-9_-]+$/, 'Invalid QR token'),
  scanned_at: z.iso.datetime({ offset: true }),
  checklist: checklistSchema,
});
export type ScanInput = z.infer<typeof scanInput>;

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});

/** Either a plain local date (YYYY-MM-DD, interpreted in APP_TIMEZONE) or a full ISO instant. */
export const dateOrInstant = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

export const scheduleBody = z.object({
  assigned_to: uuid,
  frequency: z.enum(['daily', 'weekdays', 'weekly']),
  days_of_week: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
  window_start: timeHHMM,
  window_end: timeHHMM,
});

export function checkScheduleShape(s: { frequency: string; days_of_week?: number[] | null; window_start: string; window_end: string }): string | null {
  if (s.window_start.slice(0, 5) === s.window_end.slice(0, 5)) return 'window_start and window_end must differ';
  if (s.frequency === 'weekly' && (!s.days_of_week || s.days_of_week.length === 0)) return 'weekly schedules need days_of_week (1=Mon .. 7=Sun)';
  if (s.frequency !== 'weekly' && s.days_of_week && s.days_of_week.length > 0) return 'days_of_week is only valid for weekly schedules';
  return null;
}
