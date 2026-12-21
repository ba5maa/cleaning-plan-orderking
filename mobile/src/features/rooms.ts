import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { ApiError, api } from '../lib/api';
import { useSync } from '../lib/sync';
import type { QueueItem, RoomItem, Status } from '../lib/types';

export function useMyRooms() {
  return useQuery({ queryKey: ['rooms', 'my'], queryFn: async () => {
      const r = await api<{ items?: RoomItem[] }>('/rooms/my');
      // never hand react-query `undefined`: an unexpected body becomes a visible, retryable error
      if (!Array.isArray(r?.items)) throw new ApiError(200, 'Unexpected response from the server (no room list). Update or restart the backend.', 'bad_response');
      return r.items;
    },
  });
}

export interface RoomView extends RoomItem {
  /** status including cleanings that are queued on this phone but not synced yet */
  shownStatus: Status;
  pending: QueueItem | null;
}

/** A queued scan inside the window counts as "done (pending sync)" so the staff member sees their work. */
export function useRoomViews(rooms: RoomItem[] | undefined): RoomView[] {
  const { items } = useSync();
  return useMemo(() => (rooms ?? []).map((r) => {
    const pending = items.find((q) => q.room_id === r.room_id && Date.parse(q.scanned_at) >= Date.parse(r.window_start_at) && Date.parse(q.scanned_at) <= Date.parse(r.window_end_at)) ?? null;
    return { ...r, pending, shownStatus: r.status === 'done' || pending ? 'done' : r.status } as RoomView;
  }), [rooms, items]);
}
