import { useMemo, useState } from 'react';
import { BarChart3, Globe, PieChart } from 'lucide-react';
import type { AggregatedHolding, AssetType, FxRateInfo } from '../types';
import {
  computeAssetDistribution,
  computeIndianVsForeignBreakdown,
  computeTagGrowth,
  describePieSlicePath,
  formatCompactINR,
  type AssetDistributionSlice,
  type RegionBreakdownItem,
  type RegionKey,
  type TagGrowthItem,
} from '../utils/charts';
import {
  formatINR,
  formatPct,
  formatSignedINR,
  formatTimestamp,
  MASKED_AMOUNT,
} from '../utils/format';

interface PortfolioChartsProps {
  holdings: AggregatedHolding[];
  indianHoldings?: AggregatedHolding[];
  foreignHoldingsInInr?: AggregatedHolding[];
  foreignHoldingsCount?: number;
  fxRate?: FxRateInfo;
  availableTags: string[];
  selectedTags: string[];
  hideAmounts?: boolean;
}

type TagChartMode = 'growthPct' | 'value';

function buildNiceTicks(minVal: number, maxVal: number, count = 4): number[] {
  const span = maxVal - minVal;
  if (span <= 0) return [0];
  const step = span / count;
  const ticks: number[] = [];
  for (let i = 0; i <= count; i++) {
    ticks.push(minVal + step * i);
  }
  return ticks;
}

function AssetDistributionCard({
  holdings,
  hideAmounts,
}: {
  holdings: AggregatedHolding[];
  hideAmounts: boolean;
}) {
  const [hoveredAsset, setHoveredAsset] = useState<AssetType | null>(null);

  const { totalCurrent, slices } = useMemo(
    () => computeAssetDistribution(holdings),
    [holdings]
  );

  const nonZeroSlices = slices.filter((s) => s.current > 0);
  const activeSlice: AssetDistributionSlice | undefined = slices.find(
    (s) => s.assetType === hoveredAsset
  );

  let cumulativeAngle = 0;
  const renderedSlices = nonZeroSlices.map((slice) => {
    const sweep = totalCurrent > 0 ? (slice.current / totalCurrent) * 360 : 0;
    const startAngle = cumulativeAngle;
    const endAngle = cumulativeAngle + sweep;
    cumulativeAngle = endAngle;
    return { slice, startAngle, endAngle };
  });

  return (
    <section
      aria-label="Mutual funds vs stock distribution"
      className="pefi-card flex flex-col overflow-hidden"
    >
      <div className="pefi-card-header px-5 py-4">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
          <PieChart className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
          <span>Asset Distribution</span>
        </h2>
        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
          Mutual funds vs stocks by current value
        </p>
      </div>

      {totalCurrent <= 0 ? (
        <div className="flex flex-1 items-center justify-center p-5 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
          Select at least one tag with holdings to view distribution.
        </div>
      ) : (
        <div className="flex flex-1 flex-col p-5">
          {/* Hover detail bar */}
          <div className="mb-2 flex min-h-6 flex-wrap items-center gap-2 text-[11px]">
            {activeSlice ? (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <span className="font-semibold">
                  {activeSlice.label}{' '}
                  <span className="font-normal text-slate-500 dark:text-slate-400">
                    ({activeSlice.count})
                  </span>
                </span>
                <span className="font-mono font-medium">
                  {activeSlice.sharePct.toFixed(1)}%
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {hideAmounts ? MASKED_AMOUNT : formatINR(activeSlice.current)}
                </span>
                <span
                  className={[
                    'font-mono font-medium',
                    activeSlice.returns >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400',
                  ].join(' ')}
                >
                  {formatPct(activeSlice.returnsPct)}
                </span>
              </div>
            ) : (
              <span className="text-slate-500 dark:text-slate-400">
                Hover a slice or legend item for value &amp; return details
              </span>
            )}
          </div>

          <div className="flex flex-1 flex-col items-center justify-center gap-3">
            <svg
              viewBox="0 0 160 160"
              className="h-40 w-40 shrink-0 overflow-visible"
              role="img"
              aria-label={`Pie chart showing ${slices[0].label} at ${slices[0].sharePct.toFixed(
                1
              )}% and ${slices[1].label} at ${slices[1].sharePct.toFixed(1)}%`}
            >
              {renderedSlices.map(({ slice, startAngle, endAngle }) => {
                const isHovered = hoveredAsset === slice.assetType;
                const isDimmed = hoveredAsset !== null && !isHovered;
                const radius = isHovered ? 72 : 68;

                if (slice.sharePct >= 99.99) {
                  return (
                    <circle
                      key={slice.assetType}
                      cx={80}
                      cy={80}
                      r={radius}
                      fill={slice.color}
                      opacity={isDimmed ? 0.55 : 1}
                      className="cursor-pointer transition-all duration-150"
                      onMouseEnter={() => setHoveredAsset(slice.assetType)}
                      onMouseLeave={() => setHoveredAsset(null)}
                    />
                  );
                }

                return (
                  <path
                    key={slice.assetType}
                    d={describePieSlicePath(80, 80, radius, startAngle, endAngle)}
                    fill={slice.color}
                    strokeWidth={2}
                    opacity={isDimmed ? 0.55 : 1}
                    className="cursor-pointer stroke-white transition-all duration-150 dark:stroke-slate-900"
                    onMouseEnter={() => setHoveredAsset(slice.assetType)}
                    onMouseLeave={() => setHoveredAsset(null)}
                  />
                );
              })}
            </svg>

            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs">
              {slices.map((slice) => {
                const isHovered = hoveredAsset === slice.assetType;
                const isDimmed = hoveredAsset !== null && !isHovered;
                return (
                  <button
                    key={slice.assetType}
                    type="button"
                    onMouseEnter={() => setHoveredAsset(slice.assetType)}
                    onMouseLeave={() => setHoveredAsset(null)}
                    onFocus={() => setHoveredAsset(slice.assetType)}
                    onBlur={() => setHoveredAsset(null)}
                    className={[
                      'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 transition-all',
                      isHovered
                        ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                      isDimmed ? 'opacity-55' : 'opacity-100',
                    ].join(' ')}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="font-medium">{slice.label}</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {slice.sharePct.toFixed(1)}%
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function TagGrowthChartCard({
  holdings,
  availableTags,
  selectedTags,
  hideAmounts,
}: {
  holdings: AggregatedHolding[];
  availableTags: string[];
  selectedTags: string[];
  hideAmounts: boolean;
}) {
  const [mode, setMode] = useState<TagChartMode>('growthPct');
  const [hoveredTag, setHoveredTag] = useState<string | null>(null);

  const orderedActiveTags = useMemo(() => {
    const selectedSet = new Set(selectedTags);
    return availableTags.filter((tag) => selectedSet.has(tag));
  }, [availableTags, selectedTags]);

  const tagItems = useMemo(
    () => computeTagGrowth(holdings, orderedActiveTags),
    [holdings, orderedActiveTags]
  );

  const hoveredItem: TagGrowthItem | undefined = tagItems.find(
    (item) => item.tag === hoveredTag
  );

  const svgWidth = Math.max(340, tagItems.length * 76);
  const svgHeight = 205;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 22;
  const padBottom = 34;
  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;

  const scale = useMemo(() => {
    if (mode === 'growthPct') {
      const vals = tagItems.map((t) => t.growthPct);
      const rawMax = Math.max(0, ...vals);
      const rawMin = Math.min(0, ...vals);
      if (rawMax === 0 && rawMin === 0) {
        return { yMin: 0, yMax: 10 };
      }
      const span = Math.max(1, rawMax - rawMin);
      const yMax = rawMax > 0 ? rawMax + span * 0.2 : 0;
      const yMin = rawMin < 0 ? rawMin - span * 0.2 : 0;
      return { yMin, yMax };
    }

    const maxAmount = Math.max(
      1,
      ...tagItems.flatMap((t) => [t.invested, t.current])
    );
    return { yMin: 0, yMax: maxAmount * 1.15 };
  }, [mode, tagItems]);

  const ticks = useMemo(
    () => buildNiceTicks(scale.yMin, scale.yMax, 4),
    [scale.yMin, scale.yMax]
  );

  const toY = (value: number) => {
    const span = scale.yMax - scale.yMin || 1;
    return padTop + ((scale.yMax - value) / span) * plotHeight;
  };

  const zeroY = toY(0);
  const slotWidth = tagItems.length > 0 ? plotWidth / tagItems.length : plotWidth;

  return (
    <section
      aria-label="Growth per tag chart"
      className="pefi-card flex flex-1 flex-col overflow-hidden"
    >
      <div className="pefi-card-header flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
            <BarChart3 className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
            <span>Growth per Tag</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            {mode === 'growthPct'
              ? 'Net return percentage across selected tags'
              : 'Invested cost basis vs current value per tag'}
          </p>
        </div>

        <div className="pefi-segment-track text-xs">
          {(
            [
              { id: 'growthPct', label: 'Growth %' },
              { id: 'value', label: 'Invested vs Current' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={[
                'rounded-md px-2.5 py-1 font-medium transition-colors',
                mode === tab.id
                  ? 'pefi-segment-active'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
              ].join(' ')}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {tagItems.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-5 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
          Select at least one tag above to view growth per tag.
        </div>
      ) : (
        <div className="flex flex-1 flex-col p-5">
          {/* Legend / Hover detail bar */}
          <div className="mb-2 flex min-h-6 flex-wrap items-center justify-between gap-2 text-[11px]">
            {hoveredItem ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <span className="font-semibold">{hoveredItem.tag}</span>
                <span
                  className={[
                    'font-mono font-medium',
                    hoveredItem.growthPct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400',
                  ].join(' ')}
                >
                  {formatPct(hoveredItem.growthPct)}
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  Returns:{' '}
                  {hideAmounts ? MASKED_AMOUNT : formatSignedINR(hoveredItem.returns)}
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {hideAmounts
                    ? `${MASKED_AMOUNT} → ${MASKED_AMOUNT}`
                    : `${formatINR(hoveredItem.invested)} → ${formatINR(
                        hoveredItem.current
                      )}`}
                </span>
              </div>
            ) : mode === 'value' ? (
              <div className="flex items-center gap-4 text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-indigo-500" />
                  <span>Invested</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
                  <span>Current (Gain)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" />
                  <span>Current (Loss)</span>
                </span>
              </div>
            ) : (
              <span className="text-slate-500 dark:text-slate-400">
                Hover a tag bar for invested &amp; return details
              </span>
            )}
          </div>

          <div className="pefi-scroll overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="h-52 w-full min-w-[300px]"
              role="img"
              aria-label="Bar chart showing portfolio growth per tag"
            >
              {/* Horizontal gridlines and Y ticks */}
              {ticks.map((tick, idx) => {
                const y = toY(tick);
                const isZero = Math.abs(tick) < 1e-6;
                const label =
                  mode === 'growthPct'
                    ? `${tick > 0 ? '+' : ''}${tick.toFixed(0)}%`
                    : hideAmounts
                      ? '••••'
                      : formatCompactINR(tick);

                return (
                  <g key={idx}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={svgWidth - padRight}
                      y2={y}
                      stroke="currentColor"
                      strokeDasharray={isZero ? undefined : '3 3'}
                      className={
                        isZero
                          ? 'text-slate-400 dark:text-slate-600'
                          : 'text-slate-300/85 dark:text-slate-700/75'
                      }
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
                    >
                      {label}
                    </text>
                  </g>
                );
              })}

              {/* Tag bars */}
              {tagItems.map((item, idx) => {
                const centerX = padLeft + slotWidth * (idx + 0.5);
                const isHovered = hoveredTag === item.tag;
                const isDimmed = hoveredTag !== null && !isHovered;
                const displayTag =
                  item.tag.length > 12 ? `${item.tag.slice(0, 11)}…` : item.tag;

                if (mode === 'growthPct') {
                  const barWidth = Math.min(44, Math.max(18, slotWidth * 0.45));
                  const valY = toY(item.growthPct);
                  const isGain = item.growthPct >= 0;
                  const barY = isGain ? valY : zeroY;
                  const barHeight = Math.max(2, Math.abs(valY - zeroY));
                  const labelY = isGain ? barY - 6 : barY + barHeight + 12;

                  return (
                    <g
                      key={item.tag}
                      className="cursor-pointer transition-opacity duration-150"
                      opacity={isDimmed ? 0.5 : 1}
                      onMouseEnter={() => setHoveredTag(item.tag)}
                      onMouseLeave={() => setHoveredTag(null)}
                    >
                      <rect
                        x={padLeft + slotWidth * idx}
                        y={padTop}
                        width={slotWidth}
                        height={plotHeight}
                        fill="transparent"
                      />
                      <rect
                        x={centerX - barWidth / 2}
                        y={barY}
                        width={barWidth}
                        height={barHeight}
                        rx={4}
                        fill={isGain ? '#10b981' : '#f43f5e'}
                      />
                      <text
                        x={centerX}
                        y={labelY}
                        textAnchor="middle"
                        className={[
                          'font-mono text-[10px] font-semibold',
                          isGain
                            ? 'fill-emerald-600 dark:fill-emerald-400'
                            : 'fill-rose-600 dark:fill-rose-400',
                        ].join(' ')}
                      >
                        {formatPct(item.growthPct)}
                      </text>
                      <text
                        x={centerX}
                        y={svgHeight - 10}
                        textAnchor="middle"
                        className="fill-slate-600 text-[11px] font-medium dark:fill-slate-300"
                      >
                        {displayTag}
                      </text>
                    </g>
                  );
                }

                // Value mode: Invested vs Current paired bars
                const barWidth = Math.min(24, Math.max(10, slotWidth * 0.24));
                const gap = 4;
                const investedY = toY(item.invested);
                const currentY = toY(item.current);
                const baseY = toY(0);
                const investedH = Math.max(2, baseY - investedY);
                const currentH = Math.max(2, baseY - currentY);
                const isGain = item.current >= item.invested;
                const topLabelY = Math.min(investedY, currentY) - 6;

                return (
                  <g
                    key={item.tag}
                    className="cursor-pointer transition-opacity duration-150"
                    opacity={isDimmed ? 0.5 : 1}
                    onMouseEnter={() => setHoveredTag(item.tag)}
                    onMouseLeave={() => setHoveredTag(null)}
                  >
                    <rect
                      x={padLeft + slotWidth * idx}
                      y={padTop}
                      width={slotWidth}
                      height={plotHeight}
                      fill="transparent"
                    />
                    <rect
                      x={centerX - barWidth - gap / 2}
                      y={investedY}
                      width={barWidth}
                      height={investedH}
                      rx={3}
                      fill="#6366f1"
                    />
                    <rect
                      x={centerX + gap / 2}
                      y={currentY}
                      width={barWidth}
                      height={currentH}
                      rx={3}
                      fill={isGain ? '#10b981' : '#f43f5e'}
                    />
                    <text
                      x={centerX}
                      y={topLabelY}
                      textAnchor="middle"
                      className={[
                        'font-mono text-[10px] font-semibold',
                        isGain
                          ? 'fill-emerald-600 dark:fill-emerald-400'
                          : 'fill-rose-600 dark:fill-rose-400',
                      ].join(' ')}
                    >
                      {formatPct(item.growthPct)}
                    </text>
                    <text
                      x={centerX}
                      y={svgHeight - 10}
                      textAnchor="middle"
                      className="fill-slate-600 text-[11px] font-medium dark:fill-slate-300"
                    >
                      {displayTag}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}
    </section>
  );
}

function IndianVsForeignCard({
  indianHoldings,
  foreignHoldingsInInr,
  foreignHoldingsCount,
  fxRate,
  hideAmounts,
}: {
  indianHoldings: AggregatedHolding[];
  foreignHoldingsInInr: AggregatedHolding[];
  foreignHoldingsCount: number;
  fxRate?: FxRateInfo;
  hideAmounts: boolean;
}) {
  const [hoveredRegion, setHoveredRegion] = useState<RegionKey | null>(null);

  const breakdown = useMemo(
    () => computeIndianVsForeignBreakdown(indianHoldings, foreignHoldingsInInr),
    [indianHoldings, foreignHoldingsInInr]
  );

  const hasData = breakdown.totalInvested > 0 || breakdown.totalCurrent > 0;
  const hasUnconvertedForeign = foreignHoldingsCount > 0 && foreignHoldingsInInr.length === 0;
  const hasFxRate = Boolean(fxRate && Number.isFinite(fxRate.usdToInr) && fxRate.usdToInr > 0);
  const hoveredItem: RegionBreakdownItem | undefined = breakdown.regions.find(
    (r) => r.region === hoveredRegion
  );

  const scale = useMemo(() => {
    const rawMax = Math.max(
      1,
      ...breakdown.regions.map((r) => Math.max(r.invested, r.current))
    );
    const rawMin = Math.min(0, ...breakdown.regions.map((r) => r.returns));
    const span = Math.max(1, rawMax - rawMin);
    return {
      yMax: rawMax + span * 0.18,
      yMin: rawMin < 0 ? rawMin - span * 0.22 : 0,
    };
  }, [breakdown.regions]);

  const ticks = useMemo(
    () => buildNiceTicks(scale.yMin, scale.yMax, 4),
    [scale.yMin, scale.yMax]
  );

  const svgWidth = 340;
  const svgHeight = 205;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 22;
  const padBottom = 34;
  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;

  const toY = (value: number) => {
    const span = scale.yMax - scale.yMin || 1;
    return padTop + ((scale.yMax - value) / span) * plotHeight;
  };

  const zeroY = toY(0);
  const slotWidth = plotWidth / breakdown.regions.length;
  const hasAnyLoss = breakdown.regions.some((r) => r.returns < 0);

  return (
    <section
      aria-label="Indian vs foreign investments chart"
      className="pefi-card flex flex-col overflow-hidden"
    >
      <div className="pefi-card-header px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
            <Globe className="h-4 w-4 text-sky-500 dark:text-sky-400" />
            <span>Indian vs Foreign</span>
          </h2>
          {hasFxRate && fxRate && (
            <span
              title={`Source: ${fxRate.source} • Cached ${formatTimestamp(fxRate.fetchedAt)}${
                fxRate.isStale ? ' (stale cache)' : ''
              }`}
              className={[
                'rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ring-1',
                fxRate.isStale
                  ? 'bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:text-amber-300'
                  : 'bg-white text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-600',
              ].join(' ')}
            >
              1 USD = ₹{fxRate.usdToInr.toFixed(2)}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
          Invested split &amp; returns on invested capital
        </p>
      </div>

      {hasUnconvertedForeign && (
        <div className="border-b border-amber-500/30 bg-amber-50 px-4 py-2 text-[11px] text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          FX rate unavailable — showing domestic holdings only.
        </div>
      )}

      {!hasData ? (
        <div className="flex flex-1 items-center justify-center p-5 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
          Select at least one tag with holdings to compare Indian vs foreign investments.
        </div>
      ) : (
        <div className="flex flex-1 flex-col p-5">
          {/* Hover detail / compact legend bar */}
          <div className="mb-2 flex min-h-6 flex-wrap items-center gap-2 text-[11px]">
            {hoveredItem ? (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <span className="font-semibold">
                  {hoveredItem.label} ({hoveredItem.investedSharePct.toFixed(1)}%)
                </span>
                <span className="font-mono text-slate-600 dark:text-slate-300">
                  {hideAmounts ? MASKED_AMOUNT : formatINR(hoveredItem.invested)}
                </span>
                <span
                  className={[
                    'font-mono font-medium',
                    hoveredItem.returns >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400',
                  ].join(' ')}
                >
                  {hideAmounts
                    ? formatPct(hoveredItem.returnsPct)
                    : `${formatSignedINR(hoveredItem.returns)} (${formatPct(
                        hoveredItem.returnsPct
                      )})`}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-3.5 text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-indigo-500" />
                  <span>Invested</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
                  <span>Gain</span>
                </span>
                {hasAnyLoss && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" />
                    <span>Loss</span>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="pefi-scroll overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="h-44 w-full min-w-[260px]"
              role="img"
              aria-label="Stacked bar chart of Indian vs foreign invested amounts and returns"
            >
              {ticks.map((tick, idx) => {
                const y = toY(tick);
                const isZero = Math.abs(tick) < 1e-6;
                return (
                  <g key={idx}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={svgWidth - padRight}
                      y2={y}
                      stroke="currentColor"
                      strokeDasharray={isZero ? undefined : '3 3'}
                      className={
                        isZero
                          ? 'text-slate-400 dark:text-slate-600'
                          : 'text-slate-300/85 dark:text-slate-700/75'
                      }
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
                    >
                      {hideAmounts ? '••••' : formatCompactINR(tick)}
                    </text>
                  </g>
                );
              })}

              {breakdown.regions.map((item, idx) => {
                const centerX = padLeft + slotWidth * (idx + 0.5);
                const isHovered = hoveredRegion === item.region;
                const isDimmed = hoveredRegion !== null && !isHovered;
                const barWidth = 44;
                const isGain = item.returns >= 0;

                const investedY = toY(item.invested);
                const investedH = item.invested > 0 ? Math.max(2, zeroY - investedY) : 0;

                let retBarY = zeroY;
                let retBarH = 0;
                if (item.returns > 0) {
                  const currentY = toY(item.current);
                  retBarY = currentY;
                  retBarH = Math.max(2, investedY - currentY);
                } else if (item.returns < 0) {
                  const lossY = toY(item.returns);
                  retBarY = zeroY;
                  retBarH = Math.max(2, lossY - zeroY);
                }

                const labelY =
                  item.returns >= 0
                    ? Math.max(12, (item.returns > 0 ? retBarY : investedY) - 6)
                    : Math.min(svgHeight - 24, retBarY + retBarH + 12);

                return (
                  <g
                    key={item.region}
                    className="cursor-pointer transition-opacity duration-150"
                    opacity={isDimmed ? 0.5 : 1}
                    onMouseEnter={() => setHoveredRegion(item.region)}
                    onMouseLeave={() => setHoveredRegion(null)}
                  >
                    <rect
                      x={padLeft + slotWidth * idx}
                      y={padTop}
                      width={slotWidth}
                      height={plotHeight}
                      fill="transparent"
                    />
                    {/* Base: Invested Capital */}
                    {investedH > 0 && (
                      <rect
                        x={centerX - barWidth / 2}
                        y={investedY}
                        width={barWidth}
                        height={investedH}
                        rx={3}
                        fill="#6366f1"
                      />
                    )}
                    {/* Cap: Returns on Invested Capital */}
                    {retBarH > 0 && (
                      <rect
                        x={centerX - barWidth / 2}
                        y={retBarY}
                        width={barWidth}
                        height={retBarH}
                        rx={3}
                        fill={isGain ? '#10b981' : '#f43f5e'}
                      />
                    )}
                    {/* Empty placeholder bar if 0 */}
                    {investedH === 0 && retBarH === 0 && (
                      <rect
                        x={centerX - barWidth / 2}
                        y={zeroY - 2}
                        width={barWidth}
                        height={2}
                        rx={1}
                        className="fill-slate-300 dark:fill-slate-700"
                      />
                    )}
                    <text
                      x={centerX}
                      y={labelY}
                      textAnchor="middle"
                      className={[
                        'font-mono text-[10px] font-semibold',
                        item.invested === 0 && item.current === 0
                          ? 'fill-slate-400 dark:fill-slate-500'
                          : isGain
                            ? 'fill-emerald-600 dark:fill-emerald-400'
                            : 'fill-rose-600 dark:fill-rose-400',
                      ].join(' ')}
                    >
                      {item.invested === 0 && item.current === 0
                        ? '—'
                        : formatPct(item.returnsPct)}
                    </text>
                    <text
                      x={centerX}
                      y={svgHeight - 10}
                      textAnchor="middle"
                      className="fill-slate-600 text-[11px] font-medium dark:fill-slate-300"
                    >
                      {item.label} • {item.investedSharePct.toFixed(0)}%
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Crisp 2-item footer summary */}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs">
            {breakdown.regions.map((item) => {
              const isHovered = hoveredRegion === item.region;
              const isDimmed = hoveredRegion !== null && !isHovered;
              const isGain = item.returns >= 0;
              return (
                <button
                  key={item.region}
                  type="button"
                  onMouseEnter={() => setHoveredRegion(item.region)}
                  onMouseLeave={() => setHoveredRegion(null)}
                  onFocus={() => setHoveredRegion(item.region)}
                  onBlur={() => setHoveredRegion(null)}
                  className={[
                    'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 transition-all',
                    isHovered
                      ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                    isDimmed ? 'opacity-55' : 'opacity-100',
                  ].join(' ')}
                >
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {item.label}
                  </span>
                  <span className="font-mono text-slate-500 dark:text-slate-400">
                    {hideAmounts ? MASKED_AMOUNT : formatCompactINR(item.invested)}
                  </span>
                  <span
                    className={[
                      'font-mono font-semibold',
                      item.invested === 0 && item.current === 0
                        ? 'text-slate-400 dark:text-slate-500'
                        : isGain
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400',
                    ].join(' ')}
                  >
                    {item.invested === 0 && item.current === 0
                      ? '0%'
                      : hideAmounts
                        ? formatPct(item.returnsPct)
                        : formatSignedINR(item.returns)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

export function PortfolioCharts({
  holdings,
  indianHoldings,
  foreignHoldingsInInr = [],
  foreignHoldingsCount = 0,
  fxRate,
  availableTags,
  selectedTags,
  hideAmounts = false,
}: PortfolioChartsProps) {
  const resolvedIndianHoldings = indianHoldings ?? holdings;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3">
      <AssetDistributionCard holdings={holdings} hideAmounts={hideAmounts} />
      <IndianVsForeignCard
        indianHoldings={resolvedIndianHoldings}
        foreignHoldingsInInr={foreignHoldingsInInr}
        foreignHoldingsCount={foreignHoldingsCount}
        fxRate={fxRate}
        hideAmounts={hideAmounts}
      />
      <div className="flex flex-col lg:col-span-2 xl:col-span-1">
        <TagGrowthChartCard
          holdings={holdings}
          availableTags={availableTags}
          selectedTags={selectedTags}
          hideAmounts={hideAmounts}
        />
      </div>
    </div>
  );
}
