import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PortfolioSnapshot } from '../src/types';
import { formatShortDate } from '../src/utils/format.ts';
import { buildTagFetchStatusMap } from '../src/utils/tagStatus.ts';

describe('buildTagFetchStatusMap & formatShortDate', () => {
  it('formats short dates and falls back cleanly for invalid or missing values', () => {
    assert.equal(formatShortDate(undefined), 'Not fetched');
    assert.equal(formatShortDate('invalid-date'), 'Not fetched');
    assert.equal(formatShortDate('2026-12-12T06:45:00.000Z'), '12 Dec 2026');
  });

  it('tracks lastFetchedAt and stale/cached state per tag, including shared tags', () => {
    const snapshot: PortfolioSnapshot = {
      connectedBrokers: ['zerodha', 'upstox'],
      connectedAccounts: [
        { id: 'z-personal', broker: 'zerodha', tag: 'Personal' },
        { id: 'u-personal', broker: 'upstox', tag: 'Personal' },
        { id: 'z-dad', broker: 'zerodha', tag: 'Dad' },
      ],
      availableTags: ['Personal', 'Dad', 'Mom'],
      summary: {
        totalValue: 100000,
        totalInvested: 80000,
        totalReturns: 20000,
        totalReturnsPct: 25,
        holdingsCount: 2,
      },
      holdings: [],
      lastSyncedAt: '2026-12-12T06:45:00.000Z',
      brokerStatuses: [
        {
          accountId: 'z-personal',
          broker: 'zerodha',
          tag: 'Personal',
          connected: true,
          status: 'token_expired',
          holdingsCount: 3,
          lastSyncedAt: '2026-12-12T06:45:00.000Z',
          lastFetchedAt: '2026-12-10T05:00:00.000Z',
          usingCachedHoldings: true,
          error: 'Token expired',
        },
        {
          accountId: 'u-personal',
          broker: 'upstox',
          tag: 'Personal',
          connected: true,
          status: 'ok',
          holdingsCount: 2,
          lastSyncedAt: '2026-12-12T06:45:00.000Z',
          lastFetchedAt: '2026-12-12T06:45:00.000Z',
          usingCachedHoldings: false,
        },
        {
          accountId: 'z-dad',
          broker: 'zerodha',
          tag: 'Dad',
          connected: true,
          status: 'ok',
          holdingsCount: 4,
          lastSyncedAt: '2026-12-12T06:45:00.000Z',
          usingCachedHoldings: false,
        },
      ],
    };

    const map = buildTagFetchStatusMap(snapshot);

    // Shared tag with one failed/cached account surfaces the older fetch date and flags error
    assert.equal(map.Personal.hasError, true);
    assert.equal(map.Personal.usingCachedHoldings, true);
    assert.equal(map.Personal.lastFetchedAt, '2026-12-10T05:00:00.000Z');
    assert.deepEqual(map.Personal.errors, ['Token expired']);

    // Healthy tag falls back to lastSyncedAt when lastFetchedAt is omitted
    assert.equal(map.Dad.hasError, false);
    assert.equal(map.Dad.usingCachedHoldings, false);
    assert.equal(map.Dad.lastFetchedAt, '2026-12-12T06:45:00.000Z');

    // Tag with no broker status yet falls back to snapshot.lastSyncedAt if present
    assert.equal(map.Mom.hasError, false);
    assert.equal(map.Mom.lastFetchedAt, '2026-12-12T06:45:00.000Z');
  });
});
