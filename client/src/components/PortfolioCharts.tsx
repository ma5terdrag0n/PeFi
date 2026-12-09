import { useMemo, useState } from 'react';
import { BarChart3, PieChart } from 'lucide-react';
import type { AggregatedHolding, AssetType } from '../types';
import {
  computeAssetDistribution,
  computeTagGrowth,
  describePieSlicePath,
  formatCompactINR,
  type AssetDistributionSlice,
  type TagGrowthItem,
} from '../utils/charts';
import { formatINR, formatPct, formatSignedINR, MASKED_AMOUNT } from '../utils/format';

interface PortfolioChartsProps {
  holdings: AggregatedHolding[];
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
      className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800/80 dark:bg-slate-900/60 dark:shadow-none"
    >
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
          <PieChart className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
          <span>Asset Distribution</span>
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Mutual funds vs stocks by current value
        </p>
      </div>

      {totalCurrent <= 0 ? (
        <div className="flex flex-1 items-center justify-center py-12 text-center text-xs text-slate-500 dark:text-slate-400">
          Select at least one tag with holdings to view distribution.
        </div>
      ) : (
        <div className="mt-3 flex flex-1 flex-col">
          {/* Hover detail bar */}
          <div className="mb-2 flex min-h-6 flex-wrap items-center gap-2 text-[11px]">
            {activeSlice ? (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg bg-slate-100 px-2.5 py-1 text-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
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
              <span className="text-slate-400 dark:text-slate-500">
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

  const svgWidth = Math.max(400, tagItems.length * 88);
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
      className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800/80 dark:bg-slate-900/60 dark:shadow-none"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
            <BarChart3 className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
            <span>Growth per Tag</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {mode === 'growthPct'
              ? 'Net return percentage across selected tags'
              : 'Invested cost basis vs current value per tag'}
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950/70">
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
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white dark:shadow-none'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200',
              ].join(' ')}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {tagItems.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-12 text-center text-xs text-slate-500 dark:text-slate-400">
          Select at least one tag above to view growth per tag.
        </div>
      ) : (
        <div className="mt-3 flex flex-1 flex-col">
          {/* Legend / Hover detail bar */}
          <div className="mb-2 flex min-h-6 flex-wrap items-center justify-between gap-2 text-[11px]">
            {hoveredItem ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-slate-100 px-2.5 py-1 text-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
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
              <div className="flex items-center gap-4 text-slate-500 dark:text-slate-400">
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
              <span className="text-slate-400 dark:text-slate-500">
                Hover a tag bar for invested &amp; return details
              </span>
            )}
          </div>

          <div className="pefi-scroll overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="h-52 w-full min-w-[360px]"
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
                          ? 'text-slate-300 dark:text-slate-700'
                          : 'text-slate-200/80 dark:text-slate-800/80'
                      }
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-400 font-mono text-[10px] dark:fill-slate-500"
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

export function PortfolioCharts({
  holdings,
  availableTags,
  selectedTags,
  hideAmounts = false,
}: PortfolioChartsProps) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <AssetDistributionCard holdings={holdings} hideAmounts={hideAmounts} />
      <TagGrowthChartCard
        holdings={holdings}
        availableTags={availableTags}
        selectedTags={selectedTags}
        hideAmounts={hideAmounts}
      />
    </div>
  );
}
