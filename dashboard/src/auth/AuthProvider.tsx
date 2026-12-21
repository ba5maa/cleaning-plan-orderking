import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, UNAUTHORIZED_EVENT } from '../lib/api';
import { supabase } from '../lib/supabase';
import type { SessionUser } from '../lib/types';

interface AuthState {
  /** 'loading' until the stored session (if any) has been checked ONCE - guards never redirect during it. */
  status: 'loading' | 'anon' | 'admin' | 'unreachable';
  user: SessionUser | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  retry: () => void;
}

const Ctx = createContext<AuthState | null>(null);

export class NotAdminError extends Error {
  constructor() {
    super('This dashboard is for administrator accounts only.');
  }
}

async function loadAdmin(token: string): Promise<SessionUser> {
  const { user } = await api<{ user: SessionUser }>('/auth/me', { token });
  if (user.role !== 'admin') throw new NotAdminError();
  return user;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [user, setUser] = useState<SessionUser | null>(null);
  const [attempt, setAttempt] = useState(0);

  const clear = useCallback(() => {
    setUser(null);
    setStatus('anon');
  }, []);

  // One-shot restore of a stored session. The router renders nothing until this settles,
  // which removes the "reload -> bounce to /login -> bounce back" race.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) return void (!cancelled && clear());
      try {
        const u = await loadAdmin(data.session.access_token);
        if (!cancelled) { setUser(u); setStatus('admin'); }
      } catch (e) {
        // network trouble must not log an admin out; a definite "not admin"/401 does
        if (e instanceof ApiError && e.status === 0) { if (!cancelled) setStatus('unreachable'); return; }
        await supabase.auth.signOut();
        if (!cancelled) clear();
      }
    })();
    return () => { cancelled = true; };
  }, [clear, attempt]);

  // Sign-out from elsewhere (other tab, expired refresh token, API 401).
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') clear();
    });
    const onUnauthorized = (): void => { void supabase.auth.signOut(); };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => { sub.subscription.unsubscribe(); window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized); };
  }, [clear]);

  const login = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.session) throw new Error('Invalid email or password.');
    try {
      const u = await loadAdmin(data.session.access_token);
      setUser(u);
      setStatus('admin');
    } catch (e) {
      await supabase.auth.signOut(); // a staff account never keeps a session on the dashboard
      clear();
      throw e instanceof NotAdminError ? e : new Error(e instanceof Error ? e.message : 'Sign-in failed');
    }
  }, [clear]);

  const logout = useCallback(async () => {
    await supabase.auth.signOut();
    clear();
  }, [clear]);

  const retry = useCallback(() => { setStatus('loading'); setAttempt((n) => n + 1); }, []);
  const value = useMemo(() => ({ status, user, login, logout, retry }), [status, user, login, logout, retry]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}
