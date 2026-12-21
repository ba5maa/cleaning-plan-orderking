import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, DoorOpen, Pencil, Plus, Printer, QrCode, RefreshCw, Search } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useMemo, useState, type FormEvent } from 'react';
import { usePanels } from '../components/Panels';
import { useToast } from '../components/Toasts';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Modal, PageHeader, RefreshButton, Skeleton, cx, inputCls } from '../components/ui';
import { api } from '../lib/api';
import { DAY_NAMES, describeFrequency, qrPayload } from '../lib/format';
import type { Frequency, Room, Schedule, Staff } from '../lib/types';

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : 'Something went wrong');

/* ---------- room form ---------- */
function RoomForm({ room, onClose }: { room: Room | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(room?.name ?? '');
  const [floor, setFloor] = useState(String(room?.floor ?? 1));
  const [active, setActive] = useState(room?.is_active ?? true);
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), floor: Number(floor) };
      return room ? api(`/rooms/${room.id}`, { method: 'PATCH', body: { ...body, is_active: active } }) : api('/rooms', { method: 'POST', body });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['rooms'] }); toast.success(room ? 'Room updated' : 'Room created - its QR code is ready'); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal title={room ? 'Edit room' : 'New room'} onClose={onClose}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} className="space-y-4">
        <Field label="Room name"><input className={inputCls} required maxLength={100} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Conference Room A" /></Field>
        <Field label="Floor"><input className={inputCls} type="number" required min={-5} max={200} value={floor} onChange={(e) => setFloor(e.target.value)} /></Field>
        {room && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-4 rounded border-slate-300 text-brand-700" />
            Active <span className="text-slate-400">(inactive rooms cannot be scanned)</span>
          </label>
        )}
        <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>{room ? 'Save changes' : 'Create room'}</Button></div>
      </form>
    </Modal>
  );
}

/* ---------- schedule form ---------- */
function ScheduleForm({ room, schedule, staff, onClose }: { room: Room; schedule: Schedule | null; staff: Staff[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [assignee, setAssignee] = useState(schedule?.assigned_to ?? staff[0]?.id ?? '');
  const [freq, setFreq] = useState<Frequency>(schedule?.frequency ?? 'daily');
  const [days, setDays] = useState<number[]>(schedule?.days_of_week ?? [1]);
  const [start, setStart] = useState(schedule?.window_start ?? '08:00');
  const [end, setEnd] = useState(schedule?.window_end ?? '10:00');
  const [active, setActive] = useState(schedule?.is_active ?? true);
  const crosses = end < start;

  const save = useMutation({
    mutationFn: () => {
      const body = { assigned_to: assignee, frequency: freq, days_of_week: freq === 'weekly' ? days : undefined, window_start: start, window_end: end };
      return schedule
        ? api(`/schedules/${schedule.id}`, { method: 'PATCH', body: { ...body, days_of_week: freq === 'weekly' ? days : null, is_active: active } })
        : api(`/rooms/${room.id}/schedules`, { method: 'POST', body });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['rooms'] }); toast.success(schedule ? 'Schedule updated' : 'Schedule added'); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const toggleDay = (d: number): void => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort()));

  return (
    <Modal title={`${schedule ? 'Edit' : 'Add'} schedule · ${room.name}`} onClose={onClose}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} className="space-y-4">
        <Field label="Assigned staff">
          <select className={inputCls} required value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            {staff.length === 0 && <option value="">No staff accounts yet</option>}
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Frequency">
          <select className={inputCls} value={freq} onChange={(e) => setFreq(e.target.value as Frequency)}>
            <option value="daily">Every day</option><option value="weekdays">Weekdays (Mon – Fri)</option><option value="weekly">Specific days of the week</option>
          </select>
        </Field>
        {freq === 'weekly' && (
          <div role="group" aria-label="Days of week" className="flex flex-wrap gap-1.5">
            {DAY_NAMES.map((n, i) => (
              <button type="button" key={n} aria-pressed={days.includes(i + 1)} onClick={() => toggleDay(i + 1)} className={cx('rounded-lg px-3 py-1.5 text-sm font-medium ring-1 transition', days.includes(i + 1) ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50')}>{n}</button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Window opens"><input className={inputCls} type="time" required value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Window closes"><input className={inputCls} type="time" required value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>
        <p className="text-xs text-slate-500">Local time. {crosses ? 'This window crosses midnight and ends the next day.' : 'A scan inside the window marks the room done.'}</p>
        {schedule && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-4 rounded border-slate-300 text-brand-700" />
            Active <span className="text-slate-400">(untick to deactivate)</span>
          </label>
        )}
        <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending} disabled={!assignee || (freq === 'weekly' && days.length === 0)}>{schedule ? 'Save changes' : 'Add schedule'}</Button></div>
      </form>
    </Modal>
  );
}

/* ---------- QR ---------- */
function QrModal({ room, onClose }: { room: Room; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const regen = useMutation({
    mutationFn: () => api(`/rooms/${room.id}`, { method: 'PATCH', body: { regenerate_qr: true } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['rooms'] }); toast.success('New QR code generated - reprint it'); setConfirm(false); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <>
      <Modal title={`QR code · ${room.name}`} onClose={onClose} footer={
        <>
          <Button variant="secondary" onClick={() => setConfirm(true)}><RefreshCw className="size-4" /> Regenerate</Button>
          <a href={`/print/qr/${room.id}`} target="_blank" rel="noreferrer"><Button><Printer className="size-4" /> Print page</Button></a>
        </>
      }>
        <div className="flex flex-col items-center gap-3 py-2">
          {/* a QR must stay black on white in every theme or it will not scan */}
          <div className="rounded-xl bg-[#ffffff] p-4 ring-1 ring-slate-200"><QRCodeSVG value={qrPayload(room.id, room.qr_token)} size={220} level="M" marginSize={0} fgColor="#000000" bgColor="#ffffff" /></div>
          <p className="text-center text-sm text-slate-500">Floor {room.floor} · stick this at the room entrance. Staff scan it with the mobile app to confirm a cleaning.</p>
        </div>
      </Modal>
      {confirm && (
        <ConfirmDialog title="Regenerate QR code?" confirmLabel="Regenerate" busy={regen.isPending} onCancel={() => setConfirm(false)} onConfirm={() => regen.mutate()}
          message={<>The current printed code for <strong>{room.name}</strong> stops working immediately. Scans still waiting in staff phones for the old code will be rejected. You must print and replace the code.</>} />
      )}
    </>
  );
}

/* ---------- page ---------- */
export function Rooms() {
  const { open } = usePanels();
  const toast = useToast();
  const qc = useQueryClient();
  const rooms = useQuery({ queryKey: ['rooms'], queryFn: () => api<{ items: Room[] }>('/rooms').then((r) => r.items) });
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api<{ items: Staff[] }>('/staff').then((r) => r.items) });
  const [search, setSearch] = useState('');
  const [floor, setFloor] = useState<number | 'all'>('all');
  const [editRoom, setEditRoom] = useState<Room | 'new' | null>(null);
  const [qrRoom, setQrRoom] = useState<Room | null>(null);
  const [sched, setSched] = useState<{ room: Room; schedule: Schedule | null } | null>(null);
  const [deact, setDeact] = useState<{ room: Room; schedule: Schedule } | null>(null);

  const deactivate = useMutation({
    mutationFn: (s: Schedule) => api(`/schedules/${s.id}`, { method: 'PATCH', body: { is_active: false } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['rooms'] }); toast.success('Schedule deactivated'); setDeact(null); },
    onError: (e) => toast.error(errMsg(e)),
  });

  const floors = useMemo(() => [...new Set((rooms.data ?? []).map((r) => r.floor))].sort((a, b) => a - b), [rooms.data]);
  const filtered = useMemo(() => (rooms.data ?? []).filter((r) => (floor === 'all' || r.floor === floor) && r.name.toLowerCase().includes(search.trim().toLowerCase())), [rooms.data, floor, search]);

  return (
    <>
      <PageHeader
        title="Rooms & Schedules"
        subtitle="Create rooms, print their QR codes and assign cleaning windows."
        actions={<>
          <RefreshButton onClick={() => { void rooms.refetch(); void staff.refetch(); }} spinning={rooms.isFetching} />
          <a href="/print/qr" target="_blank" rel="noreferrer"><Button variant="secondary"><Printer className="size-4" /> Print all QR</Button></a>
          <Button onClick={() => setEditRoom('new')}><Plus className="size-4" /> New room</Button>
        </>}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input className={cx(inputCls, 'pl-9')} placeholder="Search rooms" aria-label="Search rooms" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="flex gap-1.5" role="tablist" aria-label="Floor">
          {(['all', ...floors] as const).map((f) => (
            <button key={f} role="tab" aria-selected={floor === f} onClick={() => setFloor(f)} className={cx('rounded-lg px-3 py-1.5 text-sm font-medium transition', floor === f ? 'bg-ink text-on-ink' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50')}>{f === 'all' ? 'All floors' : `Floor ${f}`}</button>
          ))}
        </div>
      </div>

      {rooms.isError ? (
        <Card><ErrorState message={errMsg(rooms.error)} onRetry={() => void rooms.refetch()} /></Card>
      ) : rooms.isPending ? (
        <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 4 }, (_, i) => <Card key={i} className="space-y-3 p-5"><Skeleton className="h-5 w-40" /><Skeleton className="h-4 w-24" /><Skeleton className="h-12 w-full" /></Card>)}</div>
      ) : filtered.length === 0 ? (
        <Card><EmptyState icon={<DoorOpen className="size-5" />} title={rooms.data.length ? 'No rooms match' : 'No rooms yet'} hint={rooms.data.length ? 'Try a different search or floor.' : 'Create your first room to generate its QR code.'} action={!rooms.data.length ? <Button onClick={() => setEditRoom('new')}><Plus className="size-4" /> New room</Button> : undefined} /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((room) => (
            <Card key={room.id} className="flex flex-col">
              <div className="flex items-start justify-between gap-3 p-5 pb-3">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold text-slate-900"><button type="button" onClick={() => open({ type: 'room', id: room.id })} className="truncate text-left hover:text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-brand-600" title="Room details">{room.name}</button></h2>
                  <p className="mt-0.5 flex items-center gap-2 text-sm text-slate-500">Floor {room.floor} {!room.is_active && <Badge tone="slate">inactive</Badge>}</p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button variant="secondary" className="px-2.5" onClick={() => setQrRoom(room)} aria-label={`QR code for ${room.name}`}><QrCode className="size-4" /> QR</Button>
                  <Button variant="ghost" className="px-2.5" onClick={() => setEditRoom(room)} aria-label={`Edit ${room.name}`}><Pencil className="size-4" /></Button>
                </div>
              </div>
              <div className="flex-1 border-t border-slate-100 px-5 py-3">
                {room.schedules.length === 0 ? <p className="py-2 text-sm text-slate-400">No schedule yet - this room is never due.</p> : (
                  <ul className="space-y-2">
                    {room.schedules.map((s) => (
                      <li key={s.id} className={cx('flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm', !s.is_active && 'opacity-60')}>
                        <div className="min-w-0">
                          <p className="font-medium text-slate-800">{s.window_start}–{s.window_end}{s.window_end < s.window_start && <span className="ml-1 text-xs font-normal text-slate-400">(+1 day)</span>} <span className="font-normal text-slate-500">· {describeFrequency(s.frequency, s.days_of_week)}</span></p>
                          <p className="truncate text-slate-500">{s.assigned_name ?? 'Unassigned'}{!s.is_active && ' · inactive'}</p>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <button className="rounded-md p-1.5 text-slate-400 hover:bg-white hover:text-slate-700" aria-label="Edit schedule" onClick={() => setSched({ room, schedule: s })}><Pencil className="size-4" /></button>
                          {s.is_active && <button className="rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50" onClick={() => setDeact({ room, schedule: s })}>Deactivate</button>}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="border-t border-slate-100 px-5 py-3">
                <button className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline" onClick={() => setSched({ room, schedule: null })}><CalendarClock className="size-4" /> Add schedule</button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {editRoom && <RoomForm room={editRoom === 'new' ? null : editRoom} onClose={() => setEditRoom(null)} />}
      {qrRoom && <QrModal room={rooms.data?.find((r) => r.id === qrRoom.id) ?? qrRoom} onClose={() => setQrRoom(null)} />}
      {sched && <ScheduleForm room={sched.room} schedule={sched.schedule} staff={staff.data ?? []} onClose={() => setSched(null)} />}
      {deact && <ConfirmDialog title="Deactivate schedule?" confirmLabel="Deactivate" busy={deactivate.isPending} onCancel={() => setDeact(null)} onConfirm={() => deactivate.mutate(deact.schedule)} message={<>{deact.room.name} will no longer be due {deact.schedule.window_start}–{deact.schedule.window_end} for {deact.schedule.assigned_name}. Past scans are kept.</>} />}
    </>
  );
}
