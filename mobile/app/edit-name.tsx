import { router } from 'expo-router';
import { useState } from 'react';
import { api } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { errorText } from '../src/lib/format';
import type { User } from '../src/lib/types';
import { Banner, Button, TextField } from '../src/ui';
import { FormScroll } from '../src/ui/layout';

export default function EditName() {
  const { session, setUser } = useAuth();
  const [name, setName] = useState(session?.user.name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(): Promise<void> {
    if (!name.trim()) return setError('Name cannot be empty.');
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ user: User }>('/auth/me', { method: 'PATCH', body: { name: name.trim() } });
      setUser(r.user);
      router.back();
    } catch (e) {
      setError(errorText(e, 'Could not save'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormScroll>
      {error ? <Banner tone="danger" icon="alert-circle" title={error} /> : null}
      <TextField label="Full name" value={name} onChangeText={setName} autoFocus maxLength={100} autoCapitalize="words" autoComplete="name" textContentType="name" returnKeyType="done" onSubmitEditing={() => void save()} />
      <Button title="Save" onPress={() => void save()} loading={busy} />
      <Button title="Cancel" variant="ghost" onPress={() => router.back()} disabled={busy} />
    </FormScroll>
  );
}
