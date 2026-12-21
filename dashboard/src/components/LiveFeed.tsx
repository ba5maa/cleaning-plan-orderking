import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Radio } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { fmtTime } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Room, Staff } from '../lib/types';
import { usePanels } from './Panels';
import { useToast } from './Toasts';
import { Badge, Card, cx } from './ui';

interface ScanInsert {
  id: string;
  room_id: string;
  user_id: string;
  scanned_at: string;
  synced_at: string;
}
interface FeedItem extends ScanInsert {
  fresh: boolean;
}
type Conn = 'connecting' | 'live' | 'reconnecting';

const MAX_ITEMS = 8;

/**
 * Live scan feed (bonus): Supabase Realtime `postgres_changes` on public.scans. The dashboard is signed in as an
 * admin with the public key, and RLS (scans_select policy) means only admins receive these events.
 * Names are resolved from the cached rooms/staff lists. New scans slide in at the top with a toast;
 * every item opens the scan detail panel. If the socket drops, supabase-js rejoins by itself; we show
 * "Reconnecting…" and refresh the KPIs once it is back, so nothing is missed silently.
 */
export function LiveFeed() {
  const qc = useQueryClient();
  const toast = useToast();
  const { open } = usePanels();
  const rooms = useQuery({ queryKey: ['rooms'], queryFn: () => api<{ items: Room[] }>('/rooms').then((r) => r.items) });
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api<{ items: Staff[] }>('/staff').then((r) => r.items) });
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [conn, setConn] = useState<Conn>('connecting');
  const seen = useRef(new Set<string>());
  const wasLive = useRef(false);
  const room = (id: string): Room | undefined => rooms.data?.find((r) => r.id === id);
  const person = (id: string): string => staff.data?.find((s) => s.id === id)?.name ?? 'Staff';

  // the realtime callback lives as long as the subscription, so it reads the latest lookups through a ref
  const names = useRef<{ room: (id: string) => string; person: (id: string) => string }>({ room: () => 'a room', person: () => 'Staff' });
  useEffect(() => {
    names.current = { room: (id) => rooms.data?.find((r) => r.id === id)?.name ?? 'a room', person: (id) => staff.data?.find((s) => s.id === id)?.name ?? 'Staff' };
  }, [rooms.data, staff.data]);

  useEffect(() => {
    const channel = supabase
      .channel('live-scans')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'scans' }, (payload) => {
        const row = payload.new as ScanInsert;
        if (seen.current.has(row.id)) return;
        seen.current.add(row.id);
        setFeed((f) => [{ ...row, fresh: true }, ...f].slice(0, MAX_ITEMS));
        toast.info(`${names.current.person(row.user_id)} cleaned ${names.current.room(row.room_id)}`);
        void qc.invalidateQueries({ queryKey: ['summary'] });
        setTimeout(() => setFeed((f) => f.map((x) => (x.id === row.id ? { ...x, fresh: false } : x))), 4000);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setConn('live');
          if (wasLive.current) void qc.invalidateQueries({ queryKey: ['summary'] }); // catch up after a drop
          wasLive.current = true;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setConn(wasLive.current ? 'reconnecting' : 'connecting');
        }
      });
    return () => { void supabase.removeChannel(channel); };
  }, [qc, toast]);

  return (
    <Card className="mt-6">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Radio className="size-4 text-brand-700" /> Live scan feed</h2>
        <span aria-live="polite" data-testid="live-state">
          <Badge tone={conn === 'live' ? 'green' : conn === 'reconnecting' ? 'red' : 'amber'}>
            <span className={cx('mr-1.5 inline-block size-1.5 rounded-full', conn === 'live' ? 'bg-emerald-500 animate-[pulseDot_1.6s_ease-in-out_infinite]' : conn === 'reconnecting' ? 'bg-red-500' : 'bg-amber-500')} />
            {conn === 'live' ? 'Live' : conn === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
          </Badge>
        </span>
      </div>
      {feed.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-500">{conn === 'live' ? 'Waiting for scans… new cleanings appear here the moment staff confirm them.' : conn === 'reconnecting' ? 'Connection lost - trying to reconnect. Scans made meanwhile show up in the totals above.' : 'Connecting to the live feed…'}</p>
      ) : (
        <ul className="divide-y divide-slate-100" data-testid="live-feed">
          {feed.map((f) => (
            <li key={f.id} className="animate-[feedIn_.35s_ease-out] overflow-hidden">
              <button type="button" onClick={() => open({ type: 'scan', id: f.id })} className={cx('flex w-full items-center gap-3 px-5 py-3 text-left text-sm transition-colors duration-1000 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600', f.fresh && 'bg-brand-50')}>
                <span className={cx('size-2 shrink-0 rounded-full', f.fresh ? 'bg-brand-600' : 'bg-slate-300')} />
                <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-900">{room(f.room_id)?.name ?? 'Room'} <span className="font-normal text-slate-400">· floor {room(f.room_id)?.floor ?? '?'}</span></span><span className="block text-slate-500">{person(f.user_id)}</span></span>
                <span className="text-slate-500">{fmtTime(f.scanned_at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
