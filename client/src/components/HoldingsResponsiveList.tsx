import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { AggregatedHolding, BrokerSyncStatus } from '../types';
import {
  brokerLabel,
  formatPct,
  formatShortDate,
  formatTimestamp,
  MASKED_AMOUNT,
} from '../utils/format';
import { getStatusLastFetchedAt } from '../utils/tagStatus';

export type HoldingSortColumn = 'invested' | 'current' | 'returns';
export type HoldingSortDirection = 'asc' | 'desc';

const SORT_COLUMNS: ReadonlyArray<{ key: HoldingSortColumn; label: string }> = [
  { key: 'invested', label: 'Invested' },
  { key: 'current', label: 'Current' },
  { key: 'returns', label: 'Returns' },
];

export interface HoldingsResponsiveListProps {
  holdings: AggregatedHolding[];
  brokerStatuses?: BrokerSyncStatus[];
  hideAmounts?: boolean;
  nameColumnLabel: string;
  emptyMessage: string;
  maxHeightClass: string;
  sortAriaPrefix?: string;
  formatAmount: (value: number) => string;
  formatSignedAmount: (value: number) => string;
  formatQuantity: (holding: AggregatedHolding) => string;
  getAssetBadge: (holding: AggregatedHolding) => { label: string; className: string };
}

function SortIcon({
  column,
  sortBy,
  sortDir,
}: {
  column: HoldingSortColumn;
  sortBy: HoldingSortColumn;
  sortDir: HoldingSortDirection;
}) {
  if (sortBy !== column) {
    return <ArrowUpDown className="h-3.5 w-3.5 opacity-45" />;
  }
  return sortDir === 'asc' ? (
    <ArrowUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
  ) : (
    <ArrowDown className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
  );
}

function HoldingMetaBadges({
  holding,
  statusByAccountId,
  formatQuantity,
  getAssetBadge,
}: {
  holding: AggregatedHolding;
  statusByAccountId: Map<string, BrokerSyncStatus>;
  formatQuantity: (holding: AggregatedHolding) => string;
  getAssetBadge: (holding: AggregatedHolding) => { label: string; className: string };
}) {
  const assetBadge = getAssetBadge(holding);

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
      <span className="font-mono text-slate-700 dark:text-slate-300">{holding.symbol}</span>
      <span>•</span>
      <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${assetBadge.className}`}>
        {assetBadge.label}
      </span>
      {holding.breakdown.map((b) => {
        const acctStatus = statusByAccountId.get(b.accountId);
        const isStale = Boolean(acctStatus && acctStatus.status !== 'ok');
        const fetchedAt = acctStatus ? getStatusLastFetchedAt(acctStatus) : undefined;
        return (
          <span
            key={b.accountId}
            title={
              fetchedAt
                ? `Last fetched: ${formatTimestamp(fetchedAt)}${isStale ? ' (cached)' : ''}`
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
      <span className="text-slate-500 dark:text-slate-400">Qty {formatQuantity(holding)}</span>
    </div>
  );
}

/**
 * Renders portfolio holdings as a stacked card list on mobile (< md)
 * and a sticky-header sortable table on tablet/desktop (>= md).
 */
export function HoldingsResponsiveList({
  holdings,
  brokerStatuses = [],
  hideAmounts = false,
  nameColumnLabel,
  emptyMessage,
  maxHeightClass,
  sortAriaPrefix = 'Sort by',
  formatAmount,
  formatSignedAmount,
  formatQuantity,
  getAssetBadge,
}: HoldingsResponsiveListProps) {
  const [sortBy, setSortBy] = useState<HoldingSortColumn>('current');
  const [sortDir, setSortDir] = useState<HoldingSortDirection>('desc');

  const statusByAccountId = useMemo(
    () => new Map(brokerStatuses.map((s) => [s.accountId, s])),
    [brokerStatuses]
  );

  const sortedHoldings = useMemo(() => {
    const factor = sortDir === 'asc' ? 1 : -1;
    return [...holdings].sort((a, b) => (a[sortBy] - b[sortBy]) * factor);
  }, [holdings, sortBy, sortDir]);

  function handleSort(column: HoldingSortColumn) {
    if (sortBy === column) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(column);
      setSortDir('desc');
    }
  }

  return (
    <>
      {/* Mobile Card List (< md): no horizontal scrolling, full-width wrapping names */}
      <div className="md:hidden">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/80 px-4 py-2.5 dark:border-slate-700/80 dark:bg-slate-800/55">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Sort
          </span>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {SORT_COLUMNS.map(({ key, label }) => {
              const active = sortBy === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSort(key)}
                  aria-label={`${sortAriaPrefix} ${label}`}
                  aria-pressed={active}
                  className={[
                    'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                    active
                      ? 'pefi-segment-active'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
                  ].join(' ')}
                >
                  <span>{label}</span>
                  <SortIcon column={key} sortBy={sortBy} sortDir={sortDir} />
                </button>
              );
            })}
          </div>
        </div>

        <div className={`pefi-scroll ${maxHeightClass} overflow-y-auto`}>
          {sortedHoldings.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              {emptyMessage}
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-700/80">
              {sortedHoldings.map((item) => {
                const isGain = item.returns >= 0;
                return (
                  <li
                    key={item.id}
                    className="px-4 py-3.5 even:bg-slate-50/60 dark:even:bg-slate-800/20"
                  >
                    <div className="min-w-0">
                      <div className="line-clamp-2 text-sm font-medium leading-snug text-slate-900 dark:text-slate-100">
                        {item.name}
                      </div>
                      <HoldingMetaBadges
                        holding={item}
                        statusByAccountId={statusByAccountId}
                        formatQuantity={formatQuantity}
                        getAssetBadge={getAssetBadge}
                      />
                    </div>

                    <div className="mt-3 grid grid-cols-3 divide-x divide-slate-200/90 rounded-xl border border-slate-200/90 bg-slate-50/90 py-2 dark:divide-slate-700/70 dark:border-slate-700/75 dark:bg-slate-950/65">
                      <div className="min-w-0 px-2.5">
                        <div className="text-[10px] font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                          Invested
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-700 min-[390px]:text-xs dark:text-slate-200">
                          {hideAmounts ? MASKED_AMOUNT : formatAmount(item.invested)}
                        </div>
                      </div>

                      <div className="min-w-0 px-2.5">
                        <div className="text-[10px] font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                          Current
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] font-medium text-slate-900 min-[390px]:text-xs dark:text-white">
                          {hideAmounts ? MASKED_AMOUNT : formatAmount(item.current)}
                        </div>
                      </div>

                      <div className="min-w-0 px-2.5 text-right">
                        <div className="text-[10px] font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                          Returns
                        </div>
                        <div
                          className={[
                            'mt-0.5 font-mono text-[11px] min-[390px]:text-xs',
                            isGain
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400',
                          ].join(' ')}
                        >
                          {hideAmounts ? (
                            <div className="font-medium">{formatPct(item.returnsPct)}</div>
                          ) : (
                            <>
                              <div className="font-medium">
                                {formatSignedAmount(item.returns)}
                              </div>
                              <div className="text-[10px] opacity-85 min-[390px]:text-[11px]">
                                {formatPct(item.returnsPct)}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Tablet / Desktop Table (>= md) */}
      <div className={`pefi-scroll hidden ${maxHeightClass} overflow-y-auto md:block`}>
        <table className="w-full border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10 border-b-2 border-slate-200 bg-slate-100/95 text-xs uppercase tracking-wider text-slate-600 backdrop-blur dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-300">
            <tr>
              <th className="h-11 px-5 font-semibold">{nameColumnLabel}</th>
              {SORT_COLUMNS.map(({ key, label }, index) => {
                const isLast = index === SORT_COLUMNS.length - 1;
                return (
                  <th
                    key={key}
                    className={`h-11 ${isLast ? 'px-5' : 'px-4'} text-right font-semibold`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSort(key)}
                      className="inline-flex items-center justify-end gap-1 uppercase transition-colors hover:text-slate-900 dark:hover:text-white"
                      aria-label={`${sortAriaPrefix} ${label}`}
                    >
                      <span>{label}</span>
                      <SortIcon column={key} sortBy={sortBy} sortDir={sortDir} />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {sortedHoldings.length === 0 ? (
              <tr>
                <td
                  colSpan={4}
                  className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              sortedHoldings.map((item) => {
                const isGain = item.returns >= 0;
                return (
                  <tr
                    key={item.id}
                    className="h-14 transition-colors even:bg-slate-50/70 hover:bg-indigo-50/45 dark:even:bg-slate-800/25 dark:hover:bg-slate-800/60"
                  >
                    <td className="px-5 py-2.5">
                      <div className="min-w-0">
                        <div className="line-clamp-2 font-medium text-slate-900 dark:text-slate-100">
                          {item.name}
                        </div>
                        <HoldingMetaBadges
                          holding={item}
                          statusByAccountId={statusByAccountId}
                          formatQuantity={formatQuantity}
                          getAssetBadge={getAssetBadge}
                        />
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-slate-700 dark:text-slate-200">
                      {hideAmounts ? MASKED_AMOUNT : formatAmount(item.invested)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-medium text-slate-900 dark:text-white">
                      {hideAmounts ? MASKED_AMOUNT : formatAmount(item.current)}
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
                          <div className="font-medium">{formatSignedAmount(item.returns)}</div>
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
    </>
  );
}
