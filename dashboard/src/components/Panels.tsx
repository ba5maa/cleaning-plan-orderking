import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Building2, CalendarClock, CheckCircle2, Copy, ExternalLink, ImageIcon, Printer, ShieldCheck, ShieldX, User, WifiOff, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { describeFrequency, fmtDateTime, qrPayload } from '../lib/format';
import type { OccurrenceFull, RoomDetail, ScanDetail, ScanItem, StaffDetail } from '../lib/types';
import { useToast } from './Toasts';
import { Badge, Button, ErrorState, IconButton, Skeleton, StatusBadge, cx } from './ui';

/**
 * One reusable detail-panel system. Anywhere in the app: `usePanels().open({ type: 'scan', id })`.
 * Panels stack (a scan opens its room, the room opens a staff member...) with a Back button, Esc closes.
 */
export type PanelRef =
  | { type: 'scan'; id: string }
  | { type: 'room'; id: string; focus?: { scheduleId: string; date: string } }
  | { type: 'staff'; id: string };

interface PanelApi {
  open: (p: PanelRef) => void;
  close: () => void;
}
const Ctx = createContext<PanelApi | null>(null);

export function usePanels(): PanelApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('usePanels outside PanelProvider');
  return c;
}

const sameRef = (a: PanelRef, b: PanelRef): boolean => a.type === b.type && a.id === b.id;

export function PanelProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<PanelRef[]>([]);
  const open = useCallback((p: PanelRef) => setStack((s) => (s.length && sameRef(s[s.length - 1]!, p) ? s : [...s, p])), []);
  const close = useCallback(() => setStack([]), []);
  const back = useCallback(() => setStack((s) => s.slice(0, -1)), []);
  const api_ = useMemo(() => ({ open, close }), [open, close]);
  const top = stack[stack.length - 1];

  useEffect(() => {
    if (!top) return;
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [top, close]);

  return (
    <Ctx.Provider value={api_}>
      {children}
      {top && <PanelShell key={`${top.type}:${top.id}`} ref_={top} canGoBack={stack.length > 1} onBack={back} onClose={close} />}
    </Ctx.Provider>
  );
}

const TITLES = { scan: 'Cleaning', room: 'Room', staff: 'Staff member' } as const;

function PanelShell({ ref_, canGoBack, onBack, onClose }: { ref_: PanelRef; canGoBack: boolean; onBack: () => void; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-40 no-print" role="dialog" aria-modal aria-label={`${TITLES[ref_.type]} details`}>
      <div className="absolute inset-0 bg-black/40 animate-[fadeIn_.15s_ease-out]" onMouseDown={onClose} data-testid="panel-overlay" />
      <aside className="absolute inset-y-0 right-0 flex w-full flex-col bg-white shadow-2xl ring-1 ring-slate-200 animate-[slideIn_.2s_ease-out] sm:max-w-xl" data-testid="detail-panel">
        <header className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
          {canGoBack && <IconButton label="Back" onClick={onBack} className="ring-0"><ArrowLeft className="size-4" /></IconButton>}
          <h2 className="flex-1 text-base font-semibold text-slate-900">{TITLES[ref_.type]} details</h2>
          <IconButton label="Close panel" onClick={onClose} className="ring-0"><X className="size-4" /></IconButton>
        </header>
        <div className="flex-1 overflow-y-auto p-5">
          {ref_.type === 'scan' && <ScanPanel id={ref_.id} />}
          {ref_.type === 'room' && <RoomPanel id={ref_.id} focus={ref_.focus} />}
          {ref_.type === 'staff' && <StaffPanel id={ref_.id} />}
        </div>
      </aside>
    </div>
  );
}

/* ---------- small building blocks ---------- */

function PanelSkeleton() {
  return <div className="space-y-4" aria-busy><Skeleton className="h-6 w-2/3" /><Skeleton className="h-4 w-1/3" /><Skeleton className="h-48 w-full" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /></div>;
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="mt-6">
      <div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>{aside}</div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex items-start justify-between gap-4 border-b border-slate-100 py-2 text-sm"><dt className="shrink-0 text-slate-500">{label}</dt><dd className="min-w-0 text-right font-medium text-slate-900">{children}</dd></div>;
}

function LinkButton({ onClick, children, label }: { onClick: () => void; children: ReactNode; label?: string }) {
  return <button type="button" onClick={onClick} aria-label={label} className="inline-flex max-w-full items-center gap-1 truncate text-left font-medium text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-brand-600">{children}</button>;
}

function Mono({ value }: { value: string }) {
  const toast = useToast();
  return (
    <button type="button" title="Copy full hash" onClick={() => { void navigator.clipboard?.writeText(value).then(() => toast.info('Hash copied')); }} className="inline-flex items-center gap-1 font-mono text-xs text-slate-600 hover:text-slate-900">
      {value.slice(0, 10)}…{value.slice(-6)}<Copy className="size-3" />
    </button>
  );
}

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : 'Something went wrong');

function ScanThumbRow({ s, onOpen }: { s: ScanItem; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600">
        {s.photo_url ? <img src={s.photo_url} alt="" loading="lazy" className="size-10 rounded-md object-cover ring-1 ring-slate-200" /> : <span className="flex size-10 items-center justify-center rounded-md bg-slate-100 text-slate-300"><ImageIcon className="size-5" /></span>}
        <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-900">{s.room?.name ?? 'Room'}</span><span className="block text-slate-500">{fmtDateTime(s.scanned_at)} · {s.staff?.name}</span></span>
      </button>
    </li>
  );
}

function OccurrenceRow({ o, onOpen, highlight }: { o: OccurrenceFull; onOpen?: () => void; highlight?: boolean }) {
  const body = (
    <>
      <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-900">{o.room_name} <span className="font-normal text-slate-400">· floor {o.floor}</span></span><span className="block text-slate-500">{o.date} · {o.window_start}–{o.window_end}{o.staff_name ? ` · ${o.staff_name}` : ''}</span></span>
      <StatusBadge status={o.status} />
    </>
  );
  const cls = cx('flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm', highlight && 'bg-amber-50 ring-1 ring-amber-300', onOpen && 'hover:bg-slate-50');
  return <li>{onOpen ? <button type="button" onClick={onOpen} className={cls}>{body}</button> : <div className={cls}>{body}</div>}</li>;
}

/* ---------- scan ---------- */

function ScanPanel({ id }: { id: string }) {
  const { open } = usePanels();
  const q = useQuery({ queryKey: ['panel-scan', id], queryFn: () => api<ScanDetail>(`/scans/${id}`) });
  if (q.isPending) return <PanelSkeleton />;
  if (q.isError) return <ErrorState message={errMsg(q.error)} onRetry={() => void q.refetch()} />;
  const { scan: s, audit, chain } = q.data;
  const late = Date.parse(s.synced_at) - Date.parse(s.scanned_at) > 5 * 60_000;
  const checks = s.checklist.filter((c) => !c.note);
  const note = s.checklist.find((c) => c.note)?.note;
  return (
    <div data-testid="scan-panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">{s.room?.name ?? 'Room'}</h3>
          <p className="text-sm text-slate-500">Floor {s.room?.floor} · {fmtDateTime(s.scanned_at)}</p>
        </div>
        {late ? <Badge tone="amber"><WifiOff className="mr-1 size-3" />synced late</Badge> : <Badge tone="green"><CheckCircle2 className="mr-1 size-3" />live</Badge>}
      </div>

      {s.photo_url ? (
        <a href={s.photo_url} target="_blank" rel="noreferrer" className="group relative mt-4 block overflow-hidden rounded-xl ring-1 ring-slate-200" aria-label="Open photo in a new tab">
          <img src={s.photo_url} alt={`Proof photo for ${s.room?.name}`} className="max-h-96 w-full object-contain bg-slate-100" data-testid="scan-photo" />
          <span className="absolute right-2 top-2 rounded-md bg-black/60 p-1.5 text-white opacity-0 transition group-hover:opacity-100"><ExternalLink className="size-4" /></span>
        </a>
      ) : (
        <div className="mt-4 flex flex-col items-center gap-1 rounded-xl bg-slate-50 py-8 text-sm text-slate-500 ring-1 ring-slate-200"><ImageIcon className="size-6 text-slate-300" />No photo for this cleaning</div>
      )}

      <Section title="Who and when">
        <dl>
          <Row label="Room">{s.room && <LinkButton onClick={() => open({ type: 'room', id: s.room_id })}><Building2 className="size-3.5" />{s.room.name}</LinkButton>}</Row>
          <Row label="Staff"><LinkButton onClick={() => open({ type: 'staff', id: s.user_id })}><User className="size-3.5" />{s.staff?.name}</LinkButton></Row>
          <Row label="Scanned (device clock)">{fmtDateTime(s.scanned_at)}</Row>
          <Row label="Synced (server clock)">{fmtDateTime(s.synced_at)}</Row>
          <Row label="Delivery">{late ? 'Scanned offline, synced later' : 'Synced right away'}</Row>
        </dl>
      </Section>

      <Section title={`Checklist${checks.length ? ` (${checks.filter((c) => c.checked).length}/${checks.length})` : ''}`}>
        {checks.length === 0 ? <p className="text-sm text-slate-500">No checklist was filled in.</p> : (
          <ul className="space-y-1.5">{checks.map((c) => <li key={c.label} className="flex items-center gap-2 text-sm"><span className={cx('flex size-5 items-center justify-center rounded', c.checked ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-400')}>{c.checked ? '✓' : ''}</span><span className={c.checked ? 'text-slate-900' : 'text-slate-500'}>{c.label}</span></li>)}</ul>
        )}
        {note && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700 ring-1 ring-slate-200"><span className="mb-0.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">Note</span>{note}</p>}
      </Section>

      <Section title="Audit trail" aside={chain.valid ? <Badge tone="green"><ShieldCheck className="mr-1 size-3" />chain intact ({chain.checked})</Badge> : <Badge tone="red"><ShieldX className="mr-1 size-3" />chain broken at #{chain.broken_at_id}</Badge>}>
        {audit.length === 0 ? <p className="text-sm text-slate-500">No audit entries for this scan.</p> : (
          <ol className="space-y-2" data-testid="scan-audit">
            {audit.map((a) => (
              <li key={a.id} className={cx('rounded-lg p-3 text-sm ring-1', a.intact ? 'bg-slate-50 ring-slate-200' : 'bg-red-50 ring-red-200')}>
                <div className="flex items-center justify-between gap-2"><span className="font-medium text-slate-900">#{a.id} · {a.action}</span><span className="text-xs text-slate-500">{fmtDateTime(a.created_at)}</span></div>
                <div className="mt-1.5 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 text-xs"><span className="text-slate-500">previous hash</span><Mono value={a.prev_hash} /><span className="text-slate-500">hash</span><Mono value={a.hash} /></div>
              </li>
            ))}
          </ol>
        )}
      </Section>
      <p className="mt-6 break-all text-xs text-slate-400">Scan ID {s.id}</p>
    </div>
  );
}

/* ---------- room ---------- */

function RoomPanel({ id, focus }: { id: string; focus?: { scheduleId: string; date: string } }) {
  const { open } = usePanels();
  const q = useQuery({ queryKey: ['panel-room', id], queryFn: () => api<RoomDetail>(`/rooms/${id}`) });
  if (q.isPending) return <PanelSkeleton />;
  if (q.isError) return <ErrorState message={errMsg(q.error)} onRetry={() => void q.refetch()} />;
  const { room, last_cleaned, recent_scans, today, overdue_history, history_days } = q.data;
  const focused = focus ? overdue_history.find((o) => o.schedule_id === focus.scheduleId && o.date === focus.date) ?? today.find((o) => o.schedule_id === focus.scheduleId && o.date === focus.date) : undefined;
  return (
    <div data-testid="room-panel">
      <div className="flex items-start justify-between gap-3">
        <div><h3 className="text-lg font-semibold text-slate-900">{room.name}</h3><p className="text-sm text-slate-500">Floor {room.floor}</p></div>
        <Badge tone={room.is_active ? 'green' : 'slate'}>{room.is_active ? 'active' : 'inactive'}</Badge>
      </div>

      {focused && (
        <div className="mt-4 flex items-start gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p><span className="font-semibold">{focused.status === 'overdue' ? 'Missed' : 'Selected'} cleaning:</span> {focused.date}, window {focused.window_start}–{focused.window_end}{focused.staff_name ? `, assigned to ${focused.staff_name}` : ''}.</p>
        </div>
      )}

      <Section title="Today">
        {today.length === 0 ? <p className="text-sm text-slate-500">Not scheduled today.</p> : <ul className="space-y-1">{today.map((o) => <OccurrenceRow key={`${o.schedule_id}-${o.date}`} o={o} onOpen={o.scan_id ? () => open({ type: 'scan', id: o.scan_id! }) : undefined} />)}</ul>}
      </Section>

      <Section title="Schedules">
        {room.schedules.length === 0 ? <p className="text-sm text-slate-500">No schedules yet.</p> : (
          <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
            {room.schedules.map((s) => (
              <li key={s.id} className={cx('flex items-center justify-between gap-3 px-3 py-2.5 text-sm', focus?.scheduleId === s.id && 'bg-amber-50')}>
                <div><p className="font-medium text-slate-900">{s.window_start}–{s.window_end} <span className="font-normal text-slate-500">· {describeFrequency(s.frequency, s.days_of_week)}</span></p><p className="text-slate-500">{s.assigned_name ? <LinkButton onClick={() => open({ type: 'staff', id: s.assigned_to })}>{s.assigned_name}</LinkButton> : 'Unassigned'}{!s.is_active && ' · inactive'}</p></div>
                {s.is_active ? <Badge tone="teal">active</Badge> : <Badge tone="slate">inactive</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Last cleaned">
        {last_cleaned ? <ul><ScanThumbRow s={last_cleaned} onOpen={() => open({ type: 'scan', id: last_cleaned.id })} /></ul> : <p className="text-sm text-slate-500">This room has never been cleaned.</p>}
      </Section>

      <Section title="Recent scans">
        {recent_scans.length === 0 ? <p className="text-sm text-slate-500">No scans yet.</p> : <ul>{recent_scans.map((s) => <ScanThumbRow key={s.id} s={s} onOpen={() => open({ type: 'scan', id: s.id })} />)}</ul>}
      </Section>

      <Section title={`Overdue history (last ${history_days} days)`} aside={<Badge tone={overdue_history.length ? 'red' : 'green'}>{overdue_history.length} missed</Badge>}>
        {overdue_history.length === 0 ? <p className="text-sm text-slate-500">No missed cleanings in this period.</p> : <ul className="space-y-1">{overdue_history.map((o) => <OccurrenceRow key={`${o.schedule_id}-${o.date}`} o={o} highlight={focus?.scheduleId === o.schedule_id && focus.date === o.date} onOpen={o.staff_id ? () => open({ type: 'staff', id: o.staff_id }) : undefined} />)}</ul>}
      </Section>

      <Section title="QR code">
        <div className="flex items-center gap-4">
          <div className="rounded-xl bg-[#ffffff] p-3 ring-1 ring-slate-200"><QRCodeSVG value={qrPayload(room.id, room.qr_token)} size={120} level="M" marginSize={0} fgColor="#000000" bgColor="#ffffff" /></div>
          <div className="space-y-2 text-sm text-slate-600"><p>Printed at the room entrance. Staff scan it to confirm a cleaning.</p><a href={`/print/qr/${room.id}`} target="_blank" rel="noreferrer"><Button variant="secondary" className="mt-1"><Printer className="size-4" />Print page</Button></a></div>
        </div>
      </Section>
    </div>
  );
}

/* ---------- staff ---------- */

function StaffPanel({ id }: { id: string }) {
  const { open } = usePanels();
  const q = useQuery({ queryKey: ['panel-staff', id], queryFn: () => api<StaffDetail>(`/staff/${id}`) });
  if (q.isPending) return <PanelSkeleton />;
  if (q.isError) return <ErrorState message={errMsg(q.error)} onRetry={() => void q.refetch()} />;
  const { staff, on_duty, today, rooms, recent_scans } = q.data;
  const done = today.filter((o) => o.status === 'done').length;
  return (
    <div data-testid="staff-panel">
      <div className="flex items-center gap-4">
        <div className="flex size-14 items-center justify-center rounded-full bg-indigo-50 text-xl font-semibold text-indigo-600">{staff.name.slice(0, 1)}</div>
        <div className="min-w-0 flex-1"><h3 className="truncate text-lg font-semibold text-slate-900">{staff.name}</h3><p className="truncate text-sm text-slate-500">{staff.email}</p></div>
        <Badge tone={on_duty ? 'green' : 'slate'}>{on_duty ? 'on duty today' : 'off today'}</Badge>
      </div>

      <Section title="Today" aside={today.length ? <span className="text-xs text-slate-500">{done} of {today.length} done</span> : undefined}>
        {today.length === 0 ? <p className="text-sm text-slate-500">Nothing scheduled today.</p> : <ul className="space-y-1">{today.map((o) => <OccurrenceRow key={`${o.schedule_id}-${o.date}`} o={o} onOpen={() => open({ type: 'room', id: o.room_id, focus: { scheduleId: o.schedule_id, date: o.date } })} />)}</ul>}
      </Section>

      <Section title={`Assigned rooms (${rooms.length})`}>
        {rooms.length === 0 ? <p className="text-sm text-slate-500">No rooms assigned.</p> : (
          <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
            {rooms.map((r) => (
              <li key={r.schedule_id}>
                <button type="button" onClick={() => open({ type: 'room', id: r.room_id })} className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-slate-50">
                  <CalendarClock className="size-4 shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-900">{r.room_name} <span className="font-normal text-slate-400">· floor {r.floor}</span></span><span className="block text-slate-500">{r.window_start}–{r.window_end} · {describeFrequency(r.frequency, r.days_of_week)}</span></span>
                  {!r.is_active && <Badge tone="slate">inactive</Badge>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Recent scans">
        {recent_scans.length === 0 ? <p className="text-sm text-slate-500">No scans yet.</p> : <ul>{recent_scans.map((s) => <ScanThumbRow key={s.id} s={s} onOpen={() => open({ type: 'scan', id: s.id })} />)}</ul>}
      </Section>
      <p className="mt-6 text-xs text-slate-400">Last scan: {recent_scans[0] ? fmtDateTime(recent_scans[0].scanned_at) : 'never'}</p>
    </div>
  );
}
