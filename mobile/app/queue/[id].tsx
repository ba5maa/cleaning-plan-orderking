import { router, useLocalSearchParams } from 'expo-router';
import { Image, View } from 'react-native';
import { confirmDiscard, lastError } from '../../src/features/queueUi';
import { errorText, fmtFull } from '../../src/lib/format';
import { phaseLabel, phaseOf } from '../../src/lib/queue-model';
import { useSync } from '../../src/lib/sync';
import { AppText, Banner, Button, Card, Chip, DetailRow, EmptyState } from '../../src/ui';
import { DetailScroll } from '../../src/ui/layout';
import { radius, space, useTheme } from '../../src/ui/theme';

const STATE_TONE = { synced: 'success', uploaded: 'success', pending: 'info', rejected: 'danger', failed: 'danger', none: 'neutral' } as const;

/** One queued cleaning: what is stored on the phone, the state of each step, errors and actions. */
export default function QueueItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const { items, syncing, online, syncNow, retry, discard, skipPhoto } = useSync();
  const item = items.find((i) => i.scan_id === id);

  if (!item) {
    return (
      <DetailScroll>
        <EmptyState icon="checkmark-circle-outline" title="This item is synced" message="It has left the queue because both the cleaning and its photo reached the server. Look for it in History." action={<Button title="Open History" variant="secondary" onPress={() => router.replace('/history')} />} />
      </DetailScroll>
    );
  }
  const phase = phaseOf(item);
  const blocked = phase === 'rejected' || phase === 'photo-failed';
  const err = lastError(item);
  const done = item.checklist.filter((c) => c.checked && c.label !== 'Note').length;
  const total = item.checklist.filter((c) => c.label !== 'Note').length;
  const note = item.checklist.find((c) => c.note)?.note;
  return (
    <DetailScroll>
      <Card style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <AppText variant="heading" color={colors.ink}>{item.room_name ?? 'Room'}</AppText>
            <AppText variant="small" color={colors.muted}>{item.floor != null ? `Floor ${item.floor}` : 'Floor unknown'}</AppText>
          </View>
          <Chip label={phaseLabel[phase]} tone={blocked ? 'danger' : 'info'} />
        </View>
        {err ? <Banner tone={blocked ? 'danger' : 'warn'} icon="alert-circle" title="Last error" message={err} /> : null}
      </Card>

      <Card>
        <AppText variant="subheading" color={colors.ink} style={{ marginBottom: space.xs }}>Sync steps</AppText>
        <DetailRow label="1. Cleaning" value={<Chip label={item.scan_state} tone={STATE_TONE[item.scan_state]} />} />
        <DetailRow label="2. Photo" value={<Chip label={item.photo_state === 'none' ? 'no photo' : item.photo_state} tone={STATE_TONE[item.photo_state]} />} />
        <DetailRow label="Cleaning attempts" value={String(item.scan_attempts)} />
        <DetailRow label="Photo attempts" value={String(item.photo_attempts)} />
        <DetailRow label="Last attempt" value={item.last_attempt_at ? fmtFull(item.last_attempt_at) : 'Not tried yet'} />
        <DetailRow label="Connection" value={online ? 'Online' : 'Offline'} />
      </Card>

      <Card>
        <AppText variant="subheading" color={colors.ink} style={{ marginBottom: space.xs }}>On this phone</AppText>
        <DetailRow label="Scanned at" value={fmtFull(item.scanned_at)} />
        <DetailRow label="Checklist" value={total ? `${done}/${total} checked` : 'None'} />
        {note ? <DetailRow label="Note" value={note} /> : null}
        <DetailRow label="Scan ID" value={item.scan_id} mono />
        {item.photo_uri ? <Image source={{ uri: item.photo_uri }} style={{ width: '100%', height: 200, borderRadius: radius.md, marginTop: space.md, backgroundColor: colors.line }} accessibilityLabel="Queued proof photo" /> : null}
      </Card>

      <View style={{ gap: space.sm }}>
        {!blocked ? <Button title={syncing ? 'Syncing…' : 'Sync now'} icon="sync" variant="secondary" loading={syncing} disabled={!online} onPress={() => void syncNow().catch((e) => errorText(e))} /> : null}
        {blocked ? <Button title="Retry" icon="refresh" onPress={() => void retry(item.scan_id)} /> : null}
        {phase === 'photo-failed' ? <Button title="Skip the photo" variant="secondary" onPress={() => void skipPhoto(item.scan_id).then(() => router.back())} /> : null}
        {phase === 'rejected' || phase === 'waiting-scan' ? <Button title="Discard this scan" variant="danger" onPress={() => confirmDiscard(() => void discard(item.scan_id).then(() => router.back()))} /> : null}
      </View>
    </DetailScroll>
  );
}
