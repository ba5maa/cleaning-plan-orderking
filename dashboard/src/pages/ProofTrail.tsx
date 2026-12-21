import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, ClipboardCheck, FileDown, FileSpreadsheet, ImageIcon, ScrollText, ShieldCheck, ShieldX, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { usePanels } from '../components/Panels';
import { useToast } from '../components/Toasts';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Modal, PageHeader, RefreshButton, TableSkeleton, cx, inputCls } from '../components/ui';
import { api } from '../lib/api';
import { daysAgo, fmtDateTime, localDate } from '../lib/format';
import type { AuditEntry, ChainResult, Occurrence, Paged, Room, ScanItem, Staff } from '../lib/types';

type Tab = 'scans' | 'overdue' | 'audit';
const PAGE = 15;
const errMsg = (e: unknown): string => (e instanceof Error ? e.message : 'Something went wrong');

function Pager({ page, hasMore, total, onPage }: { page: number; hasMore: boolean; total: number; onPage: (p: number) => void }) {
  return (
    <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
      <span>{total} result{total === 1 ? '' : 's'}</span>
      <div className="flex items-center gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <span className="px-1">Page {page}</span>
        <Button variant="secondary" disabled={!hasMore} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  );
}

const Th = ({ children, className }: { children: React.ReactNode; className?: string }) => <th scope="col" className={cx('px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-500', className)}>{children}</th>;

export function ProofTrail() {
  const toast = useToast();
  const { open } = usePanels();
  const [tab, setTab] = useState<Tab>('scans');
  const [roomId, setRoomId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(localDate());
  const [page, setPage] = useState(1);
  const [photo, setPhoto] = useState<ScanItem | null>(null);
  const [chain, setChain] = useState<ChainResult | null>(null);

  const rooms = useQuery({ queryKey: ['rooms'], queryFn: () => api<{ items: Room[] }>('/rooms').then((r) => r.items) });
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api<{ items: Staff[] }>('/staff').then((r) => r.items) });

  const scans = useQuery({
    queryKey: ['scans', roomId, staffId, from, to, page],
    queryFn: () => api<Paged<ScanItem>>('/scans', { query: { room_id: roomId, staff_id: staffId, from, to, page, page_size: PAGE } }),
    enabled: tab === 'scans', placeholderData: keepPreviousData,
  });
  const overdue = useQuery({
    queryKey: ['overdue', roomId, staffId, from, to],
    queryFn: () => api<{ items: Occurrence[]; count: number }>('/reports/overdue', { query: { room_id: roomId, staff_id: staffId, from, to } }),
    enabled: tab === 'overdue',
  });
  const audit = useQuery({
    queryKey: ['audit', page],
    queryFn: () => api<Paged<AuditEntry>>('/audit', { query: { page, page_size: 20 } }),
    enabled: tab === 'audit', placeholderData: keepPreviousData,
  });

  const verify = useMutation({
    mutationFn: () => api<ChainResult>('/audit/verify'),
    onSuccess: (r) => { setChain(r); (r.valid ? toast.success : toast.error)(r.valid ? `Audit chain intact (${r.checked} entries)` : `Audit chain BROKEN at entry #${r.broken_at_id}`); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const exportProof = useMutation({
    mutationFn: (format: 'pdf' | 'csv') => api<{ url: string; filename: string; scans: number; missed: number }>('/reports/proof', { query: { format, room_id: roomId, from, to } }),
    onSuccess: (r) => {
      const a = document.createElement('a');
      a.href = r.url; a.download = r.filename; a.rel = 'noreferrer';
      document.body.appendChild(a); a.click(); a.remove();
      toast.success(`Exported ${r.filename} (${r.scans} cleanings, ${r.missed} missed)`);
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const active = tab === 'scans' ? scans : tab === 'overdue' ? overdue : audit;
  const setFilter = (fn: () => void): void => { fn(); setPage(1); };

  return (
    <>
      <PageHeader
        title="Proof Trail"
        subtitle="Every confirmed cleaning, with who, when and photographic proof."
        actions={<>
          <RefreshButton onClick={() => void active.refetch()} spinning={active.isFetching} />
          <Button variant="secondary" loading={verify.isPending} onClick={() => verify.mutate()}><ShieldCheck className="size-4" /> Verify audit chain</Button>
        </>}
      />

      {chain && (
        <div role="status" className={cx('mb-4 flex items-start gap-3 rounded-xl p-4 text-sm ring-1', chain.valid ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-red-50 text-red-900 ring-red-200')}>
          {chain.valid ? <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-600" /> : <ShieldX className="mt-0.5 size-5 shrink-0 text-red-600" />}
          <div className="min-w-0">
            {chain.valid ? (
              <><p className="font-semibold">Audit chain verified</p><p>All {chain.checked} entries recomputed - no entry was altered, removed or reordered.</p><p className="mt-1 truncate font-mono text-xs opacity-70">head {chain.head_hash}</p></>
            ) : (
              <><p className="font-semibold">Audit chain broken at entry #{chain.broken_at_id}</p><p>{chain.reason}</p></>
            )}
            <p className="mt-1 text-xs opacity-70">Checked {fmtDateTime(chain.verified_at)}</p>
          </div>
        </div>
      )}

      <div className="mb-4 flex gap-1 rounded-xl bg-slate-200/60 p-1 sm:w-fit" role="tablist">
        {([['scans', 'Cleanings', ClipboardCheck], ['overdue', 'Overdue', AlertTriangle], ['audit', 'Audit log', ScrollText]] as const).map(([k, label, Icon]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setPage(1); }} className={cx('flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-1.5 text-sm font-medium transition sm:flex-none', tab === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
            <Icon className="size-4" />{label}
          </button>
        ))}
      </div>

      {tab !== 'audit' && (
        <Card className="mb-4 p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Room">
              <select className={inputCls} value={roomId} onChange={(e) => setFilter(() => setRoomId(e.target.value))}>
                <option value="">All rooms</option>
                {(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name} (floor {r.floor})</option>)}
              </select>
            </Field>
            <Field label="Staff">
              <select className={inputCls} value={staffId} onChange={(e) => setFilter(() => setStaffId(e.target.value))}>
                <option value="">All staff</option>
                {(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="From"><input type="date" className={inputCls} value={from} max={to} onChange={(e) => setFilter(() => setFrom(e.target.value))} /></Field>
            <Field label="To"><input type="date" className={inputCls} value={to} min={from} onChange={(e) => setFilter(() => setTo(e.target.value))} /></Field>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <p className="text-xs text-slate-500">Export covers {roomId ? 'the selected room' : 'all rooms'} for this period, including missed cleanings.</p>
            <div className="flex gap-2">
              <Button variant="secondary" loading={exportProof.isPending && exportProof.variables === 'csv'} disabled={exportProof.isPending} onClick={() => exportProof.mutate('csv')}><FileSpreadsheet className="size-4" /> Export CSV</Button>
              <Button loading={exportProof.isPending && exportProof.variables === 'pdf'} disabled={exportProof.isPending} onClick={() => exportProof.mutate('pdf')}><FileDown className="size-4" /> Export PDF</Button>
            </div>
          </div>
        </Card>
      )}

      <Card className="overflow-hidden">
        {tab === 'scans' && (scans.isError ? <ErrorState message={errMsg(scans.error)} onRetry={() => void scans.refetch()} /> : scans.isPending ? <TableSkeleton cols={6} /> : scans.data.items.length === 0 ? (
          <EmptyState icon={<ClipboardCheck className="size-5" />} title="No cleanings found" hint="Try widening the period or clearing a filter." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-sm">
                <thead className="bg-slate-50"><tr><Th>Scanned</Th><Th>Room</Th><Th>Staff</Th><Th>Checklist</Th><Th>Photo</Th><Th>Sync</Th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {scans.data.items.map((s) => {
                    const done = s.checklist.filter((c) => c.checked).length;
                    const offline = Date.parse(s.synced_at) - Date.parse(s.scanned_at) > 5 * 60_000;
                    return (
                      <tr key={s.id} className="cursor-pointer hover:bg-slate-50" onClick={() => open({ type: 'scan', id: s.id })} data-testid="scan-row">
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">{fmtDateTime(s.scanned_at)}</td>
                        <td className="px-4 py-3"><button type="button" onClick={(e) => { e.stopPropagation(); if (s.room?.id) open({ type: 'room', id: s.room.id }); }} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">{s.room?.name}</button> <span className="text-slate-400">· fl. {s.room?.floor}</span></td>
                        <td className="px-4 py-3 text-slate-700"><button type="button" onClick={(e) => { e.stopPropagation(); if (s.staff?.id) open({ type: 'staff', id: s.staff.id }); }} className="hover:text-brand-700 hover:underline">{s.staff?.name}</button></td>
                        <td className="px-4 py-3 text-slate-600">{s.checklist.length ? `${done}/${s.checklist.length}` : '-'}</td>
                        <td className="px-4 py-3">{s.photo_url ? <button onClick={(e) => { e.stopPropagation(); setPhoto(s); }} className="group relative block size-10 overflow-hidden rounded-lg ring-1 ring-slate-200" aria-label="View photo"><img src={s.photo_url} alt="" loading="lazy" className="size-full object-cover transition group-hover:scale-110" /></button> : <span className="text-slate-300"><ImageIcon className="size-5" /></span>}</td>
                        <td className="px-4 py-3">{offline ? <Badge tone="amber"><WifiOff className="mr-1 size-3" />offline</Badge> : <Badge tone="slate">live</Badge>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager page={page} hasMore={scans.data.has_more} total={scans.data.total} onPage={setPage} />
          </>
        ))}

        {tab === 'overdue' && (overdue.isError ? <ErrorState message={errMsg(overdue.error)} onRetry={() => void overdue.refetch()} /> : overdue.isPending ? <TableSkeleton cols={4} /> : overdue.data.items.length === 0 ? (
          <EmptyState icon={<ShieldCheck className="size-5" />} title="No missed cleanings" hint="Every scheduled window in this period was cleaned." />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-sm">
              <thead className="bg-slate-50"><tr><Th>Date</Th><Th>Room</Th><Th>Assigned to</Th><Th>Window</Th><Th>Status</Th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {overdue.data.items.map((o) => (
                  <tr key={`${o.schedule_id}-${o.date}`} className="cursor-pointer hover:bg-slate-50" onClick={() => open({ type: 'room', id: o.room_id, focus: { scheduleId: o.schedule_id, date: o.date } })} data-testid="overdue-row">
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">{o.date}</td>
                    <td className="px-4 py-3"><span className="font-medium text-slate-900">{o.room_name}</span> <span className="text-slate-400">· fl. {o.floor}</span></td>
                    <td className="px-4 py-3 text-slate-700"><button type="button" onClick={(e) => { e.stopPropagation(); open({ type: 'staff', id: o.staff_id }); }} className="hover:text-brand-700 hover:underline">{o.staff_name}</button></td>
                    <td className="px-4 py-3 text-slate-600">{o.window_start}–{o.window_end}</td>
                    <td className="px-4 py-3"><Badge tone="red">missed</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

        {tab === 'audit' && (audit.isError ? <ErrorState message={errMsg(audit.error)} onRetry={() => void audit.refetch()} /> : audit.isPending ? <TableSkeleton cols={5} /> : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-sm">
                <thead className="bg-slate-50"><tr><Th>#</Th><Th>Time</Th><Th>Action</Th><Th>Actor</Th><Th>Hash (prev → this)</Th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {audit.data.items.map((a) => (
                    <tr key={a.id} className={cx('hover:bg-slate-50', a.scan_id && 'cursor-pointer')} onClick={a.scan_id ? () => open({ type: 'scan', id: a.scan_id! }) : undefined}>
                      <td className="px-4 py-3 text-slate-400">{a.id}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">{fmtDateTime(a.created_at)}</td>
                      <td className="px-4 py-3"><Badge tone={a.action.startsWith('scan') ? 'teal' : 'slate'}>{a.action}</Badge></td>
                      <td className="px-4 py-3 text-slate-700">{a.actor_name ?? '-'}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{a.prev_hash.slice(0, 8)} → {a.hash.slice(0, 8)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} hasMore={audit.data.has_more} total={audit.data.total} onPage={setPage} />
          </>
        ))}
      </Card>

      {photo?.photo_url && (
        <Modal title={`${photo.room?.name} · ${fmtDateTime(photo.scanned_at)}`} onClose={() => setPhoto(null)} wide>
          <img src={photo.photo_url} alt={`Proof photo for ${photo.room?.name}`} className="mx-auto max-h-[60vh] rounded-lg" />
          <p className="mt-3 text-center text-sm text-slate-500">Cleaned by {photo.staff?.name}</p>
        </Modal>
      )}
    </>
  );
}
