import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { AggregatedHolding, BrokerSyncStatus } from '../types';
import { formatINR, formatSignedINR } from '../utils/format';
import { HoldingsResponsiveList } from './HoldingsResponsiveList';

interface HoldingsTableProps {
  holdings: AggregatedHolding[];
  brokerStatuses?: BrokerSyncStatus[];
  hideAmounts?: boolean;
}

type AssetFilter = 'ALL' | 'STOCK' | 'MUTUAL_FUND';

export function HoldingsTable({
  holdings,
  brokerStatuses = [],
  hideAmounts = false,
}: HoldingsTableProps) {
  const [filter, setFilter] = useState<AssetFilter>('ALL');
  const [query, setQuery] = useState('');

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

  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800/80 dark:bg-slate-900/60 dark:shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-5 dark:border-slate-800/80">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Investments</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Showing {filteredHoldings.length} of {holdings.length} holdings
            {filteredHoldings.length > 10 ? ' — scroll to view more' : ''}
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950/70">
            {(['ALL', 'STOCK', 'MUTUAL_FUND'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={[
                  'rounded-md px-2.5 py-1 font-medium transition-colors',
                  filter === tab
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white dark:shadow-none'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
                ].join(' ')}
              >
                {tab === 'ALL' ? 'All' : tab === 'STOCK' ? 'Stocks' : 'Mutual Funds'}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-48">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter symbol, fund, tag..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:border-emerald-500/50 focus:outline-none dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200 dark:placeholder-slate-500"
            />
          </div>
        </div>
      </div>

      {/* Scrollable container sized to ~10 visible rows on desktop (44px header + 10 * ~56px rows = ~604px) */}
      <HoldingsResponsiveList
        holdings={filteredHoldings}
        brokerStatuses={brokerStatuses}
        hideAmounts={hideAmounts}
        nameColumnLabel="Stock / Mutual Fund"
        emptyMessage="No holdings match your current filter."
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
    </section>
  );
}
