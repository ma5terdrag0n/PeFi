import { useMemo, useState } from 'react';
import { BarChart3, PieChart as PieChartIcon, TrendingUp } from 'lucide-react';
import {
  CHAT_CHART_PALETTE,
  formatChartValue,
  type NormalizedChatChart,
} from '../utils/chatChart';
import { describePieSlicePath } from '../utils/charts';

interface ChatChartBlockProps {
  chart: NormalizedChatChart;
}

function buildTicks(minVal: number, maxVal: number, count = 4): number[] {
  const span = maxVal - minVal;
  if (span <= 0) return [0];
  const step = span / count;
  const ticks: number[] = [];
  for (let i = 0; i <= count; i++) {
    ticks.push(minVal + step * i);
  }
  return ticks;
}

function truncateLabel(label: string, maxLen = 12): string {
  return label.length > maxLen ? `${label.slice(0, maxLen - 1)}…` : label;
}

function PieOrDonutChart({ chart }: { chart: NormalizedChatChart }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const values = chart.series[0]?.data ?? [];
  const total = useMemo(() => values.reduce((sum, v) => sum + Math.max(0, v), 0), [values]);
  const isDonut = chart.type === 'donut';

  const slices = useMemo(() => {
    let angle = 0;
    return chart.categories.map((label, idx) => {
      const value = Math.max(0, values[idx] ?? 0);
      const sharePct = total > 0 ? (value / total) * 100 : 0;
      const sweep = total > 0 ? (value / total) * 360 : 0;
      const startAngle = angle;
      const endAngle = angle + sweep;
      angle = endAngle;
      const color =
        chart.pointColors?.[idx] ?? CHAT_CHART_PALETTE[idx % CHAT_CHART_PALETTE.length];
      return { idx, label, value, sharePct, startAngle, endAngle, color };
    });
  }, [chart.categories, chart.pointColors, total, values]);

  const activeSlice = hoveredIdx !== null ? slices[hoveredIdx] : undefined;

  return (
    <div className="space-y-2.5">
      <div className="flex min-h-5 items-center text-[11px]">
        {activeSlice ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: activeSlice.color }}
            />
            <span className="font-semibold">{activeSlice.label}</span>
            <span className="font-mono font-medium">
              {formatChartValue(activeSlice.value, chart.valueType)}
            </span>
            <span className="font-mono text-slate-500 dark:text-slate-400">
              ({activeSlice.sharePct.toFixed(1)}%)
            </span>
          </div>
        ) : (
          <span className="text-[10px] text-slate-400 dark:text-slate-500">
            Hover a slice or legend item for details
          </span>
        )}
      </div>

      <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center">
        <div className="relative flex shrink-0 items-center justify-center">
          <svg
            viewBox="0 0 140 140"
            className="h-32 w-32 overflow-visible"
            role="img"
            aria-label={chart.title || 'Distribution chart'}
          >
            {slices
              .filter((s) => s.value > 0)
              .map((slice) => {
                const isHovered = hoveredIdx === slice.idx;
                const isDimmed = hoveredIdx !== null && !isHovered;
                const radius = isHovered ? 62 : 58;

                if (slice.sharePct >= 99.99) {
                  return (
                    <circle
                      key={slice.idx}
                      cx={70}
                      cy={70}
                      r={radius}
                      fill={slice.color}
                      opacity={isDimmed ? 0.5 : 1}
                      className="cursor-pointer transition-all duration-150"
                      onMouseEnter={() => setHoveredIdx(slice.idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                    />
                  );
                }

                return (
                  <path
                    key={slice.idx}
                    d={describePieSlicePath(70, 70, radius, slice.startAngle, slice.endAngle)}
                    fill={slice.color}
                    strokeWidth={1.5}
                    opacity={isDimmed ? 0.5 : 1}
                    className="cursor-pointer stroke-white transition-all duration-150 dark:stroke-slate-900"
                    onMouseEnter={() => setHoveredIdx(slice.idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  />
                );
              })}

            {isDonut && (
              <>
                <circle
                  cx={70}
                  cy={70}
                  r={35}
                  className="fill-white dark:fill-slate-900"
                />
                <text
                  x={70}
                  y={67}
                  textAnchor="middle"
                  className="fill-slate-400 text-[8px] font-medium uppercase tracking-wider dark:fill-slate-500"
                >
                  {activeSlice ? truncateLabel(activeSlice.label, 10) : 'Total'}
                </text>
                <text
                  x={70}
                  y={79}
                  textAnchor="middle"
                  className="fill-slate-800 font-mono text-[10px] font-semibold dark:fill-slate-100"
                >
                  {activeSlice
                    ? `${activeSlice.sharePct.toFixed(1)}%`
                    : formatChartValue(total, chart.valueType, true)}
                </text>
              </>
            )}
          </svg>
        </div>

        <div className="grid w-full min-w-0 flex-1 grid-cols-1 gap-1 text-[11px]">
          {slices.map((slice) => {
            const isHovered = hoveredIdx === slice.idx;
            const isDimmed = hoveredIdx !== null && !isHovered;
            return (
              <button
                key={slice.idx}
                type="button"
                onMouseEnter={() => setHoveredIdx(slice.idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onFocus={() => setHoveredIdx(slice.idx)}
                onBlur={() => setHoveredIdx(null)}
                className={[
                  'flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-0.5 text-left transition-all',
                  isHovered
                    ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                  isDimmed ? 'opacity-55' : 'opacity-100',
                ].join(' ')}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="truncate font-medium">{slice.label}</span>
                </span>
                <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-800 dark:text-slate-100">
                  {slice.sharePct.toFixed(1)}%
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function HorizontalBarChart({ chart }: { chart: NormalizedChatChart }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const isMultiSeries = chart.series.length > 1;

  const allValues = chart.series.flatMap((s) => s.data);
  const hasNegative = allValues.some((v) => v < 0);
  const maxAbs = Math.max(1e-6, ...allValues.map((v) => Math.abs(v)));

  return (
    <div className="space-y-2">
      {isMultiSeries && (
        <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-500 dark:text-slate-400">
          {chart.series.map((s) => (
            <span key={s.name} className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: s.color }} />
              <span>{s.name}</span>
            </span>
          ))}
        </div>
      )}

      <div className="space-y-2">
        {chart.categories.map((label, idx) => {
          const isHovered = hoveredIdx === idx;
          const isDimmed = hoveredIdx !== null && !isHovered;

          return (
            <div
              key={`${label}-${idx}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={[
                'rounded-lg px-1.5 py-1 transition-all',
                isHovered ? 'bg-slate-100/80 dark:bg-slate-800/60' : '',
                isDimmed ? 'opacity-60' : 'opacity-100',
              ].join(' ')}
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                  {label}
                </span>
                {!isMultiSeries && (
                  <span
                    className={[
                      'shrink-0 font-mono text-[10px] font-semibold',
                      (chart.series[0].data[idx] ?? 0) < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-800 dark:text-slate-100',
                    ].join(' ')}
                  >
                    {formatChartValue(
                      chart.series[0].data[idx] ?? 0,
                      chart.valueType,
                      false
                    )}
                  </span>
                )}
              </div>

              <div className="space-y-1">
                {chart.series.map((s, sIdx) => {
                  const val = s.data[idx] ?? 0;
                  const pct = Math.max(3, (Math.abs(val) / maxAbs) * 100);
                  const barColor =
                    !isMultiSeries && hasNegative
                      ? val >= 0
                        ? '#10b981'
                        : '#f43f5e'
                      : !isMultiSeries
                        ? chart.pointColors?.[idx] ?? s.color
                        : s.color;

                  return (
                    <div key={`${s.name}-${sIdx}`} className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full transition-all duration-200"
                          style={{
                            width: `${Math.min(100, pct)}%`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>
                      {isMultiSeries && (
                        <span className="w-16 shrink-0 text-right font-mono text-[10px] text-slate-600 dark:text-slate-300">
                          {formatChartValue(val, chart.valueType, true)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function VerticalBarChart({ chart }: { chart: NormalizedChatChart }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const isMultiSeries = chart.series.length > 1;

  const allValues = chart.series.flatMap((s) => s.data);
  const hasNegative = allValues.some((v) => v < 0);

  const scale = useMemo(() => {
    const rawMax = Math.max(0, ...allValues);
    const rawMin = Math.min(0, ...allValues);
    if (rawMax === 0 && rawMin === 0) return { yMin: 0, yMax: 10 };
    const span = Math.max(1e-6, rawMax - rawMin);
    return {
      yMax: rawMax > 0 ? rawMax + span * 0.18 : 0,
      yMin: rawMin < 0 ? rawMin - span * 0.18 : 0,
    };
  }, [allValues]);

  const ticks = useMemo(() => buildTicks(scale.yMin, scale.yMax, 3), [scale.yMin, scale.yMax]);

  const svgWidth = Math.max(290, chart.categories.length * (isMultiSeries ? 62 : 48));
  const svgHeight = 165;
  const padLeft = 46;
  const padRight = 10;
  const padTop = 14;
  const padBottom = 28;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const toY = (val: number) => {
    const span = scale.yMax - scale.yMin || 1;
    return padTop + ((scale.yMax - val) / span) * plotH;
  };

  const zeroY = toY(0);
  const slotWidth = plotW / Math.max(1, chart.categories.length);

  return (
    <div className="space-y-2">
      <div className="flex min-h-5 flex-wrap items-center justify-between gap-2 text-[11px]">
        {hoveredIdx !== null ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
            <span className="font-semibold">{chart.categories[hoveredIdx]}</span>
            {chart.series.map((s) => (
              <span key={s.name} className="font-mono text-[10px]">
                {isMultiSeries ? `${s.name}: ` : ''}
                {formatChartValue(s.data[hoveredIdx] ?? 0, chart.valueType)}
              </span>
            ))}
          </div>
        ) : isMultiSeries ? (
          <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-500 dark:text-slate-400">
            {chart.series.map((s) => (
              <span key={s.name} className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: s.color }} />
                <span>{s.name}</span>
              </span>
            ))}
          </div>
        ) : (
          <span className="text-[10px] text-slate-400 dark:text-slate-500">
            Hover bars for exact values
          </span>
        )}
      </div>

      <div className="pefi-scroll overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="h-40 w-full min-w-[270px]"
          role="img"
          aria-label={chart.title || 'Bar chart'}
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
                      ? 'text-slate-300 dark:text-slate-700'
                      : 'text-slate-200/80 dark:text-slate-800/80'
                  }
                />
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-400 font-mono text-[9px] dark:fill-slate-500"
                >
                  {formatChartValue(tick, chart.valueType, true)}
                </text>
              </g>
            );
          })}

          {chart.categories.map((cat, idx) => {
            const centerX = padLeft + slotWidth * (idx + 0.5);
            const isHovered = hoveredIdx === idx;
            const isDimmed = hoveredIdx !== null && !isHovered;
            const seriesCount = chart.series.length;
            const gap = seriesCount > 1 ? 3 : 0;
            const maxGroupW = Math.min(40, slotWidth * 0.68);
            const barW = Math.max(6, (maxGroupW - gap * (seriesCount - 1)) / seriesCount);
            const groupW = barW * seriesCount + gap * (seriesCount - 1);
            const startX = centerX - groupW / 2;

            return (
              <g
                key={`${cat}-${idx}`}
                className="cursor-pointer transition-opacity duration-150"
                opacity={isDimmed ? 0.5 : 1}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <rect
                  x={padLeft + slotWidth * idx}
                  y={padTop}
                  width={slotWidth}
                  height={plotH}
                  fill="transparent"
                />
                {chart.series.map((s, sIdx) => {
                  const val = s.data[idx] ?? 0;
                  const valY = toY(val);
                  const barY = val >= 0 ? valY : zeroY;
                  const barH = Math.max(2, Math.abs(valY - zeroY));
                  const fill =
                    !isMultiSeries && hasNegative
                      ? val >= 0
                        ? '#10b981'
                        : '#f43f5e'
                      : !isMultiSeries
                        ? chart.pointColors?.[idx] ?? s.color
                        : s.color;

                  return (
                    <rect
                      key={`${s.name}-${sIdx}`}
                      x={startX + sIdx * (barW + gap)}
                      y={barY}
                      width={barW}
                      height={barH}
                      rx={3}
                      fill={fill}
                    />
                  );
                })}
                <text
                  x={centerX}
                  y={svgHeight - 8}
                  textAnchor="middle"
                  className="fill-slate-600 text-[9px] font-medium dark:fill-slate-300"
                >
                  {truncateLabel(cat, 10)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function LineChart({ chart }: { chart: NormalizedChatChart }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const isMultiSeries = chart.series.length > 1;
  const allValues = chart.series.flatMap((s) => s.data);

  const scale = useMemo(() => {
    const rawMax = Math.max(...allValues);
    const rawMin = Math.min(...allValues);
    if (rawMax === rawMin) {
      const pad = Math.max(1, Math.abs(rawMax) * 0.2);
      return { yMin: rawMin - pad, yMax: rawMax + pad };
    }
    const span = rawMax - rawMin;
    return {
      yMax: rawMax + span * 0.15,
      yMin: rawMin > 0 && rawMin - span * 0.15 < 0 ? 0 : rawMin - span * 0.15,
    };
  }, [allValues]);

  const ticks = useMemo(() => buildTicks(scale.yMin, scale.yMax, 3), [scale.yMin, scale.yMax]);

  const svgWidth = Math.max(290, chart.categories.length * 46);
  const svgHeight = 165;
  const padLeft = 46;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 28;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const toX = (idx: number) => {
    if (chart.categories.length <= 1) return padLeft + plotW / 2;
    return padLeft + (idx / (chart.categories.length - 1)) * plotW;
  };

  const toY = (val: number) => {
    const span = scale.yMax - scale.yMin || 1;
    return padTop + ((scale.yMax - val) / span) * plotH;
  };

  return (
    <div className="space-y-2">
      <div className="flex min-h-5 flex-wrap items-center justify-between gap-2 text-[11px]">
        {hoveredIdx !== null ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
            <span className="font-semibold">{chart.categories[hoveredIdx]}</span>
            {chart.series.map((s) => (
              <span key={s.name} className="font-mono text-[10px]">
                {isMultiSeries ? `${s.name}: ` : ''}
                {formatChartValue(s.data[hoveredIdx] ?? 0, chart.valueType)}
              </span>
            ))}
          </div>
        ) : isMultiSeries ? (
          <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-500 dark:text-slate-400">
            {chart.series.map((s) => (
              <span key={s.name} className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                <span>{s.name}</span>
              </span>
            ))}
          </div>
        ) : (
          <span className="text-[10px] text-slate-400 dark:text-slate-500">
            Hover points for exact values
          </span>
        )}
      </div>

      <div className="pefi-scroll overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="h-40 w-full min-w-[270px]"
          role="img"
          aria-label={chart.title || 'Line chart'}
        >
          {ticks.map((tick, idx) => {
            const y = toY(tick);
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={svgWidth - padRight}
                  y2={y}
                  stroke="currentColor"
                  strokeDasharray="3 3"
                  className="text-slate-200/80 dark:text-slate-800/80"
                />
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-400 font-mono text-[9px] dark:fill-slate-500"
                >
                  {formatChartValue(tick, chart.valueType, true)}
                </text>
              </g>
            );
          })}

          {chart.series.map((s, sIdx) => {
            const points = s.data.map((val, idx) => `${toX(idx)},${toY(val)}`).join(' ');
            const firstX = toX(0);
            const lastX = toX(s.data.length - 1);
            const baseY = padTop + plotH;
            const areaPath =
              !isMultiSeries && s.data.length > 1
                ? `M ${firstX} ${baseY} L ${s.data
                    .map((val, idx) => `${toX(idx)} ${toY(val)}`)
                    .join(' L ')} L ${lastX} ${baseY} Z`
                : null;

            return (
              <g key={`${s.name}-${sIdx}`}>
                {areaPath && <path d={areaPath} fill={s.color} opacity={0.12} />}
                <polyline
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={points}
                />
                {s.data.map((val, idx) => (
                  <circle
                    key={idx}
                    cx={toX(idx)}
                    cy={toY(val)}
                    r={hoveredIdx === idx ? 4.5 : 3}
                    fill={s.color}
                    strokeWidth={1.5}
                    className="stroke-white dark:stroke-slate-900"
                  />
                ))}
              </g>
            );
          })}

          {chart.categories.map((cat, idx) => {
            const x = toX(idx);
            const hitW = plotW / Math.max(1, chart.categories.length);
            return (
              <g
                key={`${cat}-${idx}`}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <rect
                  x={x - hitW / 2}
                  y={padTop}
                  width={hitW}
                  height={plotH}
                  fill="transparent"
                />
                <text
                  x={x}
                  y={svgHeight - 8}
                  textAnchor="middle"
                  className="fill-slate-600 text-[9px] font-medium dark:fill-slate-300"
                >
                  {truncateLabel(cat, 9)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function ChatChartBlock({ chart }: ChatChartBlockProps) {
  const Icon =
    chart.type === 'pie' || chart.type === 'donut'
      ? PieChartIcon
      : chart.type === 'line'
        ? TrendingUp
        : BarChart3;

  return (
    <div className="my-2 rounded-xl border border-slate-200 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900/90 dark:shadow-none">
      {(chart.title || chart.subtitle) && (
        <div className="mb-2 border-b border-slate-100 pb-2 dark:border-slate-800/80">
          {chart.title && (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
              <Icon className="h-3.5 w-3.5 shrink-0 text-indigo-500 dark:text-indigo-400" />
              <span>{chart.title}</span>
            </div>
          )}
          {chart.subtitle && (
            <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
              {chart.subtitle}
            </p>
          )}
        </div>
      )}

      {chart.type === 'pie' || chart.type === 'donut' ? (
        <PieOrDonutChart chart={chart} />
      ) : chart.type === 'horizontal_bar' ? (
        <HorizontalBarChart chart={chart} />
      ) : chart.type === 'line' ? (
        <LineChart chart={chart} />
      ) : (
        <VerticalBarChart chart={chart} />
      )}
    </div>
  );
}
