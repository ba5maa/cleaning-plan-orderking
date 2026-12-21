import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SyncBanner } from '../../src/features/SyncBanner';
import { parseRoomCode } from '../../src/lib/qr';
import { AppText, Button } from '../../src/ui';
import { radius, space, useTheme, useThemedStyles, type Palette } from '../../src/ui/theme';

export default function ScanScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(styleFactory);
  const insets = useSafeAreaInsets();
  const [focused, setFocused] = useState(true);
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const locked = useRef(false);

  // re-arm the scanner whenever the tab comes back into view
  useFocusEffect(useCallback(() => {
    locked.current = false;
    setMessage(null);
    setFocused(true); // camera only runs while this tab is visible
    return () => setFocused(false);
  }, []));

  function onScan({ data }: { data: string }): void {
    if (locked.current) return;
    const code = parseRoomCode(data);
    if (!code) {
      locked.current = true;
      setMessage("That's not an OrderKing room code.");
      setTimeout(() => { locked.current = false; setMessage(null); }, 2200);
      return;
    }
    locked.current = true;
    // scanned_at is the moment the code was read - kept even if the phone is offline for hours
    router.push({ pathname: '/scan-details', params: { roomId: code.roomId, token: code.token, scannedAt: new Date().toISOString() } });
  }

  if (!permission) return <View style={styles.dark} />;

  if (!permission.granted) {
    return (
      <View style={[styles.permission, { paddingTop: insets.top + space.xxl }]}>
        <View style={styles.permIcon}><Ionicons name="camera" size={34} color={colors.brand} /></View>
        <AppText variant="heading" color={colors.ink} style={{ textAlign: 'center' }}>Camera access needed</AppText>
        <AppText color={colors.muted} style={{ textAlign: 'center', maxWidth: 300 }}>Scanning the QR code at the room entrance is how a cleaning is confirmed.</AppText>
        {permission.canAskAgain
          ? <Button title="Allow camera" onPress={() => void requestPermission()} icon="camera-outline" />
          : <Button title="Open settings" onPress={() => void Linking.openSettings()} icon="settings-outline" />}
      </View>
    );
  }

  return (
    <View style={styles.dark}>
      {focused ? (
        <CameraView style={StyleSheet.absoluteFill} facing="back" enableTorch={torch} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onScan} />
      ) : null}
      <View style={[styles.top, { paddingTop: insets.top + space.sm }]}>
        <SyncBanner />
        <AppText variant="heading" color="#fff" style={{ paddingHorizontal: space.lg }}>Scan room code</AppText>
        <AppText color="#cbd5e1" style={{ paddingHorizontal: space.lg }}>Point the camera at the QR code on the room entrance.</AppText>
      </View>
      <View style={styles.frameWrap} pointerEvents="none">
        <View style={styles.frame}>
          {(['tl', 'tr', 'bl', 'br'] as const).map((c) => <View key={c} style={[styles.corner, styles[c]]} />)}
        </View>
      </View>
      <View style={[styles.bottom, { paddingBottom: space.xl }]}>
        {message ? <View style={styles.toast} accessibilityRole="alert"><Ionicons name="alert-circle" size={18} color="#fff" /><AppText color="#fff">{message}</AppText></View> : null}
        <Pressable onPress={() => setTorch((t) => !t)} style={styles.torch} accessibilityRole="button" accessibilityLabel={torch ? 'Turn flashlight off' : 'Turn flashlight on'}>
          <Ionicons name={torch ? 'flashlight' : 'flashlight-outline'} size={22} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
}

const CORNER = 34;
const styleFactory = (colors: Palette) => ({
  dark: { flex: 1, backgroundColor: '#020617' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, gap: space.xs, paddingBottom: space.lg, backgroundColor: 'rgba(2,6,23,0.55)' },
  frameWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  frame: { width: 250, height: 250 },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: '#fff' },
  tl: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: radius.md },
  tr: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: radius.md },
  bl: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: radius.md },
  br: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: radius.md },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'center', gap: space.lg },
  toast: { flexDirection: 'row', gap: space.sm, alignItems: 'center', backgroundColor: colors.danger, paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.pill },
  torch: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  permission: { flex: 1, alignItems: 'center', gap: space.lg, paddingHorizontal: space.xl, backgroundColor: colors.bg },
  permIcon: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
} as const);
