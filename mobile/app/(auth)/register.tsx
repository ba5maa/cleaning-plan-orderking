import { Link } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { AuthShell } from '../../src/features/AuthShell';
import { useAuth } from '../../src/lib/auth';
import { AppText, Banner, Button, TextField, type InputRef } from '../../src/ui';
import { useTheme } from '../../src/ui/theme';

export default function Register() {
  const { colors } = useTheme();
  const { register } = useAuth();
  const emailRef = useRef<InputRef>(null);
  const passRef = useRef<InputRef>(null);
  const confirmRef = useRef<InputRef>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(): Promise<void> {
    if (!name.trim() || !email.trim()) return setError('Please fill in all fields.');
    if (password.length < 8) return setError('Use a password of at least 8 characters.');
    if (password !== confirm) return setError('Passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await register(name, email, password);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the account');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Create account" subtitle="Staff accounts are assigned rooms by an admin.">
      {error ? <Banner tone="danger" icon="alert-circle" title={error} /> : null}
      <TextField label="Full name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" autoCapitalize="words" placeholder="Sara Ahmed" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => emailRef.current?.focus()} />
      <TextField ref={emailRef} label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="username" placeholder="you@company.com" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => passRef.current?.focus()} />
      <TextField ref={passRef} label="Password" value={password} onChangeText={setPassword} secureTextEntry textContentType="newPassword" placeholder="At least 8 characters" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => confirmRef.current?.focus()} />
      <TextField ref={confirmRef} label="Confirm password" value={confirm} onChangeText={setConfirm} secureTextEntry textContentType="newPassword" placeholder="Repeat password" returnKeyType="done" onSubmitEditing={() => void submit()} />
      <Button title="Create account" onPress={() => void submit()} loading={busy} />
      <View style={{ alignItems: 'center' }}>
        <AppText color={colors.muted}>Already registered? <Link href="/login"><AppText color={colors.brand} style={{ fontWeight: '600' }}>Sign in</AppText></Link></AppText>
      </View>
    </AuthShell>
  );
}
