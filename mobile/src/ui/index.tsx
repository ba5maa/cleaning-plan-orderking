import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator, Animated, InputAccessoryView, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { radius, space, type, useTheme, useThemedStyles, type Palette } from './theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];
export type InputRef = React.ComponentRef<typeof TextInput>;

export function AppText({ variant = 'body', color, style, ...rest }: { variant?: keyof typeof type; color?: string } & React.ComponentProps<typeof Text>) {
  const { colors } = useTheme();
  return <Text {...rest} style={[type[variant] as TextStyle, { color: color ?? colors.text }, style]} />;
}

const cardStyles = (c: Palette) => ({
  card: { backgroundColor: c.surface, borderRadius: radius.lg, padding: space.lg, shadowColor: c.shadow, shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2, borderWidth: StyleSheet.hairlineWidth, borderColor: c.line },
});

export function Card({ children, style, onPress, accessibilityLabel }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string }) {
  const s = useThemedStyles(cardStyles);
  const base = [s.card, style];
  if (onPress) return <Pressable onPress={onPress} accessibilityLabel={accessibilityLabel} style={({ pressed }) => [...base, pressed && { opacity: 0.85 }]} accessibilityRole="button">{children}</Pressable>;
  return <View style={base}>{children}</View>;
}

type BtnVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export function Button({ title, onPress, variant = 'primary', loading, disabled, icon, style, testID }: { title: string; onPress: () => void; variant?: BtnVariant; loading?: boolean; disabled?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { colors } = useTheme();
  const palette = {
    primary: { bg: colors.brand, fg: colors.onBrand, border: colors.brand },
    secondary: { bg: colors.surface, fg: colors.ink, border: colors.line },
    danger: { bg: colors.danger, fg: colors.surface, border: colors.danger },
    ghost: { bg: 'transparent', fg: colors.brand, border: 'transparent' },
  }[variant];
  const off = disabled || loading;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [btnStyle, { backgroundColor: palette.bg, borderColor: palette.border, opacity: off ? 0.55 : pressed ? 0.85 : 1 }, style]}
    >
      {loading ? <ActivityIndicator color={palette.fg} /> : (
        <>
          {icon && <Ionicons name={icon} size={18} color={palette.fg} />}
          <Text style={[type.subheading, { color: palette.fg }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}
const btnStyle: ViewStyle = { minHeight: 50, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: space.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm };

/** One shared iOS keyboard toolbar with a "Done" button (rendered once, in the root layout). */
export const DONE_ACCESSORY_ID = 'orderking-done-bar';
export function DoneAccessory() {
  const { colors } = useTheme();
  if (Platform.OS !== 'ios') return null;
  return (
    <InputAccessoryView nativeID={DONE_ACCESSORY_ID}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', backgroundColor: colors.surfaceAlt, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, paddingHorizontal: space.lg }}>
        <Pressable onPress={() => Keyboard.dismiss()} hitSlop={8} style={{ paddingVertical: 10 }} accessibilityRole="button" accessibilityLabel="Done">
          <Text style={[type.subheading, { color: colors.brand }]}>Done</Text>
        </Pressable>
      </View>
    </InputAccessoryView>
  );
}

const NUMERIC = new Set(['number-pad', 'decimal-pad', 'numeric', 'phone-pad']);

const fieldStyles = (c: Palette) => ({
  input: { minHeight: 50, borderRadius: radius.md, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, paddingHorizontal: space.md, fontSize: 16, color: c.ink },
});

/**
 * Text input with a label. Multiline / numeric inputs have no "return" that closes the keyboard, so on iOS they
 * get the shared Done toolbar. Pass `returnKeyType="next"` + `onSubmitEditing` to chain fields, "done" on the last.
 */
export function TextField({ label, error, style, ref, ...rest }: { label: string; error?: string | null; ref?: React.Ref<InputRef> } & TextInputProps) {
  const { colors } = useTheme();
  const s = useThemedStyles(fieldStyles);
  const needsDone = Platform.OS === 'ios' && (rest.multiline || (rest.keyboardType !== undefined && NUMERIC.has(rest.keyboardType)));
  return (
    <View style={{ gap: space.xs }}>
      <AppText variant="small" color={colors.muted} style={{ fontWeight: '600' }}>{label}</AppText>
      <TextInput
        ref={ref}
        placeholderTextColor={colors.faint}
        selectionColor={colors.brand}
        keyboardAppearance={colors.bg === '#0a1220' ? 'dark' : 'light'}
        inputAccessoryViewID={needsDone ? DONE_ACCESSORY_ID : undefined}
        {...rest}
        style={[s.input, rest.multiline ? { minHeight: 96, paddingTop: 12, textAlignVertical: 'top' } : null, error ? { borderColor: colors.danger } : null, style]}
        accessibilityLabel={label}
      />
      {error ? <AppText variant="small" color={colors.danger}>{error}</AppText> : null}
    </View>
  );
}

type Tone = 'success' | 'warn' | 'danger' | 'info' | 'neutral';
export function toneColors(c: Palette, tone: Tone): [string, string] {
  return { success: [c.successSoft, c.success], warn: [c.warnSoft, c.warn], danger: [c.dangerSoft, c.danger], info: [c.infoSoft, c.info], neutral: [c.neutralSoft, c.muted] }[tone] as [string, string];
}

export function Chip({ label, tone, icon }: { label: string; tone: Tone; icon?: IconName }) {
  const { colors } = useTheme();
  const t = toneColors(colors, tone);
  return (
    <View style={[chipStyle, { backgroundColor: t[0] }]}>
      {icon && <Ionicons name={icon} size={12} color={t[1]} />}
      <Text style={[type.caption, { color: t[1], textTransform: 'uppercase' }]}>{label}</Text>
    </View>
  );
}
const chipStyle: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill };

export function StatusChip({ status }: { status: 'due' | 'done' | 'overdue' }) {
  const map = { done: ['success', 'checkmark-circle'], due: ['warn', 'time'], overdue: ['danger', 'alert-circle'] } as const;
  return <Chip label={status} tone={map[status][0]} icon={map[status][1]} />;
}

export function PendingBadge({ failed }: { failed?: boolean }) {
  return failed ? <Chip label="Needs attention" tone="danger" icon="warning" /> : <Chip label="Pending sync" tone="info" icon="cloud-upload" />;
}

export function Skeleton({ width, height = 16, style }: { width?: number | `${number}%`; height?: number; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const [o] = useState(() => new Animated.Value(0.45));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(o, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(o, { toValue: 0.45, duration: 700, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [o]);
  return <Animated.View style={[{ width: width ?? '100%', height, borderRadius: radius.sm, backgroundColor: colors.skeleton, opacity: o }, style]} accessibilityElementsHidden />;
}

export function EmptyState({ icon, title, message, action }: { icon: IconName; title: string; message?: string; action?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={centerStyle}>
      <View style={[circleStyle, { backgroundColor: colors.neutralSoft }]}><Ionicons name={icon} size={28} color={colors.faint} /></View>
      <AppText variant="subheading" style={{ textAlign: 'center' }}>{title}</AppText>
      {message ? <AppText variant="small" color={colors.muted} style={{ textAlign: 'center', maxWidth: 280 }}>{message}</AppText> : null}
      {action}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={centerStyle} accessibilityRole="alert">
      <View style={[circleStyle, { backgroundColor: colors.dangerSoft }]}><Ionicons name="cloud-offline" size={28} color={colors.danger} /></View>
      <AppText variant="subheading">{"Couldn't load this"}</AppText>
      <AppText variant="small" color={colors.muted} style={{ textAlign: 'center', maxWidth: 280 }}>{message}</AppText>
      {onRetry ? <Button title="Try again" variant="secondary" onPress={onRetry} icon="refresh" /> : null}
    </View>
  );
}
const centerStyle: ViewStyle = { alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.xxl };
const circleStyle: ViewStyle = { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: space.xs };

export function Banner({ tone, icon, title, message, action, onPress }: { tone: 'info' | 'warn' | 'danger' | 'success'; icon: IconName; title: string; message?: string; action?: ReactNode; onPress?: () => void }) {
  const { colors } = useTheme();
  const t = toneColors(colors, tone);
  const body = (
    <>
      <Ionicons name={icon} size={20} color={t[1]} />
      <View style={{ flex: 1 }}>
        <Text style={[type.subheading, { color: t[1], fontSize: 14 }]}>{title}</Text>
        {message ? <Text style={[type.small, { color: t[1] }]}>{message}</Text> : null}
      </View>
      {action}
    </>
  );
  const style: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: t[0] };
  if (onPress) return <Pressable onPress={onPress} style={style} accessibilityRole="button" accessibilityLabel={`${title}. ${message ?? ''}`}>{body}</Pressable>;
  return <View style={style} accessibilityRole="alert">{body}</View>;
}

export function ScreenHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.md }}>
      <View style={{ flex: 1 }}>
        <AppText variant="title" color={colors.ink}>{title}</AppText>
        {subtitle ? <AppText variant="small" color={colors.muted}>{subtitle}</AppText> : null}
      </View>
      {right}
    </View>
  );
}

export function SectionLabel({ children }: { children: string }) {
  const { colors } = useTheme();
  return <AppText variant="caption" color={colors.muted} style={{ textTransform: 'uppercase', paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm }}>{children}</AppText>;
}

/** Label / value line for detail screens. */
export function DetailRow({ label, value, valueColor, mono }: { label: string; value: ReactNode; valueColor?: string; mono?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.lg, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line }}>
      <AppText variant="small" color={colors.muted} style={{ flexShrink: 0 }}>{label}</AppText>
      {typeof value === 'string'
        ? <AppText variant="small" color={valueColor ?? colors.ink} style={{ flex: 1, textAlign: 'right', fontWeight: '600', fontFamily: mono ? (Platform.OS === 'ios' ? 'Menlo' : 'monospace') : undefined }} selectable>{value}</AppText>
        : <View style={{ flex: 1, alignItems: 'flex-end' }}>{value}</View>}
    </View>
  );
}

/** Tappable row with an icon, a title, optional detail and a chevron (profile menu, lists). */
export function ListRow({ icon, title, detail, onPress, right, danger }: { icon?: IconName; title: string; detail?: string; onPress?: () => void; right?: ReactNode; danger?: boolean }) {
  const { colors } = useTheme();
  const content = (
    <>
      {icon ? <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: danger ? colors.dangerSoft : colors.brandSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={18} color={danger ? colors.danger : colors.brand} /></View> : null}
      <View style={{ flex: 1 }}>
        <AppText variant="subheading" color={danger ? colors.danger : colors.ink}>{title}</AppText>
        {detail ? <AppText variant="small" color={colors.muted} numberOfLines={2}>{detail}</AppText> : null}
      </View>
      {right}
      {onPress ? <Ionicons name="chevron-forward" size={18} color={colors.faint} /> : null}
    </>
  );
  const style = { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.lg } as const;
  if (!onPress) return <View style={style}>{content}</View>;
  return <Pressable onPress={onPress} style={({ pressed }) => [style, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={`${title}${detail ? `. ${detail}` : ''}`}>{content}</Pressable>;
}
