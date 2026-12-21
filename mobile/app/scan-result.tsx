import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fmtTime } from '../src/lib/format';
import { phaseOf } from '../src/lib/queue-model';
import { useSync } from '../src/lib/sync';
import { AppText, Button, Card } from '../src/ui';
import { radius, space, useTheme } from '../src/ui/theme';

/** Confirmation. Live: an offline "saved" result flips to "confirmed" by itself when the auto-sync lands. */
export default function ScanResult() {
  const { scanId } = useLocalSearchParams<{ scanId: string }>();
  const { colors } = useTheme();
  const { items, online, syncing, syncNow, discard, retry } = useSync();
  const insets = useSafeAreaInsets();
  const item = items.find((i) => i.scan_id === scanId);
  const phase = item ? phaseOf(item) : 'complete';

  type V = { icon: 'checkmark-circle'; tone: string; soft: string; title: string; text: string };
  const views: Record<string, V> = {
    complete: { icon: 'checkmark-circle', tone: colors.success, soft: colors.successSoft, title: 'Cleaning confirmed', text: 'Your cleaning (and photo) are recorded on the server.' },
    'waiting-photo': { icon: 'checkmark-circle', tone: colors.success, soft: colors.successSoft, title: 'Cleaning confirmed', text: online ? 'The server has your cleaning. The photo is still uploading - you can leave this screen.' : 'The server has your cleaning. The photo uploads when you are back online.' },
    'photo-failed': { icon: 'checkmark-circle', tone: colors.warn, soft: colors.warnSoft, title: 'Cleaning confirmed, photo failed', text: item?.photo_error ?? 'The photo could not be uploaded. Open Sync details to retry.' },
    'waiting-scan': { icon: (online ? 'cloud-upload' : 'cloud-offline') as 'checkmark-circle', tone: colors.info, soft: colors.infoSoft, title: online ? 'Saved - syncing…' : 'Saved offline', text: online ? (item?.scan_error ?? 'It will be confirmed in a moment. You can leave this screen.') : "No connection. It's stored on this phone and syncs automatically when you're back online - nothing is lost." },
    rejected: { icon: 'close-circle' as 'checkmark-circle', tone: colors.danger, soft: colors.dangerSoft, title: "Couldn't confirm this scan", text: item?.scan_error ?? 'The server rejected this scan.' },
  };
  const view = views[phase] ?? views.complete!;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingHorizontal: space.xl, paddingTop: insets.top + space.xxl, paddingBottom: insets.bottom + space.lg }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg }}>
        <View style={{ width: 120, height: 120, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: view.soft }}><Ionicons name={view.icon} size={64} color={view.tone} /></View>
        <AppText variant="title" color={colors.ink} style={{ textAlign: 'center' }} testID="result-title">{view.title}</AppText>
        <AppText color={colors.muted} style={{ textAlign: 'center', maxWidth: 320 }}>{view.text}</AppText>
        {item ? (
          <Card onPress={() => router.push({ pathname: '/queue/[id]', params: { id: item.scan_id } })} style={{ alignSelf: 'stretch', gap: 4 }}>
            <AppText variant="subheading" color={colors.ink}>{item.room_name ?? 'Room'}{item.floor != null ? ` · floor ${item.floor}` : ''}</AppText>
            <AppText variant="small" color={colors.muted}>Scanned {fmtTime(item.scanned_at)} · {item.checklist.filter((c) => c.checked).length}/{item.checklist.length} checked{item.photo_state === 'pending' || item.photo_state === 'failed' ? ' · photo' : ''}</AppText>
            <AppText variant="small" color={colors.brand}>View sync details</AppText>
          </Card>
        ) : null}
      </View>
      <View style={{ gap: space.sm }}>
        {(phase === 'waiting-scan' || phase === 'waiting-photo') && online ? <Button title="Sync now" variant="secondary" icon="sync" loading={syncing} onPress={() => void syncNow()} /> : null}
        {(phase === 'rejected' || phase === 'photo-failed') && item ? (
          <>
            <Button title="Try again" variant="secondary" icon="refresh" onPress={() => void retry(item.scan_id)} />
            {phase === 'rejected' ? <Button title="Discard this scan" variant="danger" onPress={() => void discard(item.scan_id).then(() => router.replace('/'))} /> : null}
          </>
        ) : null}
        <Button title="Back to rooms" onPress={() => router.replace('/')} testID="result-done" />
        <Button title="Scan another room" variant="ghost" onPress={() => router.replace('/scan')} />
      </View>
    </View>
  );
}
