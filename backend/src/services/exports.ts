import PDFDocument from 'pdfkit';
import { formatDateTime } from '../lib/tz.js';
import type { OccurrenceDto } from './occurrences.js';

export interface ProofScan {
  id: string;
  scanned_at: string;
  synced_at: string;
  room_name: string;
  floor: number;
  staff_name: string;
  checklist: { label: string; checked: boolean }[];
  has_photo: boolean;
}

export interface ProofData {
  title: string;
  roomLabel: string;
  periodLabel: string;
  generatedAt: string;
  timezone: string;
  scans: ProofScan[];
  overdue: OccurrenceDto[];
  chain: { valid: boolean; checked: number; head_hash?: string; broken_at_id?: number; reason?: string };
}

/**
 * Spreadsheet formula guard: cells that start with = + - @ (or tab / CR) are executed as
 * formulas by Excel/Sheets. Prefix them with an apostrophe so they stay text.
 */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildCsv(data: ProofData): string {
  const tz = data.timezone;
  const lines: string[] = [];
  const row = (...cells: unknown[]): void => void lines.push(cells.map(csvCell).join(','));
  row('record', 'scan_id', 'room', 'floor', 'staff', 'scanned_at_local', 'scanned_at_utc', 'synced_at_utc', 'checklist_done', 'checklist_total', 'photo', 'window', 'status');
  for (const s of data.scans) {
    row(
      'cleaning', s.id, s.room_name, s.floor, s.staff_name,
      formatDateTime(Date.parse(s.scanned_at), tz), s.scanned_at, s.synced_at,
      s.checklist.filter((c) => c.checked).length, s.checklist.length, s.has_photo ? 'yes' : 'no', '', 'done',
    );
  }
  for (const o of data.overdue) {
    row('missed', o.scan_id ?? '', o.room_name, o.floor, o.staff_name ?? '', '', '', '', '', '', '', `${o.date} ${o.window_start}-${o.window_end}`, 'overdue');
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function buildPdf(data: ProofData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: data.title, Author: 'OrderKing Cleaning Plan Manager' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const tz = data.timezone;
    doc.fontSize(20).fillColor('#0f172a').text('Cleaning proof report');
    doc.moveDown(0.3).fontSize(10).fillColor('#475569');
    doc.text(`Room: ${data.roomLabel}`);
    doc.text(`Period: ${data.periodLabel}`);
    doc.text(`Generated: ${formatDateTime(Date.parse(data.generatedAt), tz)} (${tz})`);
    doc.moveDown(0.5);

    doc.fontSize(10).fillColor(data.chain.valid ? '#047857' : '#b91c1c').text(
      data.chain.valid
        ? `Audit chain verified at export time: ${data.chain.checked} entries, head ${data.chain.head_hash?.slice(0, 16)}...`
        : `AUDIT CHAIN BROKEN at entry #${data.chain.broken_at_id}: ${data.chain.reason}`,
    );
    doc.moveDown();

    doc.fontSize(13).fillColor('#0f172a').text(`Confirmed cleanings (${data.scans.length})`);
    doc.moveDown(0.3).fontSize(9).fillColor('#0f172a');
    if (data.scans.length === 0) doc.fillColor('#64748b').text('No cleanings in this period.');
    for (const s of data.scans) {
      if (doc.y > 760) doc.addPage();
      const done = s.checklist.filter((c) => c.checked).length;
      doc.fillColor('#0f172a').text(`${formatDateTime(Date.parse(s.scanned_at), tz)}  -  ${s.room_name} (floor ${s.floor})  -  ${s.staff_name}`, { continued: false });
      doc.fillColor('#64748b').text(`   checklist ${done}/${s.checklist.length}  |  photo: ${s.has_photo ? 'yes' : 'no'}  |  scan ${s.id}`);
      doc.moveDown(0.25);
    }

    doc.moveDown().fontSize(13).fillColor('#0f172a').text(`Missed cleanings (${data.overdue.length})`);
    doc.moveDown(0.3).fontSize(9);
    if (data.overdue.length === 0) doc.fillColor('#64748b').text('None.');
    for (const o of data.overdue) {
      if (doc.y > 760) doc.addPage();
      doc.fillColor('#b91c1c').text(`${o.date}  ${o.window_start}-${o.window_end}  -  ${o.room_name} (floor ${o.floor})  -  ${o.staff_name ?? 'unassigned'}`);
    }
    doc.end();
  });
}
