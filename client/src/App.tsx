import { useEffect, useRef, useState } from 'react';
import { Bot, Menu, TrendingUp } from 'lucide-react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api/client';
import { Sidebar } from './components/Sidebar';
import { GettingStartedPage } from './pages/GettingStartedPage';
import { PortfolioPage } from './pages/PortfolioPage';
import { SettingsPage } from './pages/SettingsPage';
import {
  isAnalyticsEnabled,
  syncAiAgentAnalyticsProperties,
  syncBrokerAnalyticsProperties,
  trackAiAgentOpened,
  trackPageView,
  type AiOpenTrigger,
} from './utils/analytics';

interface HomeRouteProps {
  chatExpanded: boolean;
  onChatExpandedChange: (expanded: boolean) => void;
}

function HomeRoute({ chatExpanded, onChatExpandedChange }: HomeRouteProps) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  // If Kite (?request_token=...) or Upstox (?code=...) redirects back to `/`, forward to /settings to exchange it
  if (params.has('request_token') || params.has('code')) {
    return <Navigate to={`/settings${location.search}`} replace />;
  }
  return (
    <PortfolioPage
      chatExpanded={chatExpanded}
      onChatExpandedChange={onChatExpandedChange}
    />
  );
}

export function App() {
  const [chatExpanded, setChatExpanded] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const prevPathnameRef = useRef(location.pathname);

  useEffect(() => {
    setMobileNavOpen(false);
    if (prevPathnameRef.current === '/' && location.pathname !== '/') {
      setChatExpanded(false);
    }
    prevPathnameRef.current = location.pathname;
    trackPageView(location.pathname, document.title);
  }, [location.pathname]);

  useEffect(() => {
    if (!isAnalyticsEnabled()) return;
    api
      .getSettings()
      .then((settings) => {
        syncBrokerAnalyticsProperties(settings.accounts, settings.demo.connected);
        syncAiAgentAnalyticsProperties(settings.llm.configured);
      })
      .catch(() => {
        // Ignore analytics property sync failures
      });
  }, []);

  function handleOpenAiAgent(trigger: AiOpenTrigger = 'sidebar') {
    setMobileNavOpen(false);
    setChatExpanded(true);
    trackAiAgentOpened({ trigger });
    if (location.pathname !== '/') {
      navigate('/');
    }
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-100 text-slate-900 transition-colors md:flex-row dark:bg-slate-950 dark:text-slate-100">
      {/* Mobile Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-300/90 bg-white px-4 shadow-2xs md:hidden dark:border-slate-800 dark:bg-slate-900 dark:shadow-none">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileNavOpen}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-700"
          >
            <Menu className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/30 dark:bg-emerald-500/20 dark:text-emerald-400">
              <TrendingUp className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
              PeFi
            </span>
          </div>
        </div>
      </header>

      <Sidebar
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onOpenAiAgent={() => handleOpenAiAgent('sidebar')}
        isAiAgentOpen={chatExpanded}
      />

      <main className="pefi-scroll min-w-0 flex-1 overflow-y-auto">
        <Routes>
          <Route path="/getting-started" element={<GettingStartedPage />} />
          <Route
            path="/"
            element={
              <HomeRoute
                chatExpanded={chatExpanded}
                onChatExpandedChange={setChatExpanded}
              />
            }
          />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      {/* Mobile Bottom-Left AI Agent Floating Icon */}
      {!chatExpanded && !mobileNavOpen && (
        <button
          type="button"
          onClick={() => handleOpenAiAgent('mobile_fab')}
          aria-label="Open Portfolio AI Agent"
          title="Open Portfolio AI Agent"
          className="fixed bottom-4 left-4 z-30 flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-200 bg-slate-900 text-white shadow-lg transition-transform hover:scale-105 active:scale-95 md:hidden dark:border-slate-700 dark:bg-slate-100 dark:text-slate-900"
        >
          <Bot className="h-5 w-5" />
          <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-slate-900 dark:bg-emerald-500 dark:ring-slate-100" />
        </button>
      )}
    </div>
  );
}

export default App;
