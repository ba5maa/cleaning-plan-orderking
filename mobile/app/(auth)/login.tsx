import { Link } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { AuthShell } from '../../src/features/AuthShell';
import { useAuth } from '../../src/lib/auth';
import { AppText, Banner, Button, TextField, type InputRef } from '../../src/ui';
import { space, useTheme } from '../../src/ui/theme';

export default function Login() {
  const { colors } = useTheme();
  const { login, notice } = useAuth();
  const passwordRef = useRef<InputRef>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(): Promise<void> {
    if (!email.trim() || !password) return setError('Enter your email and password.');
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign in failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to see today's rooms.">
      {notice ? <Banner tone="warn" icon="time" title={notice} /> : null}
      {error ? <Banner tone="danger" icon="alert-circle" title={error} /> : null}
      <TextField label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="username" placeholder="you@company.com" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => passwordRef.current?.focus()} />
      <TextField ref={passwordRef} label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" placeholder="Your password" returnKeyType="done" onSubmitEditing={() => void submit()} />
      <Button title="Sign in" onPress={() => void submit()} loading={busy} testID="login-submit" />
      <View style={{ alignItems: 'center', gap: space.md }}>
        <Link href="/forgot-password"><AppText color={colors.brand} style={{ fontWeight: '600' }}>Forgot password?</AppText></Link>
        <AppText color={colors.muted}>New here? <Link href="/register"><AppText color={colors.brand} style={{ fontWeight: '600' }}>Create an account</AppText></Link></AppText>
      </View>
    </AuthShell>
  );
}
