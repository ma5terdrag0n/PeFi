import { useEffect } from 'react';
import {
  BookOpen,
  Bot,
  Briefcase,
  Maximize2,
  Moon,
  Settings,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext';

interface SidebarProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onOpenAiAgent?: () => void;
  isAiAgentOpen?: boolean;
}

export function Sidebar({
  mobileOpen = false,
  onCloseMobile,
  onOpenAiAgent,
  isAiAgentOpen = false,
}: SidebarProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  useEffect(() => {
    if (!mobileOpen || !onCloseMobile) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onCloseMobile?.();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    [
      'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors',
      isActive
        ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 shadow-2xs dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300'
        : 'border border-transparent text-slate-700 hover:border-slate-200/80 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:border-slate-700/70 dark:hover:bg-slate-800/80 dark:hover:text-white',
    ].join(' ');

  return (
    <>
      {mobileOpen && (
        <div
          aria-hidden="true"
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs md:hidden"
        />
      )}

      <aside
        aria-label="Sidebar navigation"
        className={[
          'pefi-scroll fixed inset-y-0 left-0 z-50 flex h-full w-64 max-w-[85vw] shrink-0 flex-col overflow-y-auto border-r border-slate-300/90 bg-white px-4 py-5 shadow-xl transition-[transform,visibility] duration-200 ease-out md:static md:z-auto md:w-60 md:max-w-none md:translate-x-0 md:visible md:shadow-none dark:border-slate-800 dark:bg-slate-900',
          mobileOpen ? 'translate-x-0 visible' : '-translate-x-full invisible',
        ].join(' ')}
      >
        <div className="mb-5 flex items-center gap-3 border-b border-slate-200 px-2 pb-4 dark:border-slate-800">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/30 dark:bg-emerald-500/20 dark:text-emerald-400">
            <TrendingUp className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">
              PeFi
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Portfolio &amp; AI</div>
          </div>

          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 md:hidden dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <nav className="flex flex-1 flex-col gap-1.5" aria-label="Primary navigation">
          <NavLink to="/getting-started" onClick={onCloseMobile} className={linkClass}>
            <BookOpen className="h-4 w-4" />
            <span>Getting Started</span>
          </NavLink>

          <NavLink to="/" end onClick={onCloseMobile} className={linkClass}>
            <Briefcase className="h-4 w-4" />
            <span>Portfolio</span>
          </NavLink>

          <NavLink to="/settings" onClick={onCloseMobile} className={linkClass}>
            <Settings className="h-4 w-4" />
            <span>Settings</span>
          </NavLink>
        </nav>

        <div className="mt-auto space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
          <button
            type="button"
            role="switch"
            aria-checked={isDark}
            aria-label="Toggle color theme"
            onClick={toggleTheme}
            className="flex w-full items-center justify-between rounded-xl border border-slate-300/85 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-950/75 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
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

          <div className="pefi-inset p-3 text-xs text-slate-600 dark:text-slate-300">
            <div className="font-medium text-slate-800 dark:text-slate-200">
              Local Encrypted Vault
            </div>
            <p className="mt-1 leading-relaxed text-slate-500 dark:text-slate-400">
              Broker &amp; LLM tokens are encrypted on your Node backend and never sent to the
              browser.
            </p>
          </div>

          {onOpenAiAgent && (
            <button
              type="button"
              onClick={onOpenAiAgent}
              aria-label="Open Portfolio AI Agent"
              aria-expanded={isAiAgentOpen}
              title="Open Portfolio AI Agent"
              className="group flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-slate-900 px-3 py-2.5 text-left text-white shadow-xs transition-all hover:bg-slate-800 dark:border-slate-700 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15 dark:bg-slate-900/10">
                <Bot className="h-4 w-4" />
                <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-slate-900 dark:bg-emerald-500 dark:ring-slate-100" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold leading-tight">AI Agent</div>
                <div className="truncate text-[10px] text-slate-300 dark:text-slate-600">
                  Open expanded chat
                </div>
              </div>
              <Maximize2 className="h-3.5 w-3.5 shrink-0 opacity-70 transition-transform group-hover:scale-110" />
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
