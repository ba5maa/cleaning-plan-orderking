import { Loader2, WifiOff } from 'lucide-react';
import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthProvider';
import { Layout } from './components/Layout';
import { Button } from './components/ui';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { ResetPassword } from './pages/ResetPassword';

const Rooms = lazy(() => import('./pages/Rooms').then((m) => ({ default: m.Rooms })));
const ProofTrail = lazy(() => import('./pages/ProofTrail').then((m) => ({ default: m.ProofTrail })));
const PrintQr = lazy(() => import('./pages/PrintQr').then((m) => ({ default: m.PrintQr })));

function Protected() {
  const { status, retry } = useAuth();
  // 'loading' renders a spinner - never a redirect - so a page reload cannot bounce through /login.
  if (status === 'loading') return <div className="flex h-full items-center justify-center"><Loader2 className="size-6 animate-spin text-slate-400" aria-label="Loading" /></div>;
  if (status === 'unreachable') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <WifiOff className="size-8 text-slate-400" />
        <p className="font-medium text-slate-900">Cannot reach the server</p>
        <p className="text-sm text-slate-500">Check that the API is running, then try again.</p>
        <Button onClick={retry}>Retry</Button>
      </div>
    );
  }
  return status === 'admin' ? <Outlet /> : <Navigate to="/login" replace />;
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<div className="flex h-full items-center justify-center"><Loader2 className="size-6 animate-spin text-slate-400" aria-label="Loading" /></div>}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route element={<Protected />}>
          <Route path="/print/qr" element={<PrintQr />} />
          <Route path="/print/qr/:roomId" element={<PrintQr />} />
          <Route element={<Layout />}>
            <Route index element={<Dashboard />} />
            <Route path="/rooms" element={<Rooms />} />
            <Route path="/proof" element={<ProofTrail />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
