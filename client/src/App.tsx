import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Sidebar } from './components/Sidebar';
import { PortfolioPage } from './pages/PortfolioPage';
import { SettingsPage } from './pages/SettingsPage';

function HomeRoute() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  // If Kite (?request_token=...) or Upstox (?code=...) redirects back to `/`, forward to /settings to exchange it
  if (params.has('request_token') || params.has('code')) {
    return <Navigate to={`/settings${location.search}`} replace />;
  }
  return <PortfolioPage />;
}

export function App() {
  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <Sidebar />
      <main className="min-w-0 flex-1 overflow-y-auto">
        <Routes>
          <Route path="/" element={<HomeRoute />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default App;
