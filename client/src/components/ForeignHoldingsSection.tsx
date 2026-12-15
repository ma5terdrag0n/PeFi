import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Globe, Search } from 'lucide-react';
import type {
  AggregatedHolding,
  BrokerSyncStatus,
  FxRateInfo,
  HoldingCurrency,
  PortfolioSummary,
} from '../types';
import {
  brokerLabel,
  formatForeignQuantity,
  formatINR,
  formatPct,
  formatShortDate,
  formatSignedINR,
  formatSignedUSD,
  formatTimestamp,
  formatUSD,
  MASKED_AMOUNT,
} from '../utils/format';
import { getStatusLastFetchedAt } from '../utils/tagStatus';

const FOREIGN_CURRENCY_STORAGE_KEY = 'pefi-foreign-currency';

function getInitialForeignCurrency(): HoldingCurrency {
  if (typeof window === 'undefined') return 'USD';
  try {
    const saved = window.localStorage.getItem(FOREIGN_CURRENCY_STORAGE_KEY);
    return saved === 'INR' ? 'INR' : 'USD';
  } catch {
    return 'USD';
  }
}

interface ForeignHoldingsSectionProps {
  holdings: AggregatedHolding[];
  summary: PortfolioSummary;
  fxRate?: FxRateInfo;
  brokerStatuses?: BrokerSyncStatus[];
  hideAmounts?: boolean;
}

type SortColumn = 'invested' | 'current' | 'returns';
type SortDirection = 'asc' | 'desc';

export function ForeignHoldingsSection({
  holdings,
  summary,
  fxRate,
  brokerStatuses = [],
  hideAmounts = false,
}: ForeignHoldingsSectionProps) {
  const [currency, setCurrency] = useState<HoldingCurrency>(getInitialForeignCurrency);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortColumn>('current');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  useEffect(() => {
    try {
      window.localStorage.setItem(FOREIGN_CURRENCY_STORAGE_KEY, currency);
    } catch {
      // Ignore storage errors
    }
  }, [currency]);

  const statusByAccountId = useMemo(
    () => new Map(brokerStatuses.map((s) => [s.accountId, s])),
    [brokerStatuses]
  );

  const hasFxRate = Boolean(fxRate && Number.isFinite(fxRate.usdToInr) && fxRate.usdToInr > 0);
  const effectiveCurrency: HoldingCurrency = currency === 'INR' && hasFxRate ? 'INR' : 'USD';
  const multiplier = effectiveCurrency === 'INR' && fxRate ? fxRate.usdToInr : 1;

  function formatMoney(usdAmount: number): string {
    const converted = usdAmount * multiplier;
    return effectiveCurrency === 'INR' ? formatINR(converted) : formatUSD(converted);
  }

  function formatSignedMoney(usdAmount: number): string {
    const converted = usdAmount * multiplier;
    return effectiveCurrency === 'INR'
      ? formatSignedINR(converted)
      : formatSignedUSD(converted);
  }

  function handleSort(column: SortColumn) {
    if (sortBy === column) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(column);
      setSortDir('desc');
    }
  }

  const filteredAndSorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = holdings.filter((item) => {
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.symbol.toLowerCase().includes(q) ||
        item.brokers.some((b) => b.toLowerCase().includes(q)) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => (a[sortBy] - b[sortBy]) * factor);
  }, [holdings, query, sortBy, sortDir]);

  function renderSortIcon(column: SortColumn) {
    if (sortBy !== column) {
      return <ArrowUpDown className="h-3.5 w-3.5 opacity-45" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
    );
  }

  const isSummaryGain = summary.totalReturns >= 0;

  return (
    <section
      aria-label="Foreign investments"
      className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800/80 dark:bg-slate-900/60 dark:shadow-none"
    >
      {/* Header + Currency Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800/80">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 ring-1 ring-sky-500/20 dark:bg-sky-500/15 dark:text-sky-400">
            <Globe className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Foreign Investments
              </h2>
              {hasFxRate && fxRate && (
                <span
                  title={`Source: ${fxRate.source} • Cached ${formatTimestamp(fxRate.fetchedAt)}${
                    fxRate.isStale ? ' (stale cache)' : ''
                  }`}
                  className={[
                    'rounded-full px-2 py-0.5 font-mono text-[11px] font-medium ring-1',
                    fxRate.isStale
                      ? 'bg-amber-500/10 text-amber-700 ring-amber-500/25 dark:text-amber-300'
                      : 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
                  ].join(' ')}
                >
                  1 USD = ₹{fxRate.usdToInr.toFixed(2)}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              US &amp; Global stocks from INDmoney and Upstox ({filteredAndSorted.length} of{' '}
              {holdings.length})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* INR / USD Toggle */}
          <div
            role="group"
            aria-label="Foreign investments display currency"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950/70"
          >
            {(['USD', 'INR'] as const).map((unit) => {
              const disabled = unit === 'INR' && !hasFxRate;
              const active = effectiveCurrency === unit;
              return (
                <button
                  key={unit}
                  type="button"
                  disabled={disabled}
                  onClick={() => setCurrency(unit)}
                  title={
                    disabled
                      ? 'USD to INR exchange rate is currently unavailable'
                      : `Display foreign investments in ${unit}`
                  }
                  className={[
                    'rounded-md px-2.5 py-1 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
                    active
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white dark:shadow-none'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
                  ].join(' ')}
                >
                  {unit === 'USD' ? 'USD ($)' : 'INR (₹)'}
                </button>
              );
            })}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter foreign ticker, tag..."
              className="w-48 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:border-emerald-500/50 focus:outline-none dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200 dark:placeholder-slate-500"
            />
          </div>
        </div>
      </div>

      {/* Foreign Aggregate Summary Bar before the table */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 border-b border-slate-200 bg-slate-50/60 md:grid-cols-3 md:divide-x md:divide-y-0 dark:divide-slate-800/80 dark:border-slate-800/80 dark:bg-slate-950/35">
        <div className="px-5 py-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Foreign Value ({effectiveCurrency})
          </div>
          <div className="mt-1 font-mono text-lg font-semibold text-slate-900 dark:text-white">
            {hideAmounts ? MASKED_AMOUNT : formatMoney(summary.totalValue)}
          </div>
          <div className="text-[11px] text-slate-500">
            Across {summary.holdingsCount} foreign{' '}
            {summary.holdingsCount === 1 ? 'holding' : 'holdings'}
          </div>
        </div>

        <div className="px-5 py-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Foreign Invested ({effectiveCurrency})
          </div>
          <div className="mt-1 font-mono text-lg font-semibold text-slate-800 dark:text-slate-100">
            {hideAmounts ? MASKED_AMOUNT : formatMoney(summary.totalInvested)}
          </div>
          <div className="text-[11px] text-slate-500">
            {effectiveCurrency === 'INR' && fxRate
              ? `Converted @ ₹${fxRate.usdToInr.toFixed(2)}/USD`
              : 'USD cost basis'}
          </div>
        </div>

        <div className="px-5 py-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Foreign Returns ({effectiveCurrency})
          </div>
          <div
            className={[
              'mt-1 font-mono text-lg font-semibold',
              isSummaryGain
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400',
            ].join(' ')}
          >
            {hideAmounts ? formatPct(summary.totalReturnsPct) : formatSignedMoney(summary.totalReturns)}
          </div>
          {!hideAmounts && (
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {formatPct(summary.totalReturnsPct)} return
            </div>
          )}
        </div>
      </div>

      {/* Foreign Holdings Table */}
      <div className="pefi-scroll max-h-[480px] overflow-y-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 text-xs uppercase tracking-wider text-slate-500 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 dark:text-slate-400">
            <tr>
              <th className="h-11 px-5 font-medium">Foreign Stock / ETF</th>
              <th className="h-11 px-4 text-right font-medium">
                <button
                  type="button"
                  onClick={() => handleSort('invested')}
                  className="inline-flex items-center justify-end gap-1 uppercase transition-colors hover:text-slate-900 dark:hover:text-white"
                  aria-label="Sort foreign holdings by Invested"
                >
                  <span>Invested</span>
                  {renderSortIcon('invested')}
                </button>
              </th>
              <th className="h-11 px-4 text-right font-medium">
                <button
                  type="button"
                  onClick={() => handleSort('current')}
                  className="inline-flex items-center justify-end gap-1 uppercase transition-colors hover:text-slate-900 dark:hover:text-white"
                  aria-label="Sort foreign holdings by Current"
                >
                  <span>Current</span>
                  {renderSortIcon('current')}
                </button>
              </th>
              <th className="h-11 px-5 text-right font-medium">
                <button
                  type="button"
                  onClick={() => handleSort('returns')}
                  className="inline-flex items-center justify-end gap-1 uppercase transition-colors hover:text-slate-900 dark:hover:text-white"
                  aria-label="Sort foreign holdings by Returns"
                >
                  <span>Returns</span>
                  {renderSortIcon('returns')}
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/60">
            {filteredAndSorted.length === 0 ? (
              <tr>
                <td
                  colSpan={4}
                  className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400"
                >
                  {holdings.length === 0
                    ? 'No foreign holdings found for the selected accounts.'
                    : 'No foreign holdings match your current filter.'}
                </td>
              </tr>
            ) : (
              filteredAndSorted.map((item) => {
                const isGain = item.returns >= 0;
                return (
                  <tr
                    key={item.id}
                    className="h-14 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/35"
                  >
                    <td className="px-5 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                          {item.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono text-slate-700 dark:text-slate-300">
                            {item.symbol}
                          </span>
                          <span>•</span>
                          <span className="rounded bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                            Global Equity
                          </span>
                          {item.breakdown.map((b) => {
                            const acctStatus = statusByAccountId.get(b.accountId);
                            const isStale = Boolean(acctStatus && acctStatus.status !== 'ok');
                            const fetchedAt = acctStatus
                              ? getStatusLastFetchedAt(acctStatus)
                              : undefined;
                            return (
                              <span
                                key={b.accountId}
                                title={
                                  fetchedAt
                                    ? `Last fetched: ${formatTimestamp(fetchedAt)}${
                                        isStale ? ' (cached)' : ''
                                      }`
                                    : undefined
                                }
                                className={[
                                  'rounded px-1.5 py-0.5 text-[10px] font-medium ring-1',
                                  isStale
                                    ? 'bg-amber-500/10 text-amber-700 ring-amber-500/25 dark:text-amber-300'
                                    : 'bg-sky-500/10 text-sky-700 ring-sky-500/20 dark:text-sky-300',
                                ].join(' ')}
                              >
                                {brokerLabel(b.broker)} • {b.tag}
                                {isStale && fetchedAt ? ` • Cached ${formatShortDate(fetchedAt)}` : ''}
                              </span>
                            );
                          })}
                          <span className="text-slate-400 dark:text-slate-500">
                            Qty {formatForeignQuantity(item.quantity)}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-slate-700 dark:text-slate-200">
                      {hideAmounts ? MASKED_AMOUNT : formatMoney(item.invested)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-medium text-slate-900 dark:text-white">
                      {hideAmounts ? MASKED_AMOUNT : formatMoney(item.current)}
                    </td>
                    <td
                      className={[
                        'whitespace-nowrap px-5 py-2.5 text-right font-mono',
                        isGain
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400',
                      ].join(' ')}
                    >
                      {hideAmounts ? (
                        <div className="font-medium">{formatPct(item.returnsPct)}</div>
                      ) : (
                        <>
                          <div className="font-medium">{formatSignedMoney(item.returns)}</div>
                          <div className="text-xs opacity-85">{formatPct(item.returnsPct)}</div>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
