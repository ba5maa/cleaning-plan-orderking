import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { Image, Pressable, View } from 'react-native';
import { useRoomScans } from '../../src/features/queries';
import { useMyRooms, useRoomViews } from '../../src/features/rooms';
import { errorText, fmtTime, fmtWhen, frequencyLabel } from '../../src/lib/format';
import { useSync } from '../../src/lib/sync';
import { AppText, Button, Card, Chip, DetailRow, EmptyState, ErrorState, PendingBadge, Skeleton, StatusChip } from '../../src/ui';
import { DetailScroll } from '../../src/ui/layout';
import { radius, space, useTheme } from '../../src/ui/theme';

/** One room: today's window(s) and status, the schedule, last cleaned and this room's recent history. */
export default function RoomDetail() {
  const { roomId } = useLocalSearchParams<{ roomId: string }>();
  const { colors } = useTheme();
  const rooms = useMyRooms();
  const views = useRoomViews(rooms.data).filter((r) => r.room_id === roomId);
  const history = useRoomScans(roomId);
  const { items } = useSync();
  const waiting = items.filter((i) => i.room_id === roomId);

  const first = views[0];
  const scans = history.data?.items ?? [];
  const name = first?.room_name ?? scans[0]?.room?.name ?? waiting[0]?.room_name ?? 'Room';
  const floor = first?.floor ?? scans[0]?.room?.floor ?? waiting[0]?.floor ?? null;
  const lastCleaned = scans[0]?.scanned_at ?? waiting[0]?.scanned_at ?? null;
  const loading = rooms.isPending || history.isPending;
  const refreshing = rooms.isRefetching || history.isRefetching;
  const refresh = (): void => { void rooms.refetch(); void history.refetch(); };

  if (loading && !first && waiting.length === 0) {
    return <DetailScroll><Card style={{ gap: space.md }}><Skeleton width="60%" height={24} /><Skeleton width="30%" /></Card><Card style={{ gap: space.sm }}><Skeleton /><Skeleton /><Skeleton width="70%" /></Card></DetailScroll>;
  }
  if (rooms.isError && history.isError && !first) {
    return <DetailScroll refreshing={refreshing} onRefresh={refresh}><ErrorState message={errorText(rooms.error)} onRetry={refresh} /></DetailScroll>;
  }
  return (
    <DetailScroll refreshing={refreshing} onRefresh={refresh}>
      <Card style={{ gap: space.sm }}>
        <AppText variant="title" color={colors.ink}>{name}</AppText>
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', flexWrap: 'wrap' }}>
          {floor != null ? <Chip label={`Floor ${floor}`} tone="neutral" icon="layers-outline" /> : null}
          {first ? <StatusChip status={first.shownStatus} /> : <Chip label="Not scheduled today" tone="neutral" />}
          {first?.pending ? <PendingBadge failed={first.pending.scan_state === 'rejected' || first.pending.photo_state === 'failed'} /> : null}
        </View>
      </Card>

      {views.length > 0 ? views.map((v) => (
        <Card key={`${v.schedule_id}-${v.date}`}>
          <AppText variant="subheading" color={colors.ink} style={{ marginBottom: space.xs }}>{views.length > 1 ? `Schedule ${v.window_start}–${v.window_end}` : 'Schedule'}</AppText>
          <DetailRow label="Cleaning window" value={`${v.window_start} – ${v.window_end}`} />
          <DetailRow label="Repeats" value={frequencyLabel(v.frequency, v.days_of_week)} />
          <DetailRow label="Assigned to" value="You" />
          <DetailRow label="Status today" value={<StatusChip status={v.shownStatus} />} />
          {v.scanned_at ? <DetailRow label="Done at" value={fmtTime(v.scanned_at)} /> : null}
        </Card>
      )) : <Card><AppText variant="small" color={colors.muted}>This room is not scheduled for you today.</AppText></Card>}

      <Card>
        <DetailRow label="Last cleaned" value={lastCleaned ? fmtWhen(lastCleaned) : 'Never by you'} />
      </Card>

      <View style={{ gap: space.sm }}>
        <AppText variant="subheading" color={colors.ink}>Recent history</AppText>
        {history.isPending ? <Card style={{ gap: space.sm }}><Skeleton /><Skeleton width="70%" /></Card>
          : history.isError ? <ErrorState message={errorText(history.error)} onRetry={() => void history.refetch()} />
          : scans.length === 0 ? <EmptyState icon="time-outline" title="No cleanings yet" message="Your confirmed cleanings of this room will appear here." />
          : scans.map((s) => (
            <Pressable key={s.id} onPress={() => router.push({ pathname: '/scan/[id]', params: { id: s.id } })} accessibilityRole="button" accessibilityLabel={`Cleaning ${fmtWhen(s.scanned_at)}. Open details`}>
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                {s.photo_url ? <Image source={{ uri: s.photo_url }} style={{ width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.line }} /> : <View style={{ width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="checkmark" size={22} color={colors.success} /></View>}
                <View style={{ flex: 1 }}>
                  <AppText variant="subheading" color={colors.ink}>{fmtWhen(s.scanned_at)}</AppText>
                  <AppText variant="small" color={colors.muted}>{s.checklist.filter((c) => c.label !== 'Note' && c.checked).length}/{s.checklist.filter((c) => c.label !== 'Note').length} checked{s.has_photo ? ' · photo' : ''}</AppText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.faint} />
              </Card>
            </Pressable>
          ))}
        {history.data?.has_more ? <AppText variant="small" color={colors.muted} style={{ textAlign: 'center' }}>Showing the latest {scans.length}. Older cleanings are in History.</AppText> : null}
      </View>
      {waiting.length > 0 ? <Button title={`${waiting.length} waiting to sync - view`} variant="secondary" icon="cloud-upload-outline" onPress={() => router.push('/sync')} /> : null}
    </DetailScroll>
  );
}
