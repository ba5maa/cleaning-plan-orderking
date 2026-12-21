import { Link } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AuthShell } from '../../src/features/AuthShell';
import { api } from '../../src/lib/api';
import { AppText, Banner, Button, TextField } from '../../src/ui';
import { useTheme } from '../../src/ui/theme';

export default function ForgotPassword() {
  const { colors } = useTheme();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(): Promise<void> {
    if (!email.trim()) return setError('Enter your email address.');
    setBusy(true);
    setError(null);
    try {
      await api('/auth/forgot-password', { method: 'POST', body: { email: email.trim() }, auth: false });
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the email');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Reset password" subtitle="We'll email you a link to choose a new password.">
      {sent ? (
        <Banner tone="success" icon="mail" title="Check your inbox" message="If an account exists for that email, a reset link is on its way. Open it in your browser to choose a new password, then come back and sign in." />
      ) : (
        <>
          {error ? <Banner tone="danger" icon="alert-circle" title={error} /> : null}
          <TextField label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" placeholder="you@company.com" returnKeyType="send" onSubmitEditing={() => void submit()} />
          <Button title="Send reset link" onPress={() => void submit()} loading={busy} />
        </>
      )}
      <View style={{ alignItems: 'center' }}>
        <Link href="/login"><AppText color={colors.brand} style={{ fontWeight: '600' }}>Back to sign in</AppText></Link>
      </View>
    </AuthShell>
  );
}
