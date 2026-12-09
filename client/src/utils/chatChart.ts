import { formatCompactINR } from './charts';
import { formatINR } from './format';

export type ChatChartType = 'pie' | 'donut' | 'bar' | 'horizontal_bar' | 'line';
export type ChatChartValueType = 'currency' | 'percent' | 'number';

export interface NormalizedChatChartSeries {
  name: string;
  color: string;
  data: number[];
}

export interface NormalizedChatChart {
  type: ChatChartType;
  title?: string;
  subtitle?: string;
  valueType: ChatChartValueType;
  categories: string[];
  series: NormalizedChatChartSeries[];
  pointColors?: string[];
}

export const CHAT_CHART_PALETTE = [
  '#10b981', // emerald-500
  '#6366f1', // indigo-500
  '#f59e0b', // amber-500
  '#06b6d4', // cyan-500
  '#ec4899', // pink-500
  '#8b5cf6', // violet-500
  '#14b8a6', // teal-500
  '#f97316', // orange-500
];

function normalizeChartType(rawType: unknown): ChatChartType | null {
  if (typeof rawType !== 'string') return null;
  const normalized = rawType.trim().toLowerCase();
  if (normalized === 'pie') return 'pie';
  if (normalized === 'donut' || normalized === 'doughnut') return 'donut';
  if (normalized === 'bar' || normalized === 'column') return 'bar';
  if (
    normalized === 'horizontal_bar' ||
    normalized === 'horizontal-bar' ||
    normalized === 'horizontalbar' ||
    normalized === 'hbar'
  ) {
    return 'horizontal_bar';
  }
  if (normalized === 'line' || normalized === 'area') return 'line';
  return null;
}

function normalizeValueType(raw: Record<string, unknown>): ChatChartValueType {
  const candidate = raw.valueType ?? raw.valueFormat ?? raw.unit;
  if (typeof candidate !== 'string') return 'number';
  const normalized = candidate.trim().toLowerCase();
  if (
    normalized === 'currency' ||
    normalized === 'inr' ||
    normalized === '₹' ||
    normalized === 'rs'
  ) {
    return 'currency';
  }
  if (normalized === 'percent' || normalized === 'percentage' || normalized === '%' || normalized === 'pct') {
    return 'percent';
  }
  return 'number';
}

function stripTrailingCommas(jsonText: string): string {
  return jsonText.replace(/,\s*([}\]])/g, '$1');
}

function tryParseJson(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return null;

  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    try {
      const cleaned = stripTrailingCommas(trimmed);
      const parsed = JSON.parse(cleaned);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.replace(/[₹,%+\s,]/g, '');
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function sanitizeColor(color: unknown, fallback: string): string {
  if (typeof color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(color.trim())) {
    return color.trim();
  }
  return fallback;
}

export function formatChartValue(value: number, valueType: ChatChartValueType, compact = false): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (valueType === 'currency') {
    return compact ? formatCompactINR(safe) : formatINR(safe);
  }
  if (valueType === 'percent') {
    return `${safe.toFixed(compact ? 1 : 2)}%`;
  }
  if (compact && Math.abs(safe) >= 1000) {
    return new Intl.NumberFormat('en-IN', {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(safe);
  }
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2,
  }).format(safe);
}

/**
 * Parses and normalizes an LLM-provided chart JSON specification.
 * Supports PeFi's single-series (`data`), multi-series (`categories` + `series`),
 * and Chart.js-like (`data: { labels, datasets }`) payloads.
 */
export function parseChatChartSpec(raw: string): NormalizedChatChart | null {
  const obj = tryParseJson(raw);
  if (!obj) return null;

  let type = normalizeChartType(obj.type);
  if (!type) return null;

  const valueType = normalizeValueType(obj);
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : undefined;
  const subtitle =
    typeof obj.subtitle === 'string' && obj.subtitle.trim() ? obj.subtitle.trim() : undefined;

  let categories: string[] = [];
  let series: NormalizedChatChartSeries[] = [];
  let pointColors: string[] | undefined;

  // Shape A: Single-series array `data: [{ label, value, color? }]`
  if (Array.isArray(obj.data) && obj.data.length > 0) {
    const values: number[] = [];
    const colors: string[] = [];

    for (let i = 0; i < obj.data.length; i++) {
      const item = obj.data[i];
      if (!item || typeof item !== 'object') return null;
      const rec = item as Record<string, unknown>;
      const rawLabel = rec.label ?? rec.name ?? rec.category;
      const rawValue = rec.value ?? rec.y ?? rec.amount;
      const num = toFiniteNumber(rawValue);
      if (typeof rawLabel !== 'string' || !rawLabel.trim() || num === null) {
        return null;
      }
      categories.push(rawLabel.trim());
      values.push(num);
      colors.push(sanitizeColor(rec.color, CHAT_CHART_PALETTE[i % CHAT_CHART_PALETTE.length]));
    }

    series = [
      {
        name: title || 'Value',
        color: CHAT_CHART_PALETTE[0],
        data: values,
      },
    ];
    pointColors = colors;
  } else if (
    // Shape B: Multi-series `categories` (or `labels`) + `series`
    (Array.isArray(obj.categories) || Array.isArray(obj.labels)) &&
    Array.isArray(obj.series) &&
    obj.series.length > 0
  ) {
    const rawCategories = (obj.categories ?? obj.labels) as unknown[];
    categories = rawCategories
      .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c).trim() : ''))
      .filter(Boolean);

    if (categories.length === 0 || categories.length !== rawCategories.length) return null;

    for (let sIdx = 0; sIdx < obj.series.length; sIdx++) {
      const s = obj.series[sIdx];
      if (!s || typeof s !== 'object') return null;
      const rec = s as Record<string, unknown>;
      const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : `Series ${sIdx + 1}`;
      const rawArr = Array.isArray(rec.data) ? rec.data : Array.isArray(rec.values) ? rec.values : null;
      if (!rawArr || rawArr.length !== categories.length) return null;

      const parsedVals: number[] = [];
      for (const v of rawArr) {
        const num = toFiniteNumber(v);
        if (num === null) return null;
        parsedVals.push(num);
      }

      series.push({
        name,
        color: sanitizeColor(rec.color, CHAT_CHART_PALETTE[sIdx % CHAT_CHART_PALETTE.length]),
        data: parsedVals,
      });
    }
  } else if (
    // Shape C: Chart.js-like `data: { labels: [], datasets: [{ label, data: [] }] }`
    obj.data &&
    typeof obj.data === 'object' &&
    !Array.isArray(obj.data)
  ) {
    const dataObj = obj.data as Record<string, unknown>;
    if (!Array.isArray(dataObj.labels) || !Array.isArray(dataObj.datasets) || dataObj.datasets.length === 0) {
      return null;
    }

    categories = dataObj.labels
      .map((l) => (typeof l === 'string' || typeof l === 'number' ? String(l).trim() : ''))
      .filter(Boolean);
    if (categories.length === 0 || categories.length !== dataObj.labels.length) return null;

    for (let sIdx = 0; sIdx < dataObj.datasets.length; sIdx++) {
      const ds = dataObj.datasets[sIdx];
      if (!ds || typeof ds !== 'object') return null;
      const rec = ds as Record<string, unknown>;
      const name =
        typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : `Series ${sIdx + 1}`;
      if (!Array.isArray(rec.data) || rec.data.length !== categories.length) return null;

      const parsedVals: number[] = [];
      for (const v of rec.data) {
        const num = toFiniteNumber(v);
        if (num === null) return null;
        parsedVals.push(num);
      }

      series.push({
        name,
        color: sanitizeColor(
          Array.isArray(rec.backgroundColor) ? undefined : rec.backgroundColor ?? rec.borderColor,
          CHAT_CHART_PALETTE[sIdx % CHAT_CHART_PALETTE.length]
        ),
        data: parsedVals,
      });

      if (sIdx === 0 && Array.isArray(rec.backgroundColor)) {
        pointColors = categories.map((_, i) =>
          sanitizeColor(
            (rec.backgroundColor as unknown[])[i],
            CHAT_CHART_PALETTE[i % CHAT_CHART_PALETTE.length]
          )
        );
      }
    }
  } else {
    return null;
  }

  if (categories.length === 0 || series.length === 0) {
    return null;
  }

  // Pie/donut cannot meaningfully render negative slices or zero-sum totals:
  // gracefully degrade to horizontal_bar so negative returns still visualize accurately.
  if (type === 'pie' || type === 'donut') {
    const firstSeries = series[0];
    const hasNegative = firstSeries.data.some((v) => v < 0);
    const positiveSum = firstSeries.data.reduce((sum, v) => sum + Math.max(0, v), 0);
    if (hasNegative || positiveSum <= 0) {
      type = 'horizontal_bar';
    } else if (!pointColors) {
      pointColors = categories.map((_, i) => CHAT_CHART_PALETTE[i % CHAT_CHART_PALETTE.length]);
    }
  }

  return {
    type,
    title,
    subtitle,
    valueType,
    categories,
    series,
    pointColors,
  };
}
