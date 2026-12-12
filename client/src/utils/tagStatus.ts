import type { BrokerSyncStatus, PortfolioSnapshot } from '../types';

export interface TagFetchStatus {
  tag: string;
  lastFetchedAt?: string;
  hasError: boolean;
  usingCachedHoldings: boolean;
  errors: string[];
}

export function getStatusLastFetchedAt(
  status: BrokerSyncStatus,
  snapshotLastSyncedAt?: string
): string | undefined {
  if (status.lastFetchedAt) return status.lastFetchedAt;
  if (status.status === 'ok') {
    return status.lastSyncedAt ?? snapshotLastSyncedAt;
  }
  return undefined;
}

export function buildTagFetchStatusMap(
  snapshot: PortfolioSnapshot | null
): Record<string, TagFetchStatus> {
  if (!snapshot) return {};

  const result: Record<string, TagFetchStatus> = {};
  const statusesByTag = new Map<string, BrokerSyncStatus[]>();

  for (const status of snapshot.brokerStatuses ?? []) {
    const list = statusesByTag.get(status.tag) ?? [];
    list.push(status);
    statusesByTag.set(status.tag, list);
  }

  for (const tag of snapshot.availableTags ?? []) {
    const statuses = statusesByTag.get(tag) ?? [];
    const hasError = statuses.some((s) => s.status !== 'ok');
    const usingCachedHoldings = statuses.some((s) => Boolean(s.usingCachedHoldings));
    const errors = statuses
      .map((s) => s.error)
      .filter((err): err is string => Boolean(err));

    const timestamps = statuses
      .map((s) => getStatusLastFetchedAt(s, snapshot.lastSyncedAt))
      .filter((ts): ts is string => Boolean(ts))
      .map((ts) => ({ ts, time: new Date(ts).getTime() }))
      .filter((item) => Number.isFinite(item.time));

    let lastFetchedAt: string | undefined;
    if (timestamps.length > 0) {
      timestamps.sort((a, b) => a.time - b.time);
      lastFetchedAt = hasError
        ? timestamps[0].ts
        : timestamps[timestamps.length - 1].ts;
    } else if (statuses.length === 0 && snapshot.lastSyncedAt) {
      lastFetchedAt = snapshot.lastSyncedAt;
    }

    result[tag] = {
      tag,
      lastFetchedAt,
      hasError,
      usingCachedHoldings,
      errors,
    };
  }

  return result;
}
