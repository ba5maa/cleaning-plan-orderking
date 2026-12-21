import { Monitor, Moon, Sun } from 'lucide-react';
import { cx } from '../components/ui';
import { useTheme, type ThemeMode } from './ThemeProvider';

const OPTIONS: { mode: ThemeMode; label: string; icon: typeof Sun }[] = [
  { mode: 'light', label: 'Light', icon: Sun },
  { mode: 'system', label: 'System', icon: Monitor },
  { mode: 'dark', label: 'Dark', icon: Moon },
];

/** Three-way switch (light / system / dark), persisted in localStorage. `compact` stacks it for the icon rail. */
export function ThemeToggle({ compact }: { compact?: boolean }) {
  const { mode, setMode } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" data-testid="theme-toggle" className={cx('flex gap-1 rounded-lg bg-white/5 p-1', compact && 'md:flex-col lg:flex-row')}>
      {OPTIONS.map(({ mode: m, label, icon: Icon }) => (
        <button key={m} role="radio" aria-checked={mode === m} aria-label={`${label} theme`} title={`${label} theme`} onClick={() => setMode(m)}
          className={cx('flex flex-1 items-center justify-center rounded-md p-1.5 transition', mode === m ? 'bg-white/15 text-white' : 'text-chrome-muted hover:text-white')}>
          <Icon className="size-4" />
        </button>
      ))}
    </div>
  );
}
