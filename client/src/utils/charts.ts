import type { AggregatedHolding, AssetType } from '../types';

export interface AssetDistributionSlice {
  assetType: AssetType;
  label: string;
  count: number;
  invested: number;
  current: number;
  returns: number;
  returnsPct: number;
  sharePct: number;
  color: string;
}

export interface AssetDistributionResult {
  totalCurrent: number;
  totalInvested: number;
  slices: AssetDistributionSlice[];
}

export interface TagGrowthItem {
  tag: string;
  invested: number;
  current: number;
  returns: number;
  growthPct: number;
}

export function computeAssetDistribution(
  holdings: AggregatedHolding[]
): AssetDistributionResult {
  const buckets: Record<
    AssetType,
    { count: number; invested: number; current: number }
  > = {
    MUTUAL_FUND: { count: 0, invested: 0, current: 0 },
    STOCK: { count: 0, invested: 0, current: 0 },
  };

  for (const holding of holdings) {
    const bucket = buckets[holding.assetType];
    bucket.count += 1;
    bucket.invested += holding.invested;
    bucket.current += holding.current;
  }

  const totalCurrent = buckets.MUTUAL_FUND.current + buckets.STOCK.current;
  const totalInvested = buckets.MUTUAL_FUND.invested + buckets.STOCK.invested;

  const specs: Array<{ assetType: AssetType; label: string; color: string }> = [
    { assetType: 'MUTUAL_FUND', label: 'Mutual Funds', color: '#10b981' },
    { assetType: 'STOCK', label: 'Stocks', color: '#6366f1' },
  ];

  const slices: AssetDistributionSlice[] = specs.map(({ assetType, label, color }) => {
    const { count, invested, current } = buckets[assetType];
    const returns = current - invested;
    const returnsPct = invested > 0 ? (returns / invested) * 100 : 0;
    const sharePct = totalCurrent > 0 ? (current / totalCurrent) * 100 : 0;

    return {
      assetType,
      label,
      count,
      invested,
      current,
      returns,
      returnsPct,
      sharePct,
      color,
    };
  });

  return {
    totalCurrent,
    totalInvested,
    slices,
  };
}

export function computeTagGrowth(
  holdings: AggregatedHolding[],
  orderedTags: string[]
): TagGrowthItem[] {
  const map = new Map<string, { invested: number; current: number }>();

  for (const tag of orderedTags) {
    map.set(tag, { invested: 0, current: 0 });
  }

  for (const holding of holdings) {
    for (const item of holding.breakdown) {
      let entry = map.get(item.tag);
      if (!entry) {
        entry = { invested: 0, current: 0 };
        map.set(item.tag, entry);
      }
      entry.invested += item.invested;
      entry.current += item.current;
    }
  }

  return Array.from(map.entries()).map(([tag, totals]) => {
    const returns = totals.current - totals.invested;
    const growthPct = totals.invested > 0 ? (returns / totals.invested) * 100 : 0;
    return {
      tag,
      invested: totals.invested,
      current: totals.current,
      returns,
      growthPct,
    };
  });
}

/** Builds an SVG pie-wedge path starting at 12 o'clock and sweeping clockwise. */
export function describePieSlicePath(
  cx: number,
  cy: number,
  radius: number,
  startAngleDeg: number,
  endAngleDeg: number
): string {
  const startRad = ((startAngleDeg - 90) * Math.PI) / 180;
  const endRad = ((endAngleDeg - 90) * Math.PI) / 180;
  const x1 = cx + radius * Math.cos(startRad);
  const y1 = cy + radius * Math.sin(startRad);
  const x2 = cx + radius * Math.cos(endRad);
  const y2 = cy + radius * Math.sin(endRad);
  const largeArcFlag = endAngleDeg - startAngleDeg > 180 ? 1 : 0;

  return `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${x2} ${y2} Z`;
}

export function formatCompactINR(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';

  if (abs >= 1_00_00_000) {
    return `${sign}₹${(abs / 1_00_00_000).toFixed(1)}Cr`;
  }
  if (abs >= 1_00_000) {
    return `${sign}₹${(abs / 1_00_000).toFixed(1)}L`;
  }
  if (abs >= 1_000) {
    return `${sign}₹${(abs / 1_000).toFixed(0)}K`;
  }
  return `${sign}₹${Math.round(abs)}`;
}
