import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AggregatedHolding } from '../src/types';
import { summarizeHoldings } from '../src/utils/holdings.ts';

function makeHolding(id: string, invested: number, current: number): AggregatedHolding {
  const returns = current - invested;
  return {
    id,
    symbol: id.toUpperCase(),
    name: id,
    assetType: 'STOCK',
    currency: 'INR',
    brokers: ['zerodha'],
    tags: ['Personal'],
    breakdown: [],
    quantity: 10,
    averagePrice: invested / 10,
    lastPrice: current / 10,
    invested,
    current,
    returns,
    returnsPct: invested > 0 ? (returns / invested) * 100 : 0,
  };
}

describe('summarizeHoldings', () => {
  it('returns zeroed summary for an empty holdings list', () => {
    assert.deepEqual(summarizeHoldings([]), {
      totalValue: 0,
      totalInvested: 0,
      totalReturns: 0,
      totalReturnsPct: 0,
      holdingsCount: 0,
    });
  });

  it('aggregates invested, current value, returns, and percentage across holdings', () => {
    const summary = summarizeHoldings([
      makeHolding('infy', 100_000, 125_000),
      makeHolding('tcs', 100_000, 95_000),
    ]);

    assert.equal(summary.totalInvested, 200_000);
    assert.equal(summary.totalValue, 220_000);
    assert.equal(summary.totalReturns, 20_000);
    assert.equal(summary.totalReturnsPct, 10);
    assert.equal(summary.holdingsCount, 2);
  });
});
