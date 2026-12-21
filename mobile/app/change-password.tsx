import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { api } from '../src/lib/api';
import { errorText } from '../src/lib/format';
import { Banner, Button, TextField, type InputRef } from '../src/ui';
import { FormScroll } from '../src/ui/layout';
import { space } from '../src/ui/theme';

export default function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextRef = useRef<InputRef>(null);
  const confirmRef = useRef<InputRef>(null);

  async function save(): Promise<void> {
    if (!current) return setError('Enter your current password.');
    if (next.length < 8) return setError('The new password needs at least 8 characters.');
    if (next !== confirm) return setError('The new passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      // a wrong current password comes back as 400 (never 401), so it can't trigger auto-logout
      await api('/auth/change-password', { method: 'POST', body: { current_password: current, new_password: next } });
      Alert.alert('Password changed', 'Use your new password next time you sign in.', [{ text: 'OK', onPress: () => router.back() }]);
    } catch (e) {
      setError(errorText(e, 'Could not change the password'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormScroll>
      {error ? <Banner tone="danger" icon="alert-circle" title={error} /> : null}
      <TextField label="Current password" value={current} onChangeText={setCurrent} secureTextEntry textContentType="password" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => nextRef.current?.focus()} />
      <TextField ref={nextRef} label="New password" value={next} onChangeText={setNext} secureTextEntry textContentType="newPassword" placeholder="At least 8 characters" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => confirmRef.current?.focus()} />
      <TextField ref={confirmRef} label="Confirm new password" value={confirm} onChangeText={setConfirm} secureTextEntry textContentType="newPassword" returnKeyType="done" onSubmitEditing={() => void save()} />
      <View style={{ gap: space.sm }}>
        <Button title="Update password" onPress={() => void save()} loading={busy} />
        <Button title="Cancel" variant="ghost" onPress={() => router.back()} />
      </View>
    </FormScroll>
  );
}
