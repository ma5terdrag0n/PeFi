import { useEffect, useState, type KeyboardEvent } from 'react';
import { Globe, Landmark } from 'lucide-react';
import type {
  AggregatedHolding,
  BrokerSyncStatus,
  FxRateInfo,
  PortfolioSummary,
} from '../types';
import { ForeignHoldingsSection } from './ForeignHoldingsSection';
import { HoldingsTable } from './HoldingsTable';

type HoldingsTabId = 'indian' | 'foreign';

const HOLDINGS_TAB_STORAGE_KEY = 'pefi-holdings-tab';

function getInitialTab(): HoldingsTabId {
  if (typeof window === 'undefined') return 'indian';
  try {
    return window.localStorage.getItem(HOLDINGS_TAB_STORAGE_KEY) === 'foreign'
      ? 'foreign'
      : 'indian';
  } catch {
    return 'indian';
  }
}

interface HoldingsTabbedSectionProps {
  indianHoldings: AggregatedHolding[];
  indianSummary: PortfolioSummary;
  foreignHoldings: AggregatedHolding[];
  foreignSummary: PortfolioSummary;
  showForeignTab: boolean;
  fxRate?: FxRateInfo;
  brokerStatuses?: BrokerSyncStatus[];
  hideAmounts?: boolean;
}

/**
 * Displays Indian and Foreign holdings in a single browser-tabbed card
 * to avoid long vertical scrolling across separate tables.
 */
export function HoldingsTabbedSection({
  indianHoldings,
  indianSummary,
  foreignHoldings,
  foreignSummary,
  showForeignTab,
  fxRate,
  brokerStatuses = [],
  hideAmounts = false,
}: HoldingsTabbedSectionProps) {
  const [activeTab, setActiveTab] = useState<HoldingsTabId>(getInitialTab);

  useEffect(() => {
    try {
      window.localStorage.setItem(HOLDINGS_TAB_STORAGE_KEY, activeTab);
    } catch {
      // Ignore storage errors
    }
  }, [activeTab]);

  const resolvedTab: HoldingsTabId = showForeignTab ? activeTab : 'indian';

  if (!showForeignTab) {
    return (
      <HoldingsTable
        holdings={indianHoldings}
        summary={indianSummary}
        brokerStatuses={brokerStatuses}
        hideAmounts={hideAmounts}
      />
    );
  }

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab((prev) => (prev === 'indian' ? 'foreign' : 'indian'));
    }
  }

  const tabs: ReadonlyArray<{
    id: HoldingsTabId;
    label: string;
    count: number;
    accentClass: string;
    icon: typeof Landmark;
  }> = [
    {
      id: 'indian',
      label: 'Indian',
      count: indianHoldings.length,
      accentClass: 'border-t-emerald-500 dark:border-t-emerald-400',
      icon: Landmark,
    },
    {
      id: 'foreign',
      label: 'Foreign',
      count: foreignHoldings.length,
      accentClass: 'border-t-sky-500 dark:border-t-sky-400',
      icon: Globe,
    },
  ];

  return (
    <section aria-label="Investments" className="pefi-card flex flex-col overflow-hidden">
      {/* Browser-style tab strip */}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-slate-200 bg-slate-100/90 px-4 pt-2.5 sm:px-5 dark:border-slate-700/80 dark:bg-slate-950/75">
        <h2 className="pb-2 text-base font-semibold text-slate-900 dark:text-white">
          Investments
        </h2>
        <div
          role="tablist"
          aria-label="Investment market tabs"
          className="flex flex-wrap items-end gap-1.5"
        >
          {tabs.map((tab) => {
          const isActive = resolvedTab === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              id={`holdings-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`holdings-panel-${tab.id}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={handleTabKeyDown}
              className={[
                'relative inline-flex shrink-0 items-center gap-2 rounded-t-xl px-4 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
                isActive
                  ? `-mb-px border border-b-0 border-slate-200 border-t-2 ${tab.accentClass} bg-white py-2.5 font-semibold text-slate-900 dark:border-slate-700/80 dark:bg-slate-900 dark:text-white`
                  : 'border border-transparent py-2 font-medium text-slate-600 hover:bg-slate-200/75 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200',
              ].join(' ')}
            >
              <Icon
                className={[
                  'h-3.5 w-3.5 shrink-0',
                  isActive
                    ? tab.id === 'indian'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-sky-600 dark:text-sky-400'
                    : 'opacity-70',
                ].join(' ')}
              />
              <span>{tab.label}</span>
              <span
                className={[
                  'rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none',
                  isActive
                    ? 'bg-slate-100 text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700'
                    : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800/80 dark:text-slate-400',
                ].join(' ')}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
        </div>
      </div>

      {/* Active tab panel */}
      <div
        id={`holdings-panel-${resolvedTab}`}
        role="tabpanel"
        aria-labelledby={`holdings-tab-${resolvedTab}`}
      >
        {resolvedTab === 'indian' ? (
          <HoldingsTable
            holdings={indianHoldings}
            summary={indianSummary}
            brokerStatuses={brokerStatuses}
            hideAmounts={hideAmounts}
            embedded
          />
        ) : (
          <ForeignHoldingsSection
            holdings={foreignHoldings}
            summary={foreignSummary}
            fxRate={fxRate}
            brokerStatuses={brokerStatuses}
            hideAmounts={hideAmounts}
            embedded
          />
        )}
      </div>
    </section>
  );
}
