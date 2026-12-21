import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../ui/theme';
import { SyncBanner } from './SyncBanner';

/** Tab screens own the status-bar area (no native header); the tab bar below handles the bottom inset. */
export function TabScreen({ children, banner = true }: { children: ReactNode; banner?: boolean }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      {banner ? <SyncBanner /> : null}
      {children}
    </View>
  );
}
