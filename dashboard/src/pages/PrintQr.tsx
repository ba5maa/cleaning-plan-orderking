import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Button, ErrorState, Skeleton } from '../components/ui';
import { api } from '../lib/api';
import { qrPayload } from '../lib/format';
import type { Room } from '../lib/types';

/** Print-friendly page: one room per A4 page (or all rooms). Controls are hidden when printing. */
export function PrintQr() {
  const { roomId } = useParams();
  // printed codes are always black on white, whatever theme the dashboard uses
  useEffect(() => {
    const root = document.documentElement;
    const was = root.classList.contains('dark');
    root.classList.remove('dark');
    return () => { if (was) root.classList.add('dark'); };
  }, []);
  const q = useQuery({ queryKey: ['rooms'], queryFn: () => api<{ items: Room[] }>('/rooms').then((r) => r.items) });
  const rooms = (q.data ?? []).filter((r) => (roomId ? r.id === roomId : r.is_active));

  return (
    <div className="min-h-full bg-[#ffffff]">
      <div className="no-print sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-3">
        <p className="text-sm text-slate-600">{q.isPending ? 'Loading…' : `${rooms.length} QR code${rooms.length === 1 ? '' : 's'} ready to print`}</p>
        <Button onClick={() => window.print()} disabled={!rooms.length}><Printer className="size-4" /> Print</Button>
      </div>
      {q.isError ? <ErrorState message={q.error instanceof Error ? q.error.message : 'Failed to load'} onRetry={() => void q.refetch()} /> : q.isPending ? (
        <div className="mx-auto mt-10 max-w-md space-y-4 p-6"><Skeleton className="mx-auto size-64" /><Skeleton className="mx-auto h-8 w-60" /></div>
      ) : rooms.length === 0 ? <p className="p-10 text-center text-slate-500">Room not found.</p> : (
        rooms.map((r) => (
          <section key={r.id} className="print-page mx-auto flex min-h-[90vh] max-w-xl flex-col items-center justify-center gap-6 p-10 text-center">
            <p className="text-sm font-semibold uppercase tracking-[0.25em] text-slate-500">OrderKing · Cleaning check-in</p>
            <QRCodeSVG value={qrPayload(r.id, r.qr_token)} size={360} level="M" marginSize={2} fgColor="#000000" bgColor="#ffffff" />
            <div>
              <h1 className="text-4xl font-bold text-slate-900">{r.name}</h1>
              <p className="mt-1 text-xl text-slate-500">Floor {r.floor}</p>
            </div>
            <p className="max-w-sm text-sm text-slate-500">Scan this code with the OrderKing app when you enter the room to confirm the cleaning.</p>
          </section>
        ))
      )}
    </div>
  );
}
