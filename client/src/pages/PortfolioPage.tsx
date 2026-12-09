import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Link2,
  RefreshCw,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { HoldingsTable } from '../components/HoldingsTable';
import { PortfolioChatPane } from '../components/PortfolioChatPane';
import type { PortfolioSnapshot } from '../types';
import {
  brokerLabel,
  formatINR,
  formatPct,
  formatSignedINR,
  formatTimestamp,
} from '../utils/format';

export function PortfolioPage() {
  const [snapshot, setSnapshot] = useState<PortfolioSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [enablingDemo, setEnablingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPortfolio = useCallback(async () => {
    setError(null);
    try {
      const data = await api.getPortfolio();
      setSnapshot(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPortfolio();
  }, [loadPortfolio]);

  async function handleSync() {
    setSyncing(true);
    setError(null);
    try {
      const data = await api.syncPortfolio();
      setSnapshot(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSyncing(false);
    }
  }

  async function handleEnableDemo() {
    setEnablingDemo(true);
    setError(null);
    try {
      await api.setDemoMode(true);
      const data = await api.syncPortfolio();
      setSnapshot(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEnablingDemo(false);
    }
  }

  const isConnected = (snapshot?.connectedBrokers.length ?? 0) > 0;
  const brokerErrors =
    snapshot?.brokerStatuses.filter((b) => b.status === 'error' || b.status === 'token_expired') ??
    [];

  return (
    <div className="flex h-full flex-col gap-5 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Portfolio
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            {isConnected ? (
              <>
                <span>Aggregated across:</span>
                {snapshot?.connectedBrokers.map((broker) => (
                  <span
                    key={broker}
                    className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 font-medium text-emerald-700 ring-1 ring-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                  >
                    {brokerLabel(broker)}
                  </span>
                ))}
                <span>•</span>
                <span>Last synced {formatTimestamp(snapshot?.lastSyncedAt)}</span>
              </>
            ) : (
              <span>Connect Zerodha or Upstox to view your aggregated investments</span>
            )}
          </div>
        </div>

        {isConnected && (
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={syncing}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-xs transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:shadow-none dark:hover:border-slate-600 dark:hover:bg-slate-800"
            >
              <RefreshCw className={['h-3.5 w-3.5', syncing ? 'animate-spin' : ''].join(' ')} />
              <span>{syncing ? 'Syncing...' : 'Refresh Holdings'}</span>
            </button>
          </div>
        )}
      </header>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-200">
          {error}
        </div>
      )}

      {brokerErrors.length > 0 && (
        <div className="space-y-2">
          {brokerErrors.map((b) => (
            <div
              key={b.broker}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
                <span>
                  <strong className="font-semibold">{brokerLabel(b.broker)}:</strong>{' '}
                  {b.error || 'Failed to sync holdings.'}
                </span>
              </div>
              <Link
                to="/settings"
                className="font-medium text-amber-950 underline hover:text-black dark:text-amber-100 dark:hover:text-white"
              >
                Update / Refresh Token in Settings
              </Link>
            </div>
          ))}
        </div>
      )}

      <div className="grid flex-1 grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">
        {/* Left/Main Dashboard Column */}
        <div className="flex min-w-0 flex-col gap-5">
          {loading ? (
            <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm text-slate-500 shadow-xs dark:border-slate-800/80 dark:bg-slate-900/60 dark:text-slate-400 dark:shadow-none">
              Loading portfolio...
            </div>
          ) : !isConnected ? (
            <div className="flex flex-col items-start justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 shadow-xs dark:border-slate-700 dark:bg-slate-900/50 dark:shadow-none">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/30 dark:text-emerald-400">
                <Link2 className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-xl font-semibold text-slate-900 dark:text-white">
                Connect a broker API to get started
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                No broker API is connected yet. Add your Zerodha Kite or Upstox API tokens in
                Settings so PeFi can securely fetch, aggregate, and track your stocks and mutual
                funds on the backend.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link
                  to="/settings"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
                >
                  <Wallet className="h-4 w-4" />
                  <span>Connect Broker in Settings</span>
                  <ArrowUpRight className="h-4 w-4" />
                </Link>

                <button
                  type="button"
                  onClick={() => void handleEnableDemo()}
                  disabled={enablingDemo}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                >
                  <Sparkles className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
                  <span>{enablingDemo ? 'Loading Demo...' : 'Load Demo Portfolio'}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Single Row: Total Portfolio Value, Invested, Returns */}
              <section
                aria-label="Portfolio summary"
                className="grid grid-cols-1 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white shadow-xs md:grid-cols-3 md:divide-x md:divide-y-0 dark:divide-slate-800/80 dark:border-slate-800/80 dark:bg-slate-900/60 dark:shadow-none"
              >
                <div className="p-5">
                  <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Total Portfolio Value
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-white">
                    {formatINR(snapshot?.summary.totalValue ?? 0)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Across {snapshot?.summary.holdingsCount ?? 0} holdings
                  </div>
                </div>

                <div className="p-5">
                  <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Total Invested
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold text-slate-800 dark:text-slate-100">
                    {formatINR(snapshot?.summary.totalInvested ?? 0)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">Cost basis across brokers</div>
                </div>

                <div className="p-5">
                  <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Total Returns
                  </div>
                  {(() => {
                    const ret = snapshot?.summary.totalReturns ?? 0;
                    const retPct = snapshot?.summary.totalReturnsPct ?? 0;
                    const isGain = ret >= 0;
                    return (
                      <>
                        <div
                          className={[
                            'mt-2 font-mono text-2xl font-semibold',
                            isGain
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400',
                          ].join(' ')}
                        >
                          {formatSignedINR(ret)}
                        </div>
                        <div
                          className={[
                            'mt-1 inline-flex items-center rounded-md px-2 py-0.5 font-mono text-xs font-medium',
                            isGain
                              ? 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : 'bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
                          ].join(' ')}
                        >
                          {formatPct(retPct)} overall
                        </div>
                      </>
                    );
                  })()}
                </div>
              </section>

              {/* Scrollable Holdings Table (10 visible rows, scroll for more) */}
              <HoldingsTable holdings={snapshot?.holdings ?? []} />
            </>
          )}
        </div>

        {/* Right Pane: LLM Agent */}
        <div className="min-w-0">
          <PortfolioChatPane hasPortfolioData={isConnected && (snapshot?.holdings.length ?? 0) > 0} />
        </div>
      </div>
    </div>
  );
}
