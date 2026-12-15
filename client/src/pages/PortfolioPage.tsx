import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Check,
  Eye,
  EyeOff,
  Link2,
  RefreshCw,
  Sparkles,
  Tag,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { ForeignHoldingsSection } from '../components/ForeignHoldingsSection';
import { HoldingsTable } from '../components/HoldingsTable';
import { PortfolioCharts } from '../components/PortfolioCharts';
import { PortfolioChatPane, type QueuedChatPrompt } from '../components/PortfolioChatPane';
import type {
  AggregatedHolding,
  BrokerId,
  PortfolioSnapshot,
  PortfolioSummary,
} from '../types';
import { buildPortfolioInsights } from '../utils/chatInsights';
import {
  brokerLabel,
  formatINR,
  formatPct,
  formatShortDate,
  formatSignedINR,
  formatTimestamp,
  MASKED_AMOUNT,
} from '../utils/format';
import {
  loadCachedSelectedTags,
  resolveSelectedTags,
  saveCachedSelectedTags,
} from '../utils/tagSelection';
import { buildTagFetchStatusMap, getStatusLastFetchedAt } from '../utils/tagStatus';

const HIDE_AMOUNTS_STORAGE_KEY = 'pefi-hide-amounts';

function getInitialHideAmounts(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(HIDE_AMOUNTS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function filterHoldingsByTagSet(
  sourceHoldings: AggregatedHolding[],
  tagSet: Set<string>
): AggregatedHolding[] {
  const holdings: AggregatedHolding[] = [];

  for (const h of sourceHoldings) {
    const matchingBreakdown = h.breakdown.filter((b) => tagSet.has(b.tag));
    if (matchingBreakdown.length === 0) continue;

    let quantity = 0;
    let invested = 0;
    let current = 0;
    let weightedPriceNumerator = 0;
    const brokers = new Set<BrokerId>();
    const tags = new Set<string>();

    for (const b of matchingBreakdown) {
      quantity += b.quantity;
      invested += b.invested;
      current += b.current;
      weightedPriceNumerator += b.quantity * b.lastPrice;
      brokers.add(b.broker);
      tags.add(b.tag);
    }

    const returns = current - invested;
    const returnsPct = invested > 0 ? (returns / invested) * 100 : 0;
    const averagePrice = quantity > 0 ? invested / quantity : 0;
    const lastPrice = quantity > 0 ? weightedPriceNumerator / quantity : h.lastPrice;

    holdings.push({
      ...h,
      brokers: Array.from(brokers),
      tags: Array.from(tags),
      breakdown: matchingBreakdown,
      quantity,
      averagePrice,
      lastPrice,
      invested,
      current,
      returns,
      returnsPct,
    });
  }

  return holdings;
}

function summarizeHoldings(holdings: AggregatedHolding[]): PortfolioSummary {
  const totalInvested = holdings.reduce((sum, h) => sum + h.invested, 0);
  const totalValue = holdings.reduce((sum, h) => sum + h.current, 0);
  const totalReturns = totalValue - totalInvested;
  const totalReturnsPct = totalInvested > 0 ? (totalReturns / totalInvested) * 100 : 0;

  return {
    totalValue,
    totalInvested,
    totalReturns,
    totalReturnsPct,
    holdingsCount: holdings.length,
  };
}

function convertHoldingsToInr(
  foreignHoldings: AggregatedHolding[],
  usdToInr: number
): AggregatedHolding[] {
  if (!Number.isFinite(usdToInr) || usdToInr <= 0) return [];
  return foreignHoldings.map((h) => ({
    ...h,
    currency: 'INR',
    averagePrice: h.averagePrice * usdToInr,
    lastPrice: h.lastPrice * usdToInr,
    invested: h.invested * usdToInr,
    current: h.current * usdToInr,
    returns: h.returns * usdToInr,
    breakdown: h.breakdown.map((b) => ({
      ...b,
      invested: b.invested * usdToInr,
      current: b.current * usdToInr,
      returns: b.returns * usdToInr,
      lastPrice: b.lastPrice * usdToInr,
    })),
  }));
}

function aggregateFilteredView(
  snapshot: PortfolioSnapshot | null,
  selectedTags: string[]
): {
  holdings: AggregatedHolding[];
  foreignHoldings: AggregatedHolding[];
  foreignSummary: PortfolioSummary;
  chartHoldings: AggregatedHolding[];
  summary: PortfolioSummary;
} {
  const emptySummary: PortfolioSummary = {
    totalValue: 0,
    totalInvested: 0,
    totalReturns: 0,
    totalReturnsPct: 0,
    holdingsCount: 0,
  };

  if (!snapshot || selectedTags.length === 0) {
    return {
      holdings: [],
      foreignHoldings: [],
      foreignSummary: emptySummary,
      chartHoldings: [],
      summary: emptySummary,
    };
  }

  const tagSet = new Set(selectedTags);
  const holdings = filterHoldingsByTagSet(snapshot.holdings, tagSet);
  const foreignHoldings = filterHoldingsByTagSet(snapshot.foreignHoldings ?? [], tagSet);
  const foreignSummary = summarizeHoldings(foreignHoldings);

  const usdToInr = snapshot.fxRate?.usdToInr ?? 0;
  const foreignInInr = convertHoldingsToInr(foreignHoldings, usdToInr);
  const chartHoldings = [...holdings, ...foreignInInr];

  const domesticSummary = summarizeHoldings(holdings);
  const rate = Number.isFinite(usdToInr) && usdToInr > 0 ? usdToInr : 0;
  const totalInvested = domesticSummary.totalInvested + foreignSummary.totalInvested * rate;
  const totalValue = domesticSummary.totalValue + foreignSummary.totalValue * rate;
  const totalReturns = totalValue - totalInvested;
  const totalReturnsPct = totalInvested > 0 ? (totalReturns / totalInvested) * 100 : 0;

  return {
    holdings,
    foreignHoldings,
    foreignSummary,
    chartHoldings,
    summary: {
      totalValue,
      totalInvested,
      totalReturns,
      totalReturnsPct,
      holdingsCount: holdings.length + foreignHoldings.length,
    },
  };
}

export function PortfolioPage() {
  const [snapshot, setSnapshot] = useState<PortfolioSnapshot | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>(
    () => loadCachedSelectedTags() ?? []
  );
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [enablingDemo, setEnablingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hideAmounts, setHideAmounts] = useState<boolean>(getInitialHideAmounts);
  const [chatExpanded, setChatExpanded] = useState(false);
  const [queuedChatPrompt, setQueuedChatPrompt] = useState<QueuedChatPrompt | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(HIDE_AMOUNTS_STORAGE_KEY, String(hideAmounts));
    } catch {
      // Ignore storage failures
    }
  }, [hideAmounts]);

  useEffect(() => {
    if (!snapshot || (snapshot.availableTags ?? []).length === 0) return;
    saveCachedSelectedTags(selectedTags);
  }, [selectedTags, snapshot]);

  const syncAvailableTags = useCallback((nextSnapshot: PortfolioSnapshot, resetAll = false) => {
    const tags = nextSnapshot.availableTags ?? [];
    setSelectedTags((prev) => resolveSelectedTags(tags, prev, resetAll));
  }, []);

  const loadPortfolio = useCallback(async () => {
    setError(null);
    try {
      const data = await api.getPortfolio();
      setSnapshot(data);
      syncAvailableTags(data, false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [syncAvailableTags]);

  useEffect(() => {
    void loadPortfolio();
  }, [loadPortfolio]);

  async function handleSync() {
    setSyncing(true);
    setError(null);
    try {
      const data = await api.syncPortfolio();
      setSnapshot(data);
      syncAvailableTags(data, false);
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
      syncAvailableTags(data, true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEnablingDemo(false);
    }
  }

  const availableTags = snapshot?.availableTags ?? [];
  const allTagsSelected =
    availableTags.length > 0 && selectedTags.length === availableTags.length;

  function toggleTag(tag: string) {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  }

  function selectAllTags() {
    setSelectedTags(availableTags);
  }

  function clearTags() {
    setSelectedTags([]);
  }

  const {
    holdings: filteredHoldings,
    foreignHoldings: filteredForeignHoldings,
    foreignSummary: filteredForeignSummary,
    chartHoldings,
    summary: filteredSummary,
  } = useMemo(() => aggregateFilteredView(snapshot, selectedTags), [snapshot, selectedTags]);

  const isConnected = (snapshot?.connectedAccounts?.length ?? snapshot?.connectedBrokers.length ?? 0) > 0;
  const activeTagsParam = allTagsSelected ? undefined : selectedTags;
  const topInsight = useMemo(() => {
    if (!isConnected || chartHoldings.length === 0) return null;
    return buildPortfolioInsights(chartHoldings, filteredSummary, activeTagsParam)[0] ?? null;
  }, [isConnected, chartHoldings, filteredSummary, activeTagsParam]);
  const brokerErrors =
    snapshot?.brokerStatuses.filter((b) => b.status !== 'ok') ?? [];
  const tagStatusMap = useMemo(() => buildTagFetchStatusMap(snapshot), [snapshot]);

  return (
    <div className="flex min-h-full flex-col gap-5 p-6 xl:h-full xl:overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Portfolio
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            {isConnected ? (
              <>
                <span>Connected accounts:</span>
                {(snapshot?.connectedAccounts ?? []).map((acct) => {
                  const acctStatus = snapshot?.brokerStatuses.find((s) => s.accountId === acct.id);
                  const isError = Boolean(acctStatus && acctStatus.status !== 'ok');
                  const acctFetchedAt = acctStatus
                    ? getStatusLastFetchedAt(acctStatus, snapshot?.lastSyncedAt)
                    : snapshot?.lastSyncedAt;
                  const shortDate = acctFetchedAt ? formatShortDate(acctFetchedAt) : null;
                  const titleText = acctFetchedAt
                    ? `Last fetched: ${formatTimestamp(acctFetchedAt)}${
                        isError && acctStatus?.error ? ` — ${acctStatus.error}` : ''
                      }`
                    : acctStatus?.error;
                  return (
                    <span
                      key={acct.id}
                      title={titleText}
                      className={[
                        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ring-1',
                        isError
                          ? 'bg-amber-500/10 text-amber-800 ring-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300'
                          : 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300',
                      ].join(' ')}
                    >
                      <span>
                        {brokerLabel(acct.broker)} • {acct.tag}
                      </span>
                      {shortDate && (
                        <span className="opacity-80">
                          • {isError && acctStatus?.usingCachedHoldings ? `Cached ${shortDate}` : shortDate}
                        </span>
                      )}
                    </span>
                  );
                })}
                <span>•</span>
                <span>Last synced {formatTimestamp(snapshot?.lastSyncedAt)}</span>
              </>
            ) : (
              <span>Connect Zerodha, Upstox, or INDmoney to view your aggregated investments</span>
            )}
          </div>
        </div>

        {isConnected && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setHideAmounts((prev) => !prev)}
              aria-label={hideAmounts ? 'Show amounts and returns' : 'Hide amounts and returns'}
              aria-pressed={hideAmounts}
              title={hideAmounts ? 'Show amounts and returns' : 'Hide amounts and returns'}
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-700 shadow-xs transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:shadow-none dark:hover:border-slate-600 dark:hover:bg-slate-800"
            >
              {hideAmounts ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>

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
        <div className="shrink-0 rounded-xl border border-rose-500/30 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-200">
          {error}
        </div>
      )}

      {brokerErrors.length > 0 && (
        <div className="shrink-0 space-y-2">
          {brokerErrors.map((b) => (
            <div
              key={b.accountId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
                <span>
                  <strong className="font-semibold">
                    {brokerLabel(b.broker)} ({b.tag}):
                  </strong>{' '}
                  {b.error || 'Failed to sync holdings.'}
                  {b.usingCachedHoldings && b.lastFetchedAt && (
                    <>
                      {' '}
                      <span className="font-medium">
                        Showing {b.holdingsCount} previously fetched{' '}
                        {b.holdingsCount === 1 ? 'holding' : 'holdings'} from{' '}
                        {formatTimestamp(b.lastFetchedAt)}.
                      </span>
                    </>
                  )}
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

      <div className="grid flex-1 grid-cols-1 gap-6 xl:min-h-0 xl:grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_450px]">
        {/* Left/Main Dashboard Column */}
        <div className="pefi-scroll min-w-0 xl:min-h-0 xl:overflow-y-auto xl:pr-1">
          <div className="flex flex-col gap-5">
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
                No broker API is connected yet. Add one or more Zerodha Kite, Upstox, or INDmoney
                accounts with custom tags in Settings so PeFi can securely fetch, aggregate, and
                filter your stocks and mutual funds.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link
                  to="/settings"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
                >
                  <Wallet className="h-4 w-4" />
                  <span>Add Broker in Settings</span>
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
              {/* Multi-Select Tag Filter Bar */}
              {availableTags.length > 0 && (
                <section
                  aria-label="Account tag filter"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800/80 dark:bg-slate-900/60 dark:shadow-none"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                      <Tag className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
                      <span>Filter by Tags:</span>
                    </span>

                    <button
                      type="button"
                      onClick={allTagsSelected ? clearTags : selectAllTags}
                      className={[
                        'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                        allTagsSelected
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800',
                      ].join(' ')}
                    >
                      <span>{allTagsSelected ? 'All Selected' : 'Select All'}</span>
                    </button>

                    {availableTags.map((tag) => {
                      const active = selectedTags.includes(tag);
                      const tagStatus = tagStatusMap[tag];
                      const isStale = Boolean(tagStatus?.hasError);
                      const dateLabel = tagStatus?.lastFetchedAt
                        ? formatShortDate(tagStatus.lastFetchedAt)
                        : 'Not fetched';
                      const pillTitle = tagStatus?.lastFetchedAt
                        ? `Last fetched: ${formatTimestamp(tagStatus.lastFetchedAt)}${
                            isStale && tagStatus.usingCachedHoldings
                              ? ' (showing previously fetched holdings — broker login failed)'
                              : ''
                          }`
                        : 'No holdings fetched yet';
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleTag(tag)}
                          aria-pressed={active}
                          title={pillTitle}
                          className={[
                            'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                            active
                              ? 'bg-indigo-600 text-white shadow-xs dark:bg-indigo-500 dark:text-white'
                              : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800',
                          ].join(' ')}
                        >
                          {active && <Check className="h-3 w-3" />}
                          {isStale && (
                            <AlertTriangle
                              className={[
                                'h-3 w-3',
                                active ? 'text-amber-200' : 'text-amber-500 dark:text-amber-400',
                              ].join(' ')}
                            />
                          )}
                          <span>{tag}</span>
                          <span
                            className={[
                              'rounded-full px-1.5 py-0.5 text-[10px] font-normal leading-none',
                              isStale
                                ? active
                                  ? 'bg-amber-400/25 text-amber-100'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : active
                                  ? 'bg-white/20 text-indigo-50'
                                  : 'bg-slate-200/70 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
                            ].join(' ')}
                          >
                            {isStale && tagStatus?.usingCachedHoldings
                              ? `Cached ${dateLabel}`
                              : dateLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {selectedTags.length} of {availableTags.length} tag
                    {availableTags.length === 1 ? '' : 's'} active
                  </span>
                </section>
              )}

              {/* Single Row: Total Portfolio Value, Invested, Returns + AI Insight Bridge */}
              <section
                aria-label="Portfolio summary"
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800/80 dark:bg-slate-900/60 dark:shadow-none"
              >
                <div className="grid grid-cols-1 divide-y divide-slate-200 md:grid-cols-3 md:divide-x md:divide-y-0 dark:divide-slate-800/80">
                  <div className="p-5">
                    <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Total Portfolio Value
                    </div>
                    <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-white">
                      {hideAmounts ? MASKED_AMOUNT : formatINR(filteredSummary.totalValue)}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Across {filteredSummary.holdingsCount} holdings
                      {filteredForeignHoldings.length > 0
                        ? ` (incl. ${filteredForeignHoldings.length} foreign)`
                        : ''}
                    </div>
                  </div>

                  <div className="p-5">
                    <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Total Invested
                    </div>
                    <div className="mt-2 font-mono text-2xl font-semibold text-slate-800 dark:text-slate-100">
                      {hideAmounts ? MASKED_AMOUNT : formatINR(filteredSummary.totalInvested)}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      {filteredForeignHoldings.length > 0 && snapshot?.fxRate?.usdToInr
                        ? `INR total @ ₹${snapshot.fxRate.usdToInr.toFixed(2)}/USD`
                        : 'Cost basis for selected tags'}
                    </div>
                  </div>

                  <div className="p-5">
                    <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Total Returns
                    </div>
                    {(() => {
                      const ret = filteredSummary.totalReturns;
                      const retPct = filteredSummary.totalReturnsPct;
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
                            {hideAmounts ? formatPct(retPct) : formatSignedINR(ret)}
                          </div>
                          {hideAmounts ? (
                            <div className="mt-1 text-xs text-slate-500">Overall return percentage</div>
                          ) : (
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
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>

                {topInsight && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-2.5 text-xs dark:border-slate-800/80 dark:bg-slate-950/40">
                    <div className="flex min-w-0 items-center gap-2 text-slate-600 dark:text-slate-300">
                      <Sparkles className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                      <span className="font-medium text-slate-800 dark:text-slate-100">
                        {topInsight.title}
                      </span>
                      <span className="hidden text-slate-500 sm:inline dark:text-slate-400">
                        — {topInsight.subtitle}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setQueuedChatPrompt({
                          id: Date.now(),
                          text: topInsight.prompt,
                          expand: true,
                        })
                      }
                      className="group inline-flex shrink-0 items-center gap-1.5 font-medium text-slate-900 transition-colors hover:text-slate-600 dark:text-slate-100 dark:hover:text-white"
                    >
                      <span>Explore in AI Agent</span>
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </button>
                  </div>
                )}
              </section>

              {/* Distribution & Growth Charts */}
              <PortfolioCharts
                holdings={chartHoldings}
                availableTags={availableTags}
                selectedTags={selectedTags}
                hideAmounts={hideAmounts}
              />

              {/* Scrollable Domestic Holdings Table (10 visible rows, scroll for more, sortable) */}
              <HoldingsTable
                holdings={filteredHoldings}
                brokerStatuses={snapshot?.brokerStatuses}
                hideAmounts={hideAmounts}
              />

              {/* Foreign Investments (Aggregate + INR/USD Toggle + Table) */}
              {((snapshot?.foreignHoldings?.length ?? 0) > 0 ||
                snapshot?.connectedBrokers.some(
                  (b) => b === 'indmoney' || b === 'upstox'
                )) && (
                <ForeignHoldingsSection
                  holdings={filteredForeignHoldings}
                  summary={filteredForeignSummary}
                  fxRate={snapshot?.fxRate}
                  brokerStatuses={snapshot?.brokerStatuses}
                  hideAmounts={hideAmounts}
                />
              )}
            </>
          )}
          </div>
        </div>

        {/* Right Pane: LLM Agent */}
        <div className="min-w-0 xl:h-full xl:min-h-0">
          <PortfolioChatPane
            hasPortfolioData={
              isConnected && (filteredHoldings.length > 0 || filteredForeignHoldings.length > 0)
            }
            holdings={chartHoldings}
            summary={filteredSummary}
            selectedTags={activeTagsParam}
            expanded={chatExpanded}
            onExpandedChange={setChatExpanded}
            queuedPrompt={queuedChatPrompt}
            onQueuedPromptHandled={(id) =>
              setQueuedChatPrompt((prev) => (prev?.id === id ? null : prev))
            }
          />
        </div>
      </div>
    </div>
  );
}
