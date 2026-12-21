import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { AppText } from './index';
import { useTheme } from './theme';

/**
 * The OrderKing mark: the SAME artwork as dashboard/public/favicon.svg (teal rounded square with the
 * white zig-zag stroke), drawn with react-native-svg. Brand teal stays teal in both themes.
 */
export function LogoMark({ size = 56 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" accessibilityLabel="OrderKing logo">
      <Rect width={32} height={32} rx={8} fill="#0f766e" />
      <Path d="M9 21l3-9 4 6 4-6 3 9" fill="none" stroke="#ffffff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Mark + wordmark ("OrderKing" / "Cleaning Plan"), as in the dashboard sidebar. */
export function Logo({ size = 44, layout = 'row' }: { size?: number; layout?: 'row' | 'stacked' }) {
  const { colors } = useTheme();
  const stacked = layout === 'stacked';
  return (
    <View style={{ flexDirection: stacked ? 'column' : 'row', alignItems: 'center', gap: stacked ? 10 : 12 }} accessibilityRole="image" accessibilityLabel="OrderKing Cleaning Plan">
      <LogoMark size={size} />
      <View style={{ alignItems: stacked ? 'center' : 'flex-start' }}>
        <AppText variant="heading" color={colors.ink} style={{ lineHeight: 24 }}>OrderKing</AppText>
        <AppText variant="small" color={colors.muted}>Cleaning Plan</AppText>
      </View>
    </View>
  );
}
