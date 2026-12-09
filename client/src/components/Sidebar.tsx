import { Briefcase, Moon, Settings, Sun, TrendingUp } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext';

export function Sidebar() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    [
      'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors',
      isActive
        ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
        : 'border border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white',
    ].join(' ');

  return (
    <aside className="pefi-scroll flex h-full w-60 shrink-0 flex-col overflow-y-auto border-r border-slate-200 bg-white px-4 py-5 transition-colors dark:border-slate-800/80 dark:bg-slate-900/70">
      <div className="mb-8 flex items-center gap-3 px-2">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/30 dark:bg-emerald-500/20 dark:text-emerald-400">
          <TrendingUp className="h-5 w-5" />
        </div>
        <div>
          <div className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">
            PeFi
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Portfolio &amp; AI</div>
        </div>
      </div>

      <nav className="flex flex-1 flex-col gap-1.5" aria-label="Primary navigation">
        <NavLink to="/" end className={linkClass}>
          <Briefcase className="h-4 w-4" />
          <span>Portfolio</span>
        </NavLink>

        <NavLink to="/settings" className={linkClass}>
          <Settings className="h-4 w-4" />
          <span>Settings</span>
        </NavLink>
      </nav>

      <div className="mt-auto space-y-3">
        <button
          type="button"
          role="switch"
          aria-checked={isDark}
          aria-label="Toggle color theme"
          onClick={toggleTheme}
          className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200 dark:hover:bg-slate-800/70"
        >
          <span className="flex items-center gap-2">
            {isDark ? (
              <Moon className="h-3.5 w-3.5 text-indigo-400" />
            ) : (
              <Sun className="h-3.5 w-3.5 text-amber-500" />
            )}
            <span>{isDark ? 'Dark Mode' : 'Light Mode'}</span>
          </span>
          <span
            className={[
              'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
              isDark ? 'bg-indigo-500' : 'bg-slate-300',
            ].join(' ')}
          >
            <span
              className={[
                'inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform',
                isDark ? 'translate-x-4.5' : 'translate-x-1',
              ].join(' ')}
            />
          </span>
        </button>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
          <div className="font-medium text-slate-800 dark:text-slate-300">
            Local Encrypted Vault
          </div>
          <p className="mt-1 leading-relaxed text-slate-500">
            Broker &amp; LLM tokens are encrypted on your Node backend and never sent to the
            browser.
          </p>
        </div>
      </div>
    </aside>
  );
}
