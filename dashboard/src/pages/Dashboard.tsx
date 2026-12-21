import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronRight, ClipboardCheck, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { LiveFeed } from '../components/LiveFeed';
import { usePanels } from '../components/Panels';
import { Badge, Card, EmptyState, ErrorState, Modal, PageHeader, RefreshButton, Skeleton, cx } from '../components/ui';
import { api } from '../lib/api';
import { fmtTime } from '../lib/format';
import type { Summary } from '../lib/types';

type Detail = 'cleanings' | 'overdue' | 'staff' | null;

function Kpi({ icon, label, value, hint, tone, onClick }: { icon: ReactNode; label: string; value: number | string; hint: string; tone: 'teal' | 'red' | 'indigo'; onClick: () => void }) {
  const tones = { teal: 'bg-brand-50 text-brand-700', red: 'bg-red-50 text-red-600', indigo: 'bg-indigo-50 text-indigo-600' };
  return (
    <button onClick={onClick} className="group rounded-xl bg-white p-5 text-left shadow-sm ring-1 ring-slate-200 transition hover:shadow-md hover:ring-slate-300 focus-visible:outline-2 focus-visible:outline-brand-600">
      <div className="flex items-start justify-between">
        <div className={cx('flex size-10 items-center justify-center rounded-lg', tones[tone])}>{icon}</div>
        <ChevronRight className="size-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500" />
      </div>
      <p className="mt-4 text-3xl font-semibold tracking-tight text-slate-900">{value}</p>
      <p className="mt-0.5 text-sm font-medium text-slate-700">{label}</p>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </button>
  );
}

export function Dashboard() {
  const q = useQuery({ queryKey: ['summary'], queryFn: () => api<Summary>('/dashboard/summary'), refetchInterval: 60_000 });
  const [detail, setDetail] = useState<Detail>(null);
  const { open: openDetail } = usePanels();
  const s = q.data;
  // opening a panel from a list closes the list so the panel is the only layer
  const openPanel = (p: Parameters<typeof openDetail>[0]): void => { setDetail(null); openDetail(p); };

  return (
    <>
      <PageHeader
        title="Today"
        subtitle={s ? `${new Date(`${s.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} · ${s.timezone}` : 'Loading…'}
        actions={<RefreshButton onClick={() => void q.refetch()} spinning={q.isFetching} />}
      />

      {q.isError ? (
        <Card><ErrorState message={q.error instanceof Error ? q.error.message : 'Failed to load'} onRetry={() => void q.refetch()} /></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          {!s ? (
            Array.from({ length: 3 }, (_, i) => <Card key={i} className="space-y-3 p-5"><Skeleton className="size-10" /><Skeleton className="h-8 w-16" /><Skeleton className="h-4 w-32" /></Card>)
          ) : (
            <>
              <Kpi tone="teal" icon={<ClipboardCheck className="size-5" />} label="Cleanings today" value={s.cleaningsToday.count} hint={`${s.occurrences.done} of ${s.occurrences.total} scheduled rooms done`} onClick={() => setDetail('cleanings')} />
              <Kpi tone="red" icon={<AlertTriangle className="size-5" />} label="Overdue / missed rooms" value={s.overdue.count} hint={s.overdue.count ? 'Window ended without a scan' : 'Nothing overdue'} onClick={() => setDetail('overdue')} />
              <Kpi tone="indigo" icon={<Users className="size-5" />} label="Staff on duty" value={s.staffOnDuty.count} hint="With a cleaning scheduled today" onClick={() => setDetail('staff')} />
            </>
          )}
        </div>
      )}

      {s && s.overdue.count > 0 && (
        <Card className="mt-6">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Needs attention</h2>
            <Badge tone="red">{s.overdue.count} overdue</Badge>
          </div>
          <ul className="divide-y divide-slate-100">
            {s.overdue.items.slice(0, 6).map((o) => (
              <li key={`${o.schedule_id}-${o.date}`}>
                <button type="button" onClick={() => openPanel({ type: 'room', id: o.room_id, focus: { scheduleId: o.schedule_id, date: o.date } })} className="w-full text-left hover:bg-slate-50 flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <div><p className="font-medium text-slate-900">{o.room_name} <span className="font-normal text-slate-400">· floor {o.floor}</span></p><p className="text-slate-500">{o.staff_name ?? 'Unassigned'}</p></div>
                <span className="text-slate-500">{o.window_start}–{o.window_end}</span>
                  <ChevronRight className="size-4 shrink-0 text-slate-300" />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <LiveFeed />

      {s && detail === 'cleanings' && (
        <Modal title={`Cleanings today (${s.cleaningsToday.count})`} onClose={() => setDetail(null)} wide>
          {s.cleaningsToday.items.length === 0 ? <EmptyState icon={<ClipboardCheck className="size-5" />} title="No cleanings yet today" hint="Scans appear here as soon as staff confirm a room." /> : (
            <ul className="divide-y divide-slate-100">
              {s.cleaningsToday.items.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => openPanel({ type: 'scan', id: c.id })} className="w-full text-left hover:bg-slate-50 flex items-center gap-3 py-3 text-sm">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                  <div className="min-w-0 flex-1"><p className="truncate font-medium text-slate-900">{c.room_name} <span className="font-normal text-slate-400">· floor {c.floor}</span></p><p className="text-slate-500">{c.staff_name}</p></div>
                  <span className="text-slate-500">{fmtTime(c.scanned_at)}</span>
                    <ChevronRight className="size-4 shrink-0 text-slate-300" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
      {s && detail === 'overdue' && (
        <Modal title={`Overdue / missed (${s.overdue.count})`} onClose={() => setDetail(null)} wide>
          {s.overdue.items.length === 0 ? <EmptyState icon={<CheckCircle2 className="size-5" />} title="All caught up" hint="Every window that has ended was cleaned." /> : (
            <ul className="divide-y divide-slate-100">
              {s.overdue.items.map((o) => (
                <li key={`${o.schedule_id}-${o.date}`}>
                  <button type="button" onClick={() => openPanel({ type: 'room', id: o.room_id, focus: { scheduleId: o.schedule_id, date: o.date } })} className="w-full text-left hover:bg-slate-50 flex items-center gap-3 py-3 text-sm">
                  <AlertTriangle className="size-4 shrink-0 text-red-500" />
                  <div className="min-w-0 flex-1"><p className="truncate font-medium text-slate-900">{o.room_name} <span className="font-normal text-slate-400">· floor {o.floor}</span></p><p className="text-slate-500">{o.staff_name ?? 'Unassigned'}</p></div>
                  <span className="text-slate-500">{o.window_start}–{o.window_end}</span>
                    <ChevronRight className="size-4 shrink-0 text-slate-300" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
      {s && detail === 'staff' && (
        <Modal title={`Staff on duty (${s.staffOnDuty.count})`} onClose={() => setDetail(null)} wide>
          {s.staffOnDuty.items.length === 0 ? <EmptyState icon={<Users className="size-5" />} title="Nobody scheduled today" /> : (
            <ul className="divide-y divide-slate-100">
              {s.staffOnDuty.items.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => openPanel({ type: 'staff', id: p.id })} className="flex w-full items-center gap-3 py-3 text-left text-sm hover:bg-slate-50">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-600">{(p.name ?? '?').slice(0, 1)}</div>
                    <p className="min-w-0 flex-1 truncate font-medium text-slate-900">{p.name}</p>
                    <div className="flex gap-1.5"><Badge tone="green">{p.done} done</Badge>{p.due > 0 && <Badge tone="amber">{p.due} due</Badge>}{p.overdue > 0 && <Badge tone="red">{p.overdue} overdue</Badge>}</div><ChevronRight className="size-4 text-slate-300" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
    </>
  );
}
