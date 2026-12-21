import { Ionicons } from '@expo/vector-icons';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, FlatList, Image, RefreshControl, View } from 'react-native';
import { TabScreen } from '../../src/features/TabScreen';
import { api } from '../../src/lib/api';
import { errorText, fmtWhen } from '../../src/lib/format';
import { phaseLabel, phaseOf } from '../../src/lib/queue-model';
import { useSync } from '../../src/lib/sync';
import type { QueueItem, ScanPage, ScanRecord } from '../../src/lib/types';
import { AppText, Button, Card, EmptyState, ErrorState, PendingBadge, ScreenHeader, SectionLabel, Skeleton } from '../../src/ui';
import { radius, space, useTheme } from '../../src/ui/theme';

type Row = { kind: 'label'; id: string; text: string } | { kind: 'pending'; id: string; item: QueueItem } | { kind: 'scan'; id: string; scan: ScanRecord };

function PendingRow({ item }: { item: QueueItem }) {
  const { colors } = useTheme();
  const phase = phaseOf(item);
  const attention = phase === 'rejected' || phase === 'photo-failed';
  const detail = item.scan_state === 'pending' ? item.scan_error : item.photo_error;
  return (
    <Card onPress={() => router.push({ pathname: '/queue/[id]', params: { id: item.scan_id } })} style={{ gap: space.sm, borderWidth: 1, borderColor: attention ? colors.danger : colors.info }} accessibilityLabel={`${item.room_name ?? 'Room'}, ${phaseLabel[phase]}. Open details`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <AppText variant="subheading" color={colors.ink}>{item.room_name ?? 'Room'}{item.floor != null ? ` · floor ${item.floor}` : ''}</AppText>
          <AppText variant="small" color={colors.muted}>{fmtWhen(item.scanned_at)}</AppText>
        </View>
        <PendingBadge failed={attention} />
      </View>
      <AppText variant="small" color={attention ? colors.danger : colors.muted}>{phaseLabel[phase]}{detail ? ` - ${detail}` : ''}</AppText>
    </Card>
  );
}

function ScanRow({ scan }: { scan: ScanRecord }) {
  const { colors } = useTheme();
  const done = scan.checklist.filter((c) => c.checked).length;
  return (
    <Card onPress={() => router.push({ pathname: '/scan/[id]', params: { id: scan.id } })} style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }} accessibilityLabel={`${scan.room?.name ?? 'Room'}, ${fmtWhen(scan.scanned_at)}. Open details`}>
      {scan.photo_url ? <Image source={{ uri: scan.photo_url }} style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.line }} accessibilityLabel="Proof photo" /> : <View style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="checkmark" size={26} color={colors.success} /></View>}
      <View style={{ flex: 1 }}>
        <AppText variant="subheading" color={colors.ink} numberOfLines={1}>{scan.room?.name ?? 'Room'}{scan.room ? ` · floor ${scan.room.floor}` : ''}</AppText>
        <AppText variant="small" color={colors.muted}>{fmtWhen(scan.scanned_at)}</AppText>
        <AppText variant="small" color={colors.faint}>{scan.checklist.length ? `${done}/${scan.checklist.length} checked` : 'No checklist'}{scan.has_photo ? ' · photo' : ''}</AppText>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.faint} />
    </Card>
  );
}

export default function HistoryScreen() {
  const { colors } = useTheme();
  const { items: queue } = useSync();
  const q = useInfiniteQuery({
    queryKey: ['history'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => api<ScanPage>('/scans/my', { query: { page: pageParam, page_size: 20 } }),
    getNextPageParam: (last) => (last.has_more ? last.page + 1 : undefined),
  });

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const pending = [...queue].sort((a, b) => Date.parse(b.scanned_at) - Date.parse(a.scanned_at));
    if (pending.length) {
      out.push({ kind: 'label', id: 'l-pending', text: 'Waiting to sync' });
      for (const item of pending) out.push({ kind: 'pending', id: `p-${item.scan_id}`, item });
    }
    const inQueue = new Set(queue.map((i) => i.scan_id)); // a scan whose photo is still queued is shown above, once
    const scans = (q.data?.pages.flatMap((p) => p.items) ?? []).filter((s) => !inQueue.has(s.id));
    if (scans.length) {
      out.push({ kind: 'label', id: 'l-done', text: 'Confirmed cleanings' });
      for (const scan of scans) out.push({ kind: 'scan', id: `s-${scan.id}`, scan });
    }
    return out;
  }, [queue, q.data]);

  return (
    <TabScreen>
      <ScreenHeader title="History" subtitle={q.data ? `${q.data.pages[0]?.total ?? 0} confirmed cleanings` : undefined} />
      {q.isPending && queue.length === 0 ? (
        <View style={{ padding: space.lg, gap: space.md }}>{[0, 1, 2, 3, 4].map((i) => <Card key={i} style={{ flexDirection: 'row', gap: space.md }}><Skeleton width={52} height={52} /><View style={{ flex: 1, gap: 8 }}><Skeleton width="60%" height={16} /><Skeleton width="40%" /></View></Card>)}</View>
      ) : q.isError && rows.length === 0 ? (
        <ErrorState message={errorText(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.id}
          renderItem={({ item }) => item.kind === 'label' ? <SectionLabel>{item.text}</SectionLabel> : (
            <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>{item.kind === 'pending' ? <PendingRow item={item.item} /> : <ScanRow scan={item.scan} />}</View>
          )}
          contentContainerStyle={{ paddingBottom: space.xl, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} tintColor={colors.brand} colors={[colors.brand]} />}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage(); }}
          ListEmptyComponent={<EmptyState icon="time-outline" title="No cleanings yet" message="Scan a room's QR code and your confirmed cleanings will appear here." />}
          ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator style={{ padding: space.lg }} color={colors.brand} /> : q.isError ? <Button title="Couldn't load more - retry" variant="ghost" onPress={() => void q.fetchNextPage()} /> : undefined}
        />
      )}
    </TabScreen>
  );
}
