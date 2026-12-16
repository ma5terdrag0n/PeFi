import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AggregatedHolding } from '../src/types';
import { computeIndianVsForeignBreakdown } from '../src/utils/charts.ts';

function makeHolding(
  id: string,
  invested: number,
  current: number,
  assetType: 'STOCK' | 'MUTUAL_FUND' = 'STOCK'
): AggregatedHolding {
  const returns = current - invested;
  return {
    id,
    symbol: id.toUpperCase(),
    name: id,
    assetType,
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

describe('computeIndianVsForeignBreakdown', () => {
  it('computes invested shares, current values, and returns across Indian and foreign holdings', () => {
    const indian = [
      makeHolding('infy', 100_000, 125_000, 'STOCK'),
      makeHolding('nifty', 200_000, 235_000, 'MUTUAL_FUND'),
    ];
    const foreign = [makeHolding('aapl', 100_000, 140_000, 'STOCK')];

    const result = computeIndianVsForeignBreakdown(indian, foreign);

    assert.equal(result.totalInvested, 400_000);
    assert.equal(result.totalCurrent, 500_000);
    assert.equal(result.totalReturns, 100_000);
    assert.equal(result.totalReturnsPct, 25);

    const [indianRegion, foreignRegion] = result.regions;
    assert.equal(indianRegion.region, 'INDIAN');
    assert.equal(indianRegion.count, 2);
    assert.equal(indianRegion.invested, 300_000);
    assert.equal(indianRegion.current, 360_000);
    assert.equal(indianRegion.returns, 60_000);
    assert.equal(indianRegion.returnsPct, 20);
    assert.equal(indianRegion.investedSharePct, 75);
    assert.equal(indianRegion.currentSharePct, 72);

    assert.equal(foreignRegion.region, 'FOREIGN');
    assert.equal(foreignRegion.count, 1);
    assert.equal(foreignRegion.invested, 100_000);
    assert.equal(foreignRegion.current, 140_000);
    assert.equal(foreignRegion.returns, 40_000);
    assert.equal(foreignRegion.returnsPct, 40);
    assert.equal(foreignRegion.investedSharePct, 25);
    assert.ok(Math.abs(foreignRegion.currentSharePct - 28) < 1e-9);
  });

  it('handles negative returns and empty regions without NaN', () => {
    const indian = [makeHolding('tcs', 50_000, 40_000)];
    const resultOnlyIndian = computeIndianVsForeignBreakdown(indian, []);

    assert.equal(resultOnlyIndian.totalInvested, 50_000);
    assert.equal(resultOnlyIndian.totalReturns, -10_000);
    assert.equal(resultOnlyIndian.totalReturnsPct, -20);
    assert.equal(resultOnlyIndian.regions[0].investedSharePct, 100);
    assert.equal(resultOnlyIndian.regions[0].returnsPct, -20);
    assert.equal(resultOnlyIndian.regions[1].count, 0);
    assert.equal(resultOnlyIndian.regions[1].investedSharePct, 0);
    assert.equal(resultOnlyIndian.regions[1].returnsPct, 0);

    const empty = computeIndianVsForeignBreakdown([], []);
    assert.equal(empty.totalInvested, 0);
    assert.equal(empty.totalCurrent, 0);
    assert.equal(empty.totalReturnsPct, 0);
    assert.equal(empty.regions[0].investedSharePct, 0);
    assert.equal(empty.regions[1].investedSharePct, 0);
  });
});
