import { useMemo, useState } from 'react';
import { Landmark, Search } from 'lucide-react';
import type { AggregatedHolding, BrokerSyncStatus, PortfolioSummary } from '../types';
import { formatINR, formatSignedINR } from '../utils/format';
import { summarizeHoldings } from '../utils/holdings';
import { HoldingsResponsiveList } from './HoldingsResponsiveList';
import { HoldingsSummaryBar } from './HoldingsSummaryBar';

interface HoldingsTableProps {
  holdings: AggregatedHolding[];
  summary?: PortfolioSummary;
  brokerStatuses?: BrokerSyncStatus[];
  hideAmounts?: boolean;
  embedded?: boolean;
}

type AssetFilter = 'ALL' | 'STOCK' | 'MUTUAL_FUND';

export function HoldingsTable({
  holdings,
  summary,
  brokerStatuses = [],
  hideAmounts = false,
  embedded = false,
}: HoldingsTableProps) {
  const [filter, setFilter] = useState<AssetFilter>('ALL');
  const [query, setQuery] = useState('');

  const resolvedSummary = useMemo(
    () => summary ?? summarizeHoldings(holdings),
    [summary, holdings]
  );

  const filteredHoldings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return holdings.filter((item) => {
      if (filter !== 'ALL' && item.assetType !== filter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.symbol.toLowerCase().includes(q) ||
        item.brokers.some((b) => b.toLowerCase().includes(q)) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [holdings, filter, query]);

  const content = (
    <>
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
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-400">
              <Landmark className="h-4 w-4" />
            </div>
          )}
          <div>
            {!embedded && (
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Indian Investments
              </h2>
            )}
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Showing {filteredHoldings.length} of {holdings.length} holdings
              {filteredHoldings.length > 10 ? ' — scroll to view more' : ''}
            </p>
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
          <div className="pefi-segment-track text-xs">
            {(['ALL', 'STOCK', 'MUTUAL_FUND'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={[
                  'rounded-md px-2.5 py-1 font-medium transition-colors',
                  filter === tab
                    ? 'pefi-segment-active'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
                ].join(' ')}
              >
                {tab === 'ALL' ? 'All' : tab === 'STOCK' ? 'Stocks' : 'Mutual Funds'}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-48">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter symbol, fund, tag..."
              className="pefi-input w-full rounded-lg py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Indian Aggregate Summary Bar before the table */}
      <HoldingsSummaryBar
        regionLabel="Indian"
        currencyLabel="INR"
        summary={resolvedSummary}
        hideAmounts={hideAmounts}
        formatAmount={formatINR}
        formatSignedAmount={formatSignedINR}
        holdingsSubtext={`Across ${resolvedSummary.holdingsCount} Indian ${
          resolvedSummary.holdingsCount === 1 ? 'holding' : 'holdings'
        }`}
        investedSubtext="INR cost basis"
      />

      {/* Scrollable container sized to ~10 visible rows on desktop (44px header + 10 * ~56px rows = ~604px) */}
      <HoldingsResponsiveList
        holdings={filteredHoldings}
        brokerStatuses={brokerStatuses}
        hideAmounts={hideAmounts}
        nameColumnLabel="Stock / Mutual Fund"
        emptyMessage={
          holdings.length === 0
            ? 'No Indian holdings found for the selected accounts.'
            : 'No holdings match your current filter.'
        }
        maxHeightClass="max-h-[604px]"
        sortAriaPrefix="Sort by"
        formatAmount={formatINR}
        formatSignedAmount={formatSignedINR}
        formatQuantity={(item) => item.quantity.toFixed(item.assetType === 'MUTUAL_FUND' ? 2 : 0)}
        getAssetBadge={(item) => ({
          label: item.assetType === 'MUTUAL_FUND' ? 'Mutual Fund' : 'Equity',
          className: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
        })}
      />
    </>
  );

  if (embedded) {
    return <div className="flex flex-col">{content}</div>;
  }

  return (
    <section aria-label="Indian investments" className="pefi-card flex flex-col overflow-hidden">
      {content}
    </section>
  );
}
