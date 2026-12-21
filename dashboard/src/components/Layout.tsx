import { LayoutDashboard, LogOut, Menu, ScrollText, DoorOpen, X } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { ThemeToggle } from '../theme/ThemeToggle';
import { PanelProvider } from './Panels';
import { cx } from './ui';

const nav = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/rooms', label: 'Rooms & Schedules', icon: DoorOpen, end: false },
  { to: '/proof', label: 'Proof Trail', icon: ScrollText, end: false },
];

function Brand({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3 px-1">
      <img src="/favicon.svg" alt="" className="size-9 rounded-lg" />
      <div className={cx('leading-tight', compact && 'md:hidden lg:block')}>
        <p className="text-sm font-semibold text-white">OrderKing</p>
        <p className="text-xs text-chrome-muted">Cleaning Plan</p>
      </div>
    </div>
  );
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <Brand compact />
      <nav className="flex flex-1 flex-col gap-1" aria-label="Main">
        {nav.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            title={label}
            onClick={onNavigate}
            className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition md:justify-center lg:justify-start', isActive ? 'bg-white/10 text-white' : 'text-chrome-fg hover:bg-white/5 hover:text-white')}
          >
            <Icon className="size-5 shrink-0" />
            <span className="md:hidden lg:inline">{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-white/10 pt-4">
        <div className="mb-3"><ThemeToggle compact /></div>
        <div className="mb-3 px-1 md:hidden lg:block">
          <p className="truncate text-sm font-medium text-white">{user?.name}</p>
          <p className="truncate text-xs text-chrome-muted">{user?.email}</p>
        </div>
        <button onClick={() => void logout()} title="Sign out" className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-chrome-fg transition hover:bg-white/5 hover:text-white md:justify-center lg:justify-start">
          <LogOut className="size-5 shrink-0" />
          <span className="md:hidden lg:inline">Sign out</span>
        </button>
      </div>
    </div>
  );
}

export function Layout() {
  const [open, setOpen] = useState(false);
  return (
    <PanelProvider>
    <div className="min-h-full md:flex">
      <aside className="no-print hidden shrink-0 bg-chrome md:block md:w-[4.5rem] lg:w-64">
        <div className="sticky top-0 h-screen"><SidebarBody /></div>
      </aside>

      <div className="no-print sticky top-0 z-30 flex items-center justify-between bg-chrome px-4 py-3 md:hidden">
        <Brand />
        <button aria-label="Open menu" onClick={() => setOpen(true)} className="rounded-lg p-2 text-chrome-fg hover:bg-white/10"><Menu className="size-5" /></button>
      </div>
      {open && (
        <div className="no-print fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <div className="relative h-full w-64 bg-chrome shadow-xl">
            <button aria-label="Close menu" onClick={() => setOpen(false)} className="absolute right-2 top-2 rounded-lg p-2 text-chrome-fg hover:bg-white/10"><X className="size-5" /></button>
            <SidebarBody onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}

      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-6xl"><Outlet /></div>
      </main>
    </div>
    </PanelProvider>
  );
}
