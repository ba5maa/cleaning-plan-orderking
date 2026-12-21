import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { Image, View } from 'react-native';
import { useScan } from '../../src/features/queries';
import { errorText, fmtFull, fmtWhen } from '../../src/lib/format';
import { phaseLabel, phaseOf } from '../../src/lib/queue-model';
import { useSync } from '../../src/lib/sync';
import { AppText, Button, Card, Chip, DetailRow, ErrorState, Skeleton } from '../../src/ui';
import { DetailScroll } from '../../src/ui/layout';
import { radius, space, useTheme } from '../../src/ui/theme';

/** A confirmed cleaning: photo, checklist, both timestamps, and the sync state (with retry if the photo is still queued). */
export default function ScanDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const q = useScan(id);
  const { items, retry, online } = useSync();
  const queued = items.find((i) => i.scan_id === id);

  if (q.isPending) {
    return <DetailScroll><Card style={{ gap: space.md }}><Skeleton height={220} /><Skeleton width="60%" height={20} /><Skeleton width="40%" /></Card><Card style={{ gap: space.sm }}><Skeleton /><Skeleton /><Skeleton width="70%" /></Card></DetailScroll>;
  }
  if (q.isError) return <DetailScroll refreshing={q.isRefetching} onRefresh={() => void q.refetch()}><ErrorState message={errorText(q.error)} onRetry={() => void q.refetch()} /></DetailScroll>;
  const s = q.data;
  const late = Date.parse(s.synced_at) - Date.parse(s.scanned_at) > 2 * 60_000;
  const checks = s.checklist.filter((c) => c.label !== 'Note');
  const note = s.checklist.find((c) => c.note)?.note;
  return (
    <DetailScroll refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      {s.photo_url
        ? <Image source={{ uri: s.photo_url }} resizeMode="cover" style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: radius.lg, backgroundColor: colors.line }} accessibilityLabel="Proof photo" />
        : <Card style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.xl }}><Ionicons name={queued?.photo_state === 'pending' ? 'cloud-upload-outline' : 'image-outline'} size={32} color={colors.faint} /><AppText variant="small" color={colors.muted}>{queued?.photo_state === 'pending' ? 'Photo is still uploading' : 'No photo for this cleaning'}</AppText></Card>}

      <Card style={{ gap: space.xs }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <AppText variant="heading" color={colors.ink}>{s.room?.name ?? 'Room'}</AppText>
            <AppText variant="small" color={colors.muted}>{s.room ? `Floor ${s.room.floor} · ` : ''}{fmtWhen(s.scanned_at)}</AppText>
          </View>
          <Chip label={queued ? phaseLabel[phaseOf(queued)] : 'Synced'} tone={queued ? 'info' : 'success'} icon={queued ? 'cloud-upload' : 'checkmark-circle'} />
        </View>
        {s.room ? <Button title="Open room" variant="ghost" icon="business-outline" onPress={() => router.push({ pathname: '/room/[roomId]', params: { roomId: s.room!.id } })} style={{ alignSelf: 'flex-start', minHeight: 36, paddingHorizontal: 0 }} /> : null}
      </Card>

      <Card>
        <AppText variant="subheading" color={colors.ink} style={{ marginBottom: space.xs }}>Times</AppText>
        <DetailRow label="Scanned (on the phone)" value={fmtFull(s.scanned_at)} />
        <DetailRow label="Synced (server clock)" value={fmtFull(s.synced_at)} />
        {late ? <DetailRow label="Delivery" value="Scanned offline, synced later" valueColor={colors.info} /> : <DetailRow label="Delivery" value="Synced right away" />}
      </Card>

      <Card style={{ gap: space.xs }}>
        <AppText variant="subheading" color={colors.ink}>Checklist {checks.length ? <AppText color={colors.muted}>({checks.filter((c) => c.checked).length}/{checks.length})</AppText> : null}</AppText>
        {checks.length === 0 ? <AppText variant="small" color={colors.muted}>No checklist was filled in.</AppText> : checks.map((c) => (
          <View key={c.label} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 6 }}>
            <Ionicons name={c.checked ? 'checkbox' : 'square-outline'} size={22} color={c.checked ? colors.success : colors.faint} />
            <AppText color={c.checked ? colors.ink : colors.muted}>{c.label}</AppText>
          </View>
        ))}
        {note ? <View style={{ marginTop: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surfaceAlt }}><AppText variant="caption" color={colors.muted}>NOTE</AppText><AppText color={colors.ink}>{note}</AppText></View> : null}
      </Card>

      {queued && (phaseOf(queued) === 'waiting-photo' || phaseOf(queued) === 'photo-failed') ? (
        <Card style={{ gap: space.sm }}>
          <AppText variant="subheading" color={colors.ink}>Photo status</AppText>
          <AppText variant="small" color={colors.muted}>{queued.photo_error ?? (online ? 'Waiting for the next sync.' : 'Offline - it uploads when you reconnect.')}</AppText>
          <Button title="Retry photo upload" icon="refresh" variant="secondary" onPress={() => void retry(queued.scan_id)} />
        </Card>
      ) : null}
      <AppText variant="small" color={colors.faint} selectable>Scan ID {s.id}</AppText>
    </DetailScroll>
  );
}
