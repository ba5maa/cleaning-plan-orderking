import { router } from 'expo-router';
import { View } from 'react-native';
import { Banner, Button } from '../ui';
import { space } from '../ui/theme';
import { useNotifications } from './notifications';

/** A polite, dismissible nudge. Nothing is requested from the OS until the user taps "Set up". */
export function NotificationPrompt() {
  const n = useNotifications();
  if (n.permission !== 'undetermined' || n.promptDismissed) return null;
  return (
    <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
      <Banner tone="info" icon="notifications-outline" title="Get alerts for overdue rooms?" message="We'll only notify you when a room of yours runs past its window."
        action={<View style={{ flexDirection: 'row', gap: space.xs }}>
          <Button title="Later" variant="ghost" onPress={n.dismissPrompt} style={{ minHeight: 38, paddingHorizontal: space.sm }} />
          <Button title="Set up" variant="secondary" onPress={() => router.push('/notifications')} style={{ minHeight: 38, paddingHorizontal: space.md }} />
        </View>} />
    </View>
  );
}
