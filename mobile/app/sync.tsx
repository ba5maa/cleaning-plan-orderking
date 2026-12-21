import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { View } from 'react-native';
import { confirmDiscard, lastError } from '../src/features/queueUi';
import { fmtWhen } from '../src/lib/format';
import { phaseLabel, phaseOf, type ItemPhase } from '../src/lib/queue-model';
import { useSync } from '../src/lib/sync';
import type { QueueItem } from '../src/lib/types';
import { AppText, Banner, Button, Card, Chip, EmptyState } from '../src/ui';
import { DetailScroll } from '../src/ui/layout';
import { space, useTheme } from '../src/ui/theme';

const TONE: Record<ItemPhase, 'info' | 'danger' | 'warn' | 'success'> = { 'waiting-scan': 'info', 'waiting-photo': 'info', rejected: 'danger', 'photo-failed': 'warn', complete: 'success' };

function ItemCard({ item }: { item: QueueItem }) {
  const { colors } = useTheme();
  const { retry, discard, skipPhoto } = useSync();
  const phase = phaseOf(item);
  const err = lastError(item);
  const blocked = phase === 'rejected' || phase === 'photo-failed';
  return (
    <Card onPress={() => router.push({ pathname: '/queue/[id]', params: { id: item.scan_id } })} style={{ gap: space.sm }} accessibilityLabel={`${item.room_name ?? 'Room'}: ${phaseLabel[phase]}. Open details`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <AppText variant="subheading" color={colors.ink}>{item.room_name ?? 'Room'}{item.floor != null ? ` · floor ${item.floor}` : ''}</AppText>
          <AppText variant="small" color={colors.muted}>Scanned {fmtWhen(item.scanned_at)}</AppText>
        </View>
        <Chip label={phaseLabel[phase]} tone={TONE[phase]} />
      </View>
      <View style={{ flexDirection: 'row', gap: space.lg }}>
        <StepLine label="Cleaning" state={item.scan_state === 'synced' ? 'done' : item.scan_state === 'rejected' ? 'bad' : 'wait'} />
        <StepLine label="Photo" state={item.photo_state === 'none' ? 'na' : item.photo_state === 'uploaded' ? 'done' : item.photo_state === 'failed' ? 'bad' : 'wait'} />
      </View>
      {err ? <AppText variant="small" color={blocked ? colors.danger : colors.warn}>Last error: {err}</AppText> : null}
      {blocked ? (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button title="Retry" variant="secondary" icon="refresh" onPress={() => void retry(item.scan_id)} style={{ flex: 1, minHeight: 42 }} />
          {phase === 'photo-failed'
            ? <Button title="Skip photo" variant="ghost" onPress={() => void skipPhoto(item.scan_id)} style={{ flex: 1, minHeight: 42 }} />
            : <Button title="Discard" variant="ghost" onPress={() => confirmDiscard(() => void discard(item.scan_id))} style={{ flex: 1, minHeight: 42 }} />}
        </View>
      ) : null}
    </Card>
  );
}

function StepLine({ label, state }: { label: string; state: 'done' | 'wait' | 'bad' | 'na' }) {
  const { colors } = useTheme();
  const m = { done: ['checkmark-circle', colors.success, 'synced'], wait: ['time-outline', colors.info, 'waiting'], bad: ['close-circle', colors.danger, 'failed'], na: ['remove-circle-outline', colors.faint, 'none'] }[state] as ['checkmark-circle', string, string];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Ionicons name={m[0]} size={16} color={m[1]} />
      <AppText variant="small" color={colors.muted}>{label}: <AppText variant="small" color={m[1]} style={{ fontWeight: '600' }}>{m[2]}</AppText></AppText>
    </View>
  );
}

/** "Sync details": every queued item with its two steps, the last error, and retry / discard. */
export default function SyncDetails() {
  const { colors } = useTheme();
  const { items, summary, online, syncing, syncNow, lastSummary } = useSync();
  const sorted = [...items].sort((a, b) => Date.parse(b.scanned_at) - Date.parse(a.scanned_at));
  return (
    <DetailScroll>
      <Card style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <AppText variant="subheading" color={colors.ink}>Connection</AppText>
          <Chip label={online ? 'Online' : 'Offline'} tone={online ? 'success' : 'warn'} icon={online ? 'wifi' : 'cloud-offline'} />
        </View>
        <AppText variant="small" color={colors.muted}>
          {summary.waiting === 0 && summary.attention === 0 ? 'Everything is synced.' : `${summary.waiting} waiting (${summary.scansWaiting} cleaning${summary.scansWaiting === 1 ? '' : 's'}, ${summary.photosWaiting} photo${summary.photosWaiting === 1 ? '' : 's'}) · ${summary.attention} need attention`}
        </AppText>
        {lastSummary && !lastSummary.idle ? <AppText variant="small" color={colors.faint}>Last sync attempt {new Date(lastSummary.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}{lastSummary.reason ? ` - ${lastSummary.reason}` : lastSummary.stoppedBy ? ` - stopped (${lastSummary.stoppedBy})` : ' - ok'}</AppText> : null}
        <Button title={syncing ? 'Syncing…' : 'Sync now'} icon="sync" loading={syncing} disabled={!online || summary.waiting === 0} onPress={() => void syncNow()} variant="secondary" />
      </Card>
      {!online && sorted.length > 0 ? <Banner tone="warn" icon="cloud-offline" title="No connection" message="Items sync by themselves when the phone is online again." /> : null}
      {sorted.length === 0
        ? <EmptyState icon="checkmark-done-circle-outline" title="Nothing waiting" message="Every cleaning and photo on this phone has reached the server." />
        : sorted.map((i) => <ItemCard key={i.scan_id} item={i} />)}
    </DetailScroll>
  );
}
