import { CheckCircle2, KeyRound, TriangleAlert } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Field, inputCls } from '../components/ui';
import { api } from '../lib/api';

interface Captured { token: string | null; error: string | null }

/** Read the recovery token from the URL fragment ONCE, then remove it from the address bar. */
function captureFromHash(): Captured {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const token = params.get('type') === 'recovery' ? params.get('access_token') : null;
  const error = params.get('error_description') ?? (params.get('error') ? 'This reset link is invalid or has expired.' : null);
  return { token, error };
}

let captured: Captured | null = null; // module-level: survives StrictMode double render and the hash being stripped

function readOnce(): Captured {
  const fresh = captureFromHash();
  if (fresh.token || fresh.error) captured = fresh; // a (new) link in the URL always wins
  return captured ?? fresh;
}

export function ResetPassword() {
  const [{ token, error: linkError }] = useState<Captured>(readOnce);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    // token never stays in the URL / history / referrer
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (password !== confirm) return setError('Passwords do not match.');
    if (password.length < 8) return setError('Use at least 8 characters.');
    setBusy(true);
    setError(null);
    try {
      await api('/auth/reset-password', { method: 'POST', body: { access_token: token, password }, auth: false });
      captured = { token: null, error: null };
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset the password');
    } finally {
      setBusy(false);
    }
  }

  const invalid = !token && !done;
  return (
    <div className="flex min-h-full items-center justify-center bg-chrome px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        {done ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <CheckCircle2 className="size-10 text-emerald-500" />
            <h1 className="text-lg font-semibold text-slate-900">Password updated</h1>
            <p className="text-sm text-slate-500">You can now sign in with your new password (dashboard for admins, mobile app for staff).</p>
            <Link to="/login" className="mt-2 w-full"><Button className="w-full">Go to sign in</Button></Link>
          </div>
        ) : invalid ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <TriangleAlert className="size-10 text-amber-500" />
            <h1 className="text-lg font-semibold text-slate-900">Reset link not valid</h1>
            <p className="text-sm text-slate-500">{linkError ?? 'This page only works from the link in your password reset email. Request a new one from the sign in page.'}</p>
            <Link to="/login" className="mt-2 w-full"><Button variant="secondary" className="w-full">Back to sign in</Button></Link>
          </div>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="space-y-4">
            <div className="flex flex-col items-center gap-2 text-center">
              <KeyRound className="size-9 text-brand-700" />
              <h1 className="text-lg font-semibold text-slate-900">Choose a new password</h1>
            </div>
            {error && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</div>}
            <Field label="New password" hint="At least 8 characters"><input className={inputCls} type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            <Field label="Confirm password"><input className={inputCls} type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
            <Button type="submit" loading={busy} className="w-full">Update password</Button>
          </form>
        )}
      </div>
    </div>
  );
}
