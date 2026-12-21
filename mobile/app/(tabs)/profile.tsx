import { router } from 'expo-router';
import { Alert, ScrollView, View } from 'react-native';
import { TabScreen } from '../../src/features/TabScreen';
import { unregisterPush, useNotifications } from '../../src/features/notifications';
import { API_URL } from '../../src/lib/config';
import { useAuth } from '../../src/lib/auth';
import { fmtTime } from '../../src/lib/format';
import { useSync } from '../../src/lib/sync';
import { AppText, Button, Card, Chip, ListRow, ScreenHeader } from '../../src/ui';
import { space, useTheme } from '../../src/ui/theme';

const MODE_LABEL = { system: 'Follow system', light: 'Light', dark: 'Dark' } as const;

export default function ProfileScreen() {
  const { colors, mode } = useTheme();
  const { session, logout } = useAuth();
  const { online, summary, syncing, syncNow, lastSummary } = useSync();
  const notif = useNotifications();
  const user = session?.user;
  if (!user) return null;

  function confirmLogout(): void {
    const waiting = summary.waiting + summary.attention;
    Alert.alert('Sign out?', waiting > 0 ? `${waiting} item${waiting === 1 ? ' is' : 's are'} still on this phone. They stay saved and sync when you sign in again.` : 'You will need to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void unregisterPush().finally(() => logout()) },
    ]);
  }

  const last = lastSummary && !lastSummary.idle ? fmtTime(new Date(lastSummary.at).toISOString()) : null;
  const syncDetail = !online ? 'Offline' : syncing ? 'Syncing…' : summary.waiting > 0 ? `${summary.waiting} waiting${summary.lastError ? ` - ${summary.lastError}` : ''}` : summary.attention > 0 ? `${summary.attention} need attention` : last ? `All synced · last ${last}` : 'All synced';
  return (
    <TabScreen banner={false}>
      <ScreenHeader title="Profile" />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingTop: 0, gap: space.lg }}>
        <Card style={{ alignItems: 'center', gap: space.sm }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
            <AppText variant="heading" color={colors.onBrand}>{user.name.trim().slice(0, 1).toUpperCase() || '?'}</AppText>
          </View>
          <AppText variant="heading" color={colors.ink}>{user.name}</AppText>
          <AppText color={colors.muted}>{user.email}</AppText>
          <Chip label={user.role} tone={user.role === 'admin' ? 'info' : 'neutral'} />
        </Card>

        <Card style={{ paddingHorizontal: 0, paddingVertical: space.xs }}>
          <ListRow icon="create-outline" title="Name" detail={user.name} onPress={() => router.push('/edit-name')} />
          <ListRow icon="key-outline" title="Change password" onPress={() => router.push('/change-password')} />
          <ListRow icon="color-palette-outline" title="Appearance" detail={MODE_LABEL[mode]} onPress={() => router.push('/appearance')} />
          <ListRow icon="notifications-outline" title="Notifications" detail={notif.summary} onPress={() => router.push('/notifications')} />
        </Card>

        <Card style={{ gap: space.md, paddingHorizontal: 0 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.lg }}>
            <AppText variant="subheading" color={colors.ink}>Sync status</AppText>
            <Chip label={online ? 'Online' : 'Offline'} tone={online ? 'success' : 'warn'} icon={online ? 'wifi' : 'cloud-offline'} />
          </View>
          <ListRow icon="cloud-upload-outline" title="Sync details" detail={syncDetail} onPress={() => router.push('/sync')} />
          <View style={{ paddingHorizontal: space.lg }}>
            <Button title={syncing ? 'Syncing…' : 'Sync now'} variant="secondary" icon="sync" loading={syncing} disabled={!online} onPress={() => void syncNow()} />
          </View>
        </Card>

        <Button title="Sign out" variant="danger" icon="log-out-outline" onPress={confirmLogout} />
        <AppText variant="small" color={colors.faint} style={{ textAlign: 'center' }}>OrderKing Cleaning · API {API_URL}</AppText>
      </ScrollView>
    </TabScreen>
  );
}
