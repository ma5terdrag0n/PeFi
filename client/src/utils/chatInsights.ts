import type { AggregatedHolding, PortfolioSummary } from '../types';

export type InsightIconKind = 'concentration' | 'laggards' | 'chart' | 'compare' | 'summary';

export interface PortfolioInsightCard {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  prompt: string;
  icon: InsightIconKind;
}

export interface FollowUpPrompt {
  label: string;
  prompt: string;
}

export const FOLLOW_UP_PROMPTS: FollowUpPrompt[] = [
  {
    label: 'Visualize as chart',
    prompt: 'Visualize this breakdown as an interactive chart.',
  },
  {
    label: 'Biggest risks',
    prompt: 'What are the biggest risks or blind spots in my portfolio right now?',
  },
  {
    label: '3 things to review',
    prompt: 'Give me 3 concrete things I should review or watch next.',
  },
];

const DEFAULT_INSIGHTS: PortfolioInsightCard[] = [
  {
    id: 'default-summary',
    badge: 'Portfolio Brief',
    title: 'Summarize overall performance',
    subtitle: 'Top gainers, return drivers & health check',
    prompt: 'Summarize my portfolio performance and top gainers.',
    icon: 'summary',
  },
  {
    id: 'default-chart',
    badge: 'Visual Chart',
    title: 'Equity vs Mutual Fund chart',
    subtitle: 'Generate an interactive allocation chart',
    prompt: 'Show my equity vs mutual fund allocation with a chart.',
    icon: 'chart',
  },
  {
    id: 'default-laggards',
    badge: 'Drag Check',
    title: 'Find negative return holdings',
    subtitle: 'See what is pulling down overall returns',
    prompt: 'Which holdings have negative returns right now?',
    icon: 'laggards',
  },
  {
    id: 'default-risk',
    badge: 'Risk Audit',
    title: 'Check concentration risk',
    subtitle: 'Spot outsized positions across stocks',
    prompt: 'Check for concentration risk across my stocks.',
    icon: 'concentration',
  },
];

/**
 * Generates portfolio-aware curiosity hooks and discovery cards from live holdings
 * without exposing sensitive rupee totals.
 */
export function buildPortfolioInsights(
  holdings: AggregatedHolding[],
  summary: PortfolioSummary | undefined,
  selectedTags?: string[],
  privacyMode = false
): PortfolioInsightCard[] {
  if (!holdings.length || !summary || summary.totalValue <= 0) {
    return DEFAULT_INSIGHTS;
  }

  const cards: PortfolioInsightCard[] = [];

  const topHolding = holdings.reduce((best, item) =>
    item.current > best.current ? item : best
  );
  const topSharePct = (topHolding.current / summary.totalValue) * 100;

  if (topSharePct >= 15) {
    cards.push({
      id: 'concentration',
      badge: 'Concentration',
      title: `${topHolding.symbol} is ${Math.round(topSharePct)}% of value`,
      subtitle: 'Check single-position risk & sizing',
      prompt: `My largest holding ${topHolding.name} (${topHolding.symbol}) is ${topSharePct.toFixed(1)}% of my selected portfolio. Evaluate concentration risk and suggest how to think about balancing it.`,
      icon: 'concentration',
    });
  } else {
    cards.push({
      id: 'summary',
      badge: 'Health Brief',
      title: `Audit all ${holdings.length} holdings`,
      subtitle: 'Key return drivers & overall strength',
      prompt: 'Summarize my portfolio performance, top return drivers, and overall health.',
      icon: 'summary',
    });
  }

  const losers = holdings
    .filter((h) => h.returns < 0)
    .sort((a, b) => a.returns - b.returns);

  if (losers.length > 0) {
    const previewSymbols = losers
      .slice(0, 2)
      .map((h) => h.symbol)
      .join(', ');
    const overflow = losers.length > 2 ? ` +${losers.length - 2} more` : '';
    cards.push({
      id: 'laggards',
      badge: `${losers.length} in red`,
      title: `${losers.length} ${losers.length === 1 ? 'holding is' : 'holdings are'} dragging returns`,
      subtitle: `Inspect ${previewSymbols}${overflow}`,
      prompt:
        'Which holdings currently have negative returns, how much are they dragging my portfolio, and what risks should I watch?',
      icon: 'laggards',
    });
  } else {
    cards.push({
      id: 'winners',
      badge: 'All positive',
      title: `All ${holdings.length} positions are green`,
      subtitle: 'Spot stretched winners & rebalance ideas',
      prompt:
        'All my holdings are currently positive. Rank my top performers, check valuation/concentration risks, and highlight any rebalancing ideas.',
      icon: 'summary',
    });
  }

  const hasStocks = holdings.some((h) => h.assetType === 'STOCK');
  const hasMfs = holdings.some((h) => h.assetType === 'MUTUAL_FUND');
  cards.push({
    id: 'visual-split',
    badge: 'Visual Chart',
    title: hasStocks && hasMfs ? 'Equity vs Mutual Fund split' : 'Top holdings visual breakdown',
    subtitle: 'Generate an interactive chart inside chat',
    prompt:
      hasStocks && hasMfs
        ? 'Show my equity vs mutual fund allocation and top holdings with an interactive chart.'
        : privacyMode
          ? 'Create an interactive chart of my top holdings by portfolio allocation percentage and return percentage.'
          : 'Create an interactive chart of my top holdings by current value and return percentage.',
    icon: 'chart',
  });

  if (selectedTags && selectedTags.length > 1) {
    const tagPreview = selectedTags.slice(0, 2).join(' vs ');
    cards.push({
      id: 'compare-tags',
      badge: `${selectedTags.length} accounts`,
      title: `Compare ${tagPreview}`,
      subtitle: 'Performance & overlapping holdings',
      prompt:
        'Compare performance, asset mix, and any overlapping holdings across my selected account tags with a chart.',
      icon: 'compare',
    });
  } else {
    cards.push({
      id: 'risk-audit',
      badge: 'Deep Audit',
      title: 'Uncover hidden exposure & overlap',
      subtitle: 'Sector tilt & diversification check',
      prompt:
        'Check for sector concentration, stock overlap, and diversification gaps across my portfolio.',
      icon: 'concentration',
    });
  }

  return cards;
}
