import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react';
import type { AggregatedHolding, BrokerSyncStatus } from '../types';
import {
  brokerLabel,
  formatINR,
  formatPct,
  formatShortDate,
  formatSignedINR,
  formatTimestamp,
  MASKED_AMOUNT,
} from '../utils/format';
import { getStatusLastFetchedAt } from '../utils/tagStatus';

interface HoldingsTableProps {
  holdings: AggregatedHolding[];
  brokerStatuses?: BrokerSyncStatus[];
  hideAmounts?: boolean;
}

type AssetFilter = 'ALL' | 'STOCK' | 'MUTUAL_FUND';
type SortColumn = 'invested' | 'current' | 'returns';
type SortDirection = 'asc' | 'desc';

export function HoldingsTable({
  holdings,
  brokerStatuses = [],
  hideAmounts = false,
}: HoldingsTableProps) {
  const [filter, setFilter] = useState<AssetFilter>('ALL');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortColumn>('current');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const statusByAccountId = useMemo(
    () => new Map(brokerStatuses.map((s) => [s.accountId, s])),
    [brokerStatuses]
  );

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
      if (filter !== 'ALL' && item.assetType !== filter) return false;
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
  }, [holdings, filter, query, sortBy, sortDir]);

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

  return (
    <section className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800/80 dark:bg-slate-900/60 dark:shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800/80">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Investments</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Showing {filteredAndSorted.length} of {holdings.length} holdings
            {filteredAndSorted.length > 10 ? ' — scroll to view more' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter symbol, fund, tag..."
              className="w-48 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:border-emerald-500/50 focus:outline-none dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200 dark:placeholder-slate-500"
            />
          </div>
        </div>
      </div>

      {/* Scrollable container sized to ~10 visible rows (44px header + 10 * ~56px rows = ~604px) */}
      <div className="pefi-scroll max-h-[604px] overflow-y-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 text-xs uppercase tracking-wider text-slate-500 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 dark:text-slate-400">
            <tr>
              <th className="h-11 px-5 font-medium">Stock / Mutual Fund</th>
              <th className="h-11 px-4 text-right font-medium">
                <button
                  type="button"
                  onClick={() => handleSort('invested')}
                  className="inline-flex items-center justify-end gap-1 uppercase transition-colors hover:text-slate-900 dark:hover:text-white"
                  aria-label="Sort by Invested"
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
                  aria-label="Sort by Current"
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
                  aria-label="Sort by Returns"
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
                <td colSpan={4} className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  No holdings match your current filter.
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
                      <div className="flex items-center gap-2.5">
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                            {item.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono text-slate-700 dark:text-slate-300">
                              {item.symbol}
                            </span>
                            <span>•</span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {item.assetType === 'MUTUAL_FUND' ? 'Mutual Fund' : 'Equity'}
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
                              Qty {item.quantity.toFixed(item.assetType === 'MUTUAL_FUND' ? 2 : 0)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-slate-700 dark:text-slate-200">
                      {hideAmounts ? MASKED_AMOUNT : formatINR(item.invested)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-medium text-slate-900 dark:text-white">
                      {hideAmounts ? MASKED_AMOUNT : formatINR(item.current)}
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
                          <div className="font-medium">{formatSignedINR(item.returns)}</div>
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
