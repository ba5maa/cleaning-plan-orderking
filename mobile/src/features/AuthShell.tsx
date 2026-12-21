import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../ui';
import { FormScroll } from '../ui/layout';
import { Logo } from '../ui/Logo';
import { space, useTheme } from '../ui/theme';

/** Shared frame for login / register / forgot password: the brand logo, a title, and a keyboard-aware form. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <FormScroll withTopInset contentStyle={{ padding: space.xl, paddingTop: insets.top + space.xxl }}>
      <View style={{ alignItems: 'center', gap: space.xl, marginBottom: space.md }}>
        <Logo layout="stacked" size={64} />
        <View style={{ alignItems: 'center' }}>
          <AppText variant="title" color={colors.ink} style={{ textAlign: 'center' }}>{title}</AppText>
          <AppText color={colors.muted} style={{ textAlign: 'center', marginTop: space.xs }}>{subtitle}</AppText>
        </View>
      </View>
      <View style={{ gap: space.lg }}>{children}</View>
    </FormScroll>
  );
}
