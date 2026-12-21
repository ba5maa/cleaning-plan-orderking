import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, configureApi } from './api';
import { API_URL } from './config';
import { clearSession, loadSession, saveSession } from './storage';
import type { Session, User } from './types';

interface AuthState {
  status: 'loading' | 'anon' | 'authed';
  session: Session | null;
  /** why we were signed out automatically (shown on the login screen) */
  notice: string | null;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: (notice?: string) => Promise<void>;
  setUser: (u: User) => void;
}

interface AuthResponse {
  access_token: string;
  expires_at: number;
  user: User;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [session, setSession] = useState<Session | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);

  const apply = useCallback(async (s: Session) => {
    tokenRef.current = s.token;
    await saveSession(s);
    setSession(s);
    setNotice(null);
    setStatus('authed');
  }, []);

  const logout = useCallback(async (msg?: string) => {
    tokenRef.current = null;
    await clearSession();
    setSession(null);
    setNotice(msg ?? null);
    setStatus('anon');
  }, []);

  useEffect(() => {
    configureApi({
      baseUrl: API_URL,
      get: () => tokenRef.current,
      // any 401 on an authenticated call = the token is no longer valid
      onUnauthorized: () => void logout('Your session expired. Please sign in again.'),
    });
  }, [logout]);

  // restore session on launch
  useEffect(() => {
    void (async () => {
      const s = await loadSession();
      if (s && s.expiresAt * 1000 > Date.now()) {
        tokenRef.current = s.token;
        setSession(s);
        setStatus('authed');
      } else {
        if (s) await clearSession();
        setNotice(s ? 'Your session expired. Please sign in again.' : null);
        setStatus('anon');
      }
    })();
  }, []);

  // auto-logout at token expiry
  const expiresAt = session?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return;
    const ms = Math.max(0, expiresAt * 1000 - Date.now());
    const t = setTimeout(() => void logout('Your session expired. Please sign in again.'), Math.min(ms, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [expiresAt, logout]);

  const fromResponse = (r: AuthResponse): Session => ({ token: r.access_token, expiresAt: r.expires_at, user: r.user });

  const login = useCallback(async (email: string, password: string) => {
    const r = await api<AuthResponse>('/auth/login', { method: 'POST', body: { email: email.trim(), password }, auth: false });
    await apply(fromResponse(r));
  }, [apply]);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const r = await api<AuthResponse>('/auth/register', { method: 'POST', body: { name: name.trim(), email: email.trim(), password }, auth: false });
    await apply(fromResponse(r));
  }, [apply]);

  const setUser = useCallback((user: User) => {
    setSession((cur) => {
      if (!cur) return cur;
      const next = { ...cur, user };
      void saveSession(next);
      return next;
    });
  }, []);

  const value = useMemo(() => ({ status, session, notice, login, register, logout, setUser }), [status, session, notice, login, register, logout, setUser]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}
