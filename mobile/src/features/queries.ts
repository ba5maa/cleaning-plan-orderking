import { useQuery } from '@tanstack/react-query';
import { ApiError, api } from '../lib/api';
import type { ScanPage, ScanRecord } from '../lib/types';

export const useScan = (id: string | undefined) =>
  useQuery({ queryKey: ['scan', id], enabled: !!id, queryFn: async () => {
      const r = await api<{ scan?: ScanRecord }>(`/scans/${id}`);
      if (!r?.scan) throw new ApiError(200, 'Unexpected response from the server (no scan). Update or restart the backend.', 'bad_response');
      return r.scan;
    } });

export const useRoomScans = (roomId: string | undefined) =>
  useQuery({ queryKey: ['room-scans', roomId], enabled: !!roomId, queryFn: () => api<ScanPage>('/scans/my', { query: { room_id: roomId, page_size: 10 } }) });
