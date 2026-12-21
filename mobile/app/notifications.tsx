import { Ionicons } from '@expo/vector-icons';
import { Linking, View } from 'react-native';
import { useNotifications } from '../src/features/notifications';
import { AppText, Banner, Button, Card, Chip } from '../src/ui';
import { DetailScroll } from '../src/ui/layout';
import { space, useTheme } from '../src/ui/theme';

export default function NotificationsScreen() {
  const { colors } = useTheme();
  const n = useNotifications();
  const on = n.permission === 'granted';
  return (
    <DetailScroll>
      <Card style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="notifications" size={22} color={colors.brand} /></View>
          <View style={{ flex: 1 }}>
            <AppText variant="subheading" color={colors.ink}>Overdue room alerts</AppText>
            <AppText variant="small" color={colors.muted}>Get a notification when one of your rooms reaches the end of its cleaning window without a scan.</AppText>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <Chip label={on ? 'Allowed' : n.permission === 'denied' ? 'Blocked' : 'Not asked'} tone={on ? 'success' : n.permission === 'denied' ? 'danger' : 'neutral'} />
          {on ? <Chip label={n.remote === 'registered' ? 'Push active' : 'On-device reminders'} tone={n.remote === 'registered' ? 'success' : 'info'} /> : null}
        </View>
        {n.error ? <Banner tone="danger" icon="alert-circle" title={n.error} /> : null}
        {n.permission === 'denied' ? (
          <>
            <Banner tone="warn" icon="notifications-off" title="Notifications are blocked" message="You can turn them on for OrderKing in your phone's Settings." />
            <Button title="Open Settings" icon="settings-outline" onPress={() => void Linking.openSettings()} />
          </>
        ) : on ? (
          <Button title="Turn off alerts" variant="secondary" loading={n.busy} onPress={() => void n.disable()} />
        ) : (
          <Button title="Turn on alerts" icon="notifications-outline" loading={n.busy} onPress={() => void n.enable()} />
        )}
      </Card>

      {on ? (
        <Card style={{ gap: space.sm }}>
          <AppText variant="subheading" color={colors.ink}>How you are being alerted</AppText>
          {n.remote === 'registered'
            ? <AppText variant="small" color={colors.muted}>Push notifications are active. The server sends one alert per overdue room, even when the app is closed.</AppText>
            : <AppText variant="small" color={colors.muted}>{n.remoteReason ?? 'Push is not set up on this phone.'}</AppText>}
          {n.remote !== 'registered' ? <AppText variant="small" color={colors.muted}>{`On-device reminders: ${n.localCount} scheduled for rooms that are still due today. A reminder is cancelled as soon as you scan the room.`}</AppText> : null}
        </Card>
      ) : null}
    </DetailScroll>
  );
}
