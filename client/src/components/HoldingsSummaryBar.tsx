import type { PortfolioSummary } from '../types';
import { formatPct, MASKED_AMOUNT } from '../utils/format';

interface HoldingsSummaryBarProps {
  regionLabel: string;
  currencyLabel: string;
  summary: PortfolioSummary;
  hideAmounts?: boolean;
  formatAmount: (value: number) => string;
  formatSignedAmount: (value: number) => string;
  holdingsSubtext: string;
  investedSubtext: string;
}

/**
 * Renders the 3-column aggregate Value, Invested, and Returns header bar
 * above a holdings list so Indian and Foreign sections share identical layout.
 */
export function HoldingsSummaryBar({
  regionLabel,
  currencyLabel,
  summary,
  hideAmounts = false,
  formatAmount,
  formatSignedAmount,
  holdingsSubtext,
  investedSubtext,
}: HoldingsSummaryBarProps) {
  const isSummaryGain = summary.totalReturns >= 0;

  return (
    <div className="grid grid-cols-1 divide-y divide-slate-200 border-b border-slate-200 bg-slate-50/70 md:grid-cols-3 md:divide-x md:divide-y-0 dark:divide-slate-700/80 dark:border-slate-700/80 dark:bg-slate-950/50">
      <div className="px-4 py-3.5 sm:px-5">
        <div className="text-[11px] font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
          {regionLabel} Value ({currencyLabel})
        </div>
        <div className="mt-1 font-mono text-lg font-semibold text-slate-900 dark:text-white">
          {hideAmounts ? MASKED_AMOUNT : formatAmount(summary.totalValue)}
        </div>
        <div className="text-[11px] text-slate-600 dark:text-slate-400">{holdingsSubtext}</div>
      </div>

      <div className="px-4 py-3.5 sm:px-5">
        <div className="text-[11px] font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
          {regionLabel} Invested ({currencyLabel})
        </div>
        <div className="mt-1 font-mono text-lg font-semibold text-slate-800 dark:text-slate-100">
          {hideAmounts ? MASKED_AMOUNT : formatAmount(summary.totalInvested)}
        </div>
        <div className="text-[11px] text-slate-600 dark:text-slate-400">{investedSubtext}</div>
      </div>

      <div className="px-4 py-3.5 sm:px-5">
        <div className="text-[11px] font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
          {regionLabel} Returns ({currencyLabel})
        </div>
        <div
          className={[
            'mt-1 font-mono text-lg font-semibold',
            isSummaryGain
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400',
          ].join(' ')}
        >
          {hideAmounts
            ? formatPct(summary.totalReturnsPct)
            : formatSignedAmount(summary.totalReturns)}
        </div>
        {!hideAmounts && (
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {formatPct(summary.totalReturnsPct)} return
          </div>
        )}
      </div>
    </div>
  );
}
