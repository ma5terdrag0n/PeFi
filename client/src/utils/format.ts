export const MASKED_AMOUNT = '••••••';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

export function formatINR(value: number): string {
  return inrFormatter.format(Number.isFinite(value) ? value : 0);
}

export function formatSignedINR(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const prefix = safe > 0 ? '+' : '';
  return `${prefix}${inrFormatter.format(safe)}`;
}

export function formatPct(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const prefix = safe > 0 ? '+' : '';
  return `${prefix}${safe.toFixed(2)}%`;
}

export function formatTimestamp(iso?: string): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Never';
  return date.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function formatShortDate(iso?: string): string {
  if (!iso) return 'Not fetched';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Not fetched';
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function brokerLabel(broker: string): string {
  if (broker === 'zerodha') return 'Zerodha';
  if (broker === 'upstox') return 'Upstox';
  if (broker === 'demo') return 'Demo';
  return broker;
}
