import { router } from 'expo-router';
import { View } from 'react-native';
import { phaseLabel } from '../lib/queue-model';
import { useSync } from '../lib/sync';
import { Banner, Button } from '../ui';
import { space } from '../ui/theme';

const short = (s: string | null): string | undefined => (s ? (s.length > 90 ? `${s.slice(0, 87)}…` : s) : undefined);
const openDetails = (): void => router.push('/sync');
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;

/**
 * Accurate sync status on every tab (disappears when everything is synced):
 *   offline -> syncing -> N waiting (with the last error, if any) -> needs attention -> "all synced" flash.
 * Tapping a banner opens Sync details.
 */
export function SyncBanner() {
  const { online, summary, syncing, syncNow, flash } = useSync();
  const banners = [];
  if (!online) {
    banners.push(
      <Banner key="offline" tone="warn" icon="cloud-offline" title="You're offline" onPress={openDetails}
        message={summary.waiting > 0 ? `${plural(summary.waiting, 'cleaning')} saved on this phone - syncs automatically when you're back online.` : 'Scans are saved on this phone and sync when you reconnect.'} />,
    );
  } else if (syncing) {
    banners.push(<Banner key="syncing" tone="info" icon="sync" title="Syncing…" message={summary.waiting > 0 ? `${plural(summary.waiting, 'cleaning')} to send` : undefined} onPress={openDetails} />);
  } else if (summary.waiting > 0) {
    const parts = [summary.scansWaiting > 0 ? plural(summary.scansWaiting, 'cleaning') : null, summary.photosWaiting > 0 ? plural(summary.photosWaiting, 'photo') : null].filter(Boolean).join(' + ');
    banners.push(
      <Banner key="pending" tone={summary.lastError ? 'warn' : 'info'} icon={summary.lastError ? 'alert-circle' : 'cloud-upload'} title={`${parts} waiting to sync`} onPress={openDetails}
        message={short(summary.lastError) ?? phaseLabel['waiting-scan']}
        action={<Button title="Sync now" variant="secondary" onPress={() => void syncNow()} style={{ minHeight: 38, paddingHorizontal: space.md }} />} />,
    );
  }
  if (summary.attention > 0) {
    banners.push(
      <Banner key="failed" tone="danger" icon="warning" title={`${plural(summary.attention, 'item')} need${summary.attention === 1 ? 's' : ''} attention`} message="Tap to see what failed, then retry or discard." onPress={openDetails}
        action={<Button title="Review" variant="secondary" onPress={openDetails} style={{ minHeight: 38, paddingHorizontal: space.md }} />} />,
    );
  }
  if (flash && online && summary.waiting === 0 && summary.attention === 0 && !syncing) banners.push(<Banner key="ok" tone="success" icon="checkmark-circle" title={flash} />);
  if (banners.length === 0) return null;
  return <View style={{ paddingHorizontal: space.lg, gap: space.sm, paddingBottom: space.sm }}>{banners}</View>;
}
