import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Image, Pressable, View } from 'react-native';
import { DEFAULT_CHECKLIST } from '../src/lib/config';
import { errorText } from '../src/lib/format';
import { useSync } from '../src/lib/sync';
import type { ChecklistEntry, RoomItem } from '../src/lib/types';
import { AppText, Button, Card, TextField } from '../src/ui';
import { FormScroll } from '../src/ui/layout';
import { radius, space, useTheme } from '../src/ui/theme';

const NOTE_LABEL = 'Note';

/** After a scan: optional checklist, note and camera photo, then confirm. Always saved locally first. */
export default function ScanDetails() {
  const { roomId, token, scannedAt } = useLocalSearchParams<{ roomId: string; token: string; scannedAt: string }>();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const { enqueue, syncNow } = useSync();
  const cached = qc.getQueryData<RoomItem[]>(['rooms', 'my'])?.find((r) => r.room_id === roomId);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function takePhoto(): Promise<void> {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return Alert.alert('Camera permission needed', 'Allow camera access in Settings to attach a proof photo.');
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7, allowsEditing: false, exif: false });
    if (!res.canceled && res.assets[0]) setPhoto(res.assets[0].uri);
  }

  async function confirm(): Promise<void> {
    if (!roomId || !token || !scannedAt) return;
    setBusy(true);
    try {
      const checklist: ChecklistEntry[] = DEFAULT_CHECKLIST.map((label) => ({ label, checked: !!checked[label] }));
      if (note.trim()) checklist.push({ label: NOTE_LABEL, checked: true, note: note.trim() });
      const item = await enqueue({ qr_token: token, room_id: roomId, room_name: cached?.room_name ?? null, floor: cached?.floor ?? null, scanned_at: scannedAt, checklist, photoSourceUri: photo });
      await syncNow(); // no-op effect when offline: the item simply stays queued
      router.replace({ pathname: '/scan-result', params: { scanId: item.scan_id } });
    } catch (e) {
      Alert.alert('Could not save the scan', errorText(e));
      setBusy(false);
    }
  }

  const done = Object.values(checked).filter(Boolean).length;
  return (
    <FormScroll contentStyle={{ paddingTop: space.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="qr-code" size={24} color={colors.brand} /></View>
        <View style={{ flex: 1 }}>
          <AppText variant="caption" color={colors.muted}>ROOM SCANNED</AppText>
          <AppText variant="heading" color={colors.ink}>{cached?.room_name ?? 'Room code recognised'}</AppText>
          {cached ? <AppText variant="small" color={colors.muted}>Floor {cached.floor} · {cached.window_start} – {cached.window_end}</AppText> : <AppText variant="small" color={colors.muted}>Details appear after sync</AppText>}
        </View>
      </View>

      <Card style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <AppText variant="subheading" color={colors.ink}>Checklist <AppText color={colors.muted}>(optional)</AppText></AppText>
          <AppText variant="small" color={colors.muted}>{done}/{DEFAULT_CHECKLIST.length}</AppText>
        </View>
        {DEFAULT_CHECKLIST.map((label) => {
          const on = !!checked[label];
          return (
            <Pressable key={label} onPress={() => setChecked((c) => ({ ...c, [label]: !on }))} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10 }} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
              <Ionicons name={on ? 'checkbox' : 'square-outline'} size={24} color={on ? colors.brand : colors.faint} />
              <AppText color={colors.ink}>{label}</AppText>
            </Pressable>
          );
        })}
        <TextField label="Note (optional)" value={note} onChangeText={setNote} multiline maxLength={500} placeholder="Anything the next person should know" returnKeyType="default" />
      </Card>

      <Card style={{ gap: space.md }}>
        <AppText variant="subheading" color={colors.ink}>Proof photo <AppText color={colors.muted}>(optional)</AppText></AppText>
        {photo ? (
          <>
            <Image source={{ uri: photo }} style={{ width: '100%', height: 220, borderRadius: radius.md, backgroundColor: colors.line }} accessibilityLabel="Proof photo preview" />
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button title="Retake" variant="secondary" icon="camera-reverse-outline" onPress={() => void takePhoto()} style={{ flex: 1 }} />
              <Button title="Remove" variant="ghost" onPress={() => setPhoto(null)} style={{ flex: 1 }} />
            </View>
          </>
        ) : (
          <Button title="Take photo" variant="secondary" icon="camera-outline" onPress={() => void takePhoto()} />
        )}
      </Card>

      <View style={{ gap: space.sm }}>
        <AppText variant="small" color={colors.muted} style={{ textAlign: 'center' }}>Saved on this phone first, then synced - works offline.</AppText>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button title="Cancel" variant="secondary" onPress={() => router.back()} disabled={busy} style={{ flex: 1 }} />
          <Button title="Confirm cleaning" icon="checkmark-circle" onPress={() => void confirm()} loading={busy} style={{ flex: 2 }} testID="confirm-cleaning" />
        </View>
      </View>
    </FormScroll>
  );
}
