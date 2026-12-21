import { ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useToast } from '../components/Toasts';
import { Button, Field, Modal, inputCls } from '../components/ui';
import { api } from '../lib/api';

function ForgotPassword({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/auth/forgot-password', { method: 'POST', body: { email }, auth: false });
      setSent(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send the email');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Reset your password" onClose={onClose}>
      {sent ? (
        <div className="space-y-4 text-sm text-slate-600">
          <p>If an account exists for <strong>{email}</strong>, a reset link is on its way. Open it on this device to choose a new password.</p>
          <Button onClick={onClose} className="w-full">Back to sign in</Button>
        </div>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <p className="text-sm text-slate-500">Enter your account email and we will send you a link to reset your password.</p>
          <Field label="Email"><input className={inputCls} type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Button type="submit" loading={busy} className="w-full">Send reset link</Button>
        </form>
      )}
    </Modal>
  );
}

export function Login() {
  const { status, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);

  if (status === 'admin') return <Navigate to="/" replace />;

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-chrome px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <img src="/favicon.svg" alt="" className="mb-4 size-14 rounded-2xl" />
          <h1 className="text-2xl font-semibold tracking-tight text-white">OrderKing Cleaning Plan</h1>
          <p className="mt-1 text-sm text-chrome-muted">Administrator sign in</p>
        </div>
        <form onSubmit={(e) => void submit(e)} className="space-y-4 rounded-2xl bg-white p-6 shadow-xl">
          {error && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</div>}
          <Field label="Email"><input className={inputCls} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Password"><input className={inputCls} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Button type="submit" loading={busy} className="w-full">Sign in</Button>
          <button type="button" onClick={() => setForgot(true)} className="block w-full text-center text-sm font-medium text-brand-700 hover:underline">Forgot your password?</button>
        </form>
        <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-slate-500"><ShieldCheck className="size-3.5" /> Staff accounts use the mobile app.</p>
      </div>
      {forgot && <ForgotPassword onClose={() => setForgot(false)} />}
    </div>
  );
}
