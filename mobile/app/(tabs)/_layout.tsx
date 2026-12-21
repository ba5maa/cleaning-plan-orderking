import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSync } from '../../src/lib/sync';
import { useTheme } from '../../src/ui/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
function icon(on: IconName, off: IconName) {
  function TabIcon({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) {
    return <Ionicons name={focused ? on : off} size={size} color={color as string} />;
  }
  return TabIcon;
}

/** Extra breathing room under the labels, on top of the device's own bottom inset (home indicator / Android nav bar). */
const EXTRA_BOTTOM = 8;
const BAR_CONTENT = 52;

export default function TabsLayout() {
  const { pendingCount, failedCount } = useSync();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const badge = pendingCount + failedCount;
  const bottom = insets.bottom + EXTRA_BOTTOM;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.faint,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarStyle: { borderTopColor: colors.line, backgroundColor: colors.surface, height: BAR_CONTENT + bottom, paddingTop: 6, paddingBottom: bottom },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Rooms', tabBarIcon: icon('business', 'business-outline') }} />
      <Tabs.Screen name="scan" options={{ title: 'Scan', tabBarIcon: icon('qr-code', 'qr-code-outline') }} />
      <Tabs.Screen name="history" options={{ title: 'History', tabBarIcon: icon('time', 'time-outline'), tabBarBadge: badge > 0 ? badge : undefined, tabBarBadgeStyle: { backgroundColor: failedCount > 0 ? colors.danger : colors.info, color: '#fff' } }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-circle', 'person-circle-outline') }} />
    </Tabs>
  );
}
