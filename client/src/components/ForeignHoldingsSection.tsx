import { useEffect, useMemo, useState } from 'react';
import { Globe, Search } from 'lucide-react';
import type {
  AggregatedHolding,
  BrokerSyncStatus,
  FxRateInfo,
  HoldingCurrency,
  PortfolioSummary,
} from '../types';
import {
  formatForeignQuantity,
  formatINR,
  formatSignedINR,
  formatSignedUSD,
  formatTimestamp,
  formatUSD,
} from '../utils/format';
import { HoldingsResponsiveList } from './HoldingsResponsiveList';
import { HoldingsSummaryBar } from './HoldingsSummaryBar';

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
  embedded?: boolean;
}

export function ForeignHoldingsSection({
  holdings,
  summary,
  fxRate,
  brokerStatuses = [],
  hideAmounts = false,
  embedded = false,
}: ForeignHoldingsSectionProps) {
  const [currency, setCurrency] = useState<HoldingCurrency>(getInitialForeignCurrency);
  const [query, setQuery] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(FOREIGN_CURRENCY_STORAGE_KEY, currency);
    } catch {
      // Ignore storage errors
    }
  }, [currency]);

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

  const filteredHoldings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return holdings.filter((item) => {
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.symbol.toLowerCase().includes(q) ||
        item.brokers.some((b) => b.toLowerCase().includes(q)) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [holdings, query]);

  const content = (
    <>
      {/* Header + Currency Toggle */}
      <div
        className={[
          'flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5',
          embedded
            ? 'border-b border-slate-200 bg-white py-3.5 dark:border-slate-700/80 dark:bg-slate-900'
            : 'pefi-card-header py-4',
        ].join(' ')}
      >
        <div className="flex items-center gap-2.5">
          {!embedded && (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 ring-1 ring-sky-500/25 dark:bg-sky-500/15 dark:text-sky-400">
              <Globe className="h-4 w-4" />
            </div>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              {!embedded && (
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Foreign Investments
                </h2>
              )}
              {hasFxRate && fxRate && (
                <span
                  title={`Source: ${fxRate.source} • Cached ${formatTimestamp(fxRate.fetchedAt)}${
                    fxRate.isStale ? ' (stale cache)' : ''
                  }`}
                  className={[
                    'rounded-full px-2 py-0.5 font-mono text-[11px] font-medium ring-1',
                    fxRate.isStale
                      ? 'bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:text-amber-300'
                      : 'bg-slate-50 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-600',
                  ].join(' ')}
                >
                  1 USD = ₹{fxRate.usdToInr.toFixed(2)}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              US &amp; Global stocks from INDmoney and Upstox ({filteredHoldings.length} of{' '}
              {holdings.length})
            </p>
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
          {/* INR / USD Toggle */}
          <div
            role="group"
            aria-label="Foreign investments display currency"
            className="pefi-segment-track text-xs"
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
                      ? 'pefi-segment-active'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
                  ].join(' ')}
                >
                  {unit === 'USD' ? 'USD ($)' : 'INR (₹)'}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-48">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter foreign ticker, tag..."
              className="pefi-input w-full rounded-lg py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Foreign Aggregate Summary Bar before the table */}
      <HoldingsSummaryBar
        regionLabel="Foreign"
        currencyLabel={effectiveCurrency}
        summary={summary}
        hideAmounts={hideAmounts}
        formatAmount={formatMoney}
        formatSignedAmount={formatSignedMoney}
        holdingsSubtext={`Across ${summary.holdingsCount} foreign ${
          summary.holdingsCount === 1 ? 'holding' : 'holdings'
        }`}
        investedSubtext={
          effectiveCurrency === 'INR' && fxRate
            ? `Converted @ ₹${fxRate.usdToInr.toFixed(2)}/USD`
            : 'USD cost basis'
        }
      />

      {/* Foreign Holdings Responsive List / Table */}
      <HoldingsResponsiveList
        holdings={filteredHoldings}
        brokerStatuses={brokerStatuses}
        hideAmounts={hideAmounts}
        nameColumnLabel="Foreign Stock / ETF"
        emptyMessage={
          holdings.length === 0
            ? 'No foreign holdings found for the selected accounts.'
            : 'No foreign holdings match your current filter.'
        }
        maxHeightClass="max-h-[480px]"
        sortAriaPrefix="Sort foreign holdings by"
        formatAmount={formatMoney}
        formatSignedAmount={formatSignedMoney}
        formatQuantity={(item) => formatForeignQuantity(item.quantity)}
        getAssetBadge={() => ({
          label: 'Global Equity',
          className: 'bg-indigo-500/10 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
        })}
      />
    </>
  );

  if (embedded) {
    return <div className="flex flex-col">{content}</div>;
  }

  return (
    <section aria-label="Foreign investments" className="pefi-card flex flex-col overflow-hidden">
      {content}
    </section>
  );
}
