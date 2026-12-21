import type { ReactNode } from 'react';
import { Keyboard, Pressable, RefreshControl, ScrollView, type StyleProp, type ViewStyle } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space, useTheme } from './theme';

/**
 * Scroll container for any screen with inputs: the focused field scrolls above the keyboard
 * (react-native-keyboard-controller, bundled in Expo Go), taps on buttons still work while the keyboard is
 * open (`handled`), tapping empty space or dragging dismisses it.
 */
export function FormScroll({ children, contentStyle, withBottomInset = true, withTopInset = false, refreshing, onRefresh }: {
  children: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  withBottomInset?: boolean;
  withTopInset?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  return (
    <KeyboardAwareScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      bottomOffset={24}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      showsVerticalScrollIndicator={false}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.brand} /> : undefined}
      contentContainerStyle={[{ flexGrow: 1, padding: space.lg, gap: space.lg, paddingTop: space.lg + (withTopInset ? insets.top : 0), paddingBottom: space.xl + (withBottomInset ? insets.bottom : 0) }, contentStyle]}
    >
      <Pressable onPress={Keyboard.dismiss} accessible={false} style={{ flexGrow: 1, gap: space.lg }}>{children}</Pressable>
    </KeyboardAwareScrollView>
  );
}

/** Plain scrolling detail screen (no inputs) with pull-to-refresh and a bottom safe-area inset. */
export function DetailScroll({ children, refreshing, onRefresh, contentStyle }: { children: ReactNode; refreshing?: boolean; onRefresh?: () => void; contentStyle?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={[{ padding: space.lg, gap: space.lg, paddingBottom: space.xl + insets.bottom }, contentStyle]}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.brand} /> : undefined}
    >
      {children}
    </ScrollView>
  );
}
