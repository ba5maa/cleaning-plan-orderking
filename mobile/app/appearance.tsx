import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';
import { AppText, Card } from '../src/ui';
import { DetailScroll } from '../src/ui/layout';
import { space, useTheme, type ThemeMode } from '../src/ui/theme';

const OPTIONS: { mode: ThemeMode; title: string; detail: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { mode: 'system', title: 'Follow system', detail: 'Match your phone\'s light or dark setting', icon: 'phone-portrait-outline' },
  { mode: 'light', title: 'Light', detail: 'Always use the light theme', icon: 'sunny-outline' },
  { mode: 'dark', title: 'Dark', detail: 'Always use the dark theme', icon: 'moon-outline' },
];

export default function Appearance() {
  const { colors, mode, setMode, scheme } = useTheme();
  return (
    <DetailScroll>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {OPTIONS.map((o, i) => {
          const on = mode === o.mode;
          return (
            <Pressable key={o.mode} onPress={() => setMode(o.mode)} accessibilityRole="radio" accessibilityState={{ selected: on }} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
              <Ionicons name={o.icon} size={22} color={on ? colors.brand : colors.muted} />
              <View style={{ flex: 1 }}>
                <AppText variant="subheading" color={colors.ink}>{o.title}</AppText>
                <AppText variant="small" color={colors.muted}>{o.detail}</AppText>
              </View>
              <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? colors.brand : colors.faint} />
            </Pressable>
          );
        })}
      </Card>
      <AppText variant="small" color={colors.muted}>Currently showing the {scheme} theme. Your choice is remembered on this phone.</AppText>
    </DetailScroll>
  );
}
