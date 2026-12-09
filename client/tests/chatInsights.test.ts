import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AggregatedHolding, PortfolioSummary } from '../src/types/index.ts';
import { buildPortfolioInsights } from '../src/utils/chatInsights.ts';

function makeHolding(overrides: Partial<AggregatedHolding>): AggregatedHolding {
  return {
    id: 'h-1',
    symbol: 'RELIANCE',
    name: 'Reliance Industries',
    assetType: 'STOCK',
    brokers: ['zerodha'],
    tags: ['Personal'],
    breakdown: [],
    quantity: 10,
    averagePrice: 2400,
    lastPrice: 2800,
    invested: 24000,
    current: 28000,
    returns: 4000,
    returnsPct: 16.67,
    ...overrides,
  };
}

describe('buildPortfolioInsights', () => {
  it('returns default discovery cards when no holdings are present', () => {
    const cards = buildPortfolioInsights([], {
      totalValue: 0,
      totalInvested: 0,
      totalReturns: 0,
      totalReturnsPct: 0,
      holdingsCount: 0,
    });
    assert.equal(cards.length, 4);
    assert.equal(cards[0].id, 'default-summary');
  });

  it('highlights concentration, red holdings, visual split, and tag comparison without exposing rupee amounts', () => {
    const holdings: AggregatedHolding[] = [
      makeHolding({ id: '1', symbol: 'RELIANCE', name: 'Reliance Industries', current: 50000, returns: 8000 }),
      makeHolding({ id: '2', symbol: 'HDFCBANK', name: 'HDFC Bank', current: 25000, returns: -2500 }),
      makeHolding({
        id: '3',
        symbol: 'PPFAS',
        name: 'Parag Parikh Flexi Cap',
        assetType: 'MUTUAL_FUND',
        current: 25000,
        returns: 3000,
      }),
    ];
    const summary: PortfolioSummary = {
      totalValue: 100000,
      totalInvested: 91500,
      totalReturns: 8500,
      totalReturnsPct: 9.29,
      holdingsCount: 3,
    };

    const cards = buildPortfolioInsights(holdings, summary, ['Personal', 'Dad']);
    assert.equal(cards.length, 4);
    assert.equal(cards[0].id, 'concentration');
    assert.match(cards[0].title, /RELIANCE is 50% of value/);
    assert.equal(cards[1].id, 'laggards');
    assert.match(cards[1].title, /1 holding is dragging returns/);
    assert.equal(cards[2].id, 'visual-split');
    assert.equal(cards[2].title, 'Equity vs Mutual Fund split');
    assert.equal(cards[3].id, 'compare-tags');
    assert.match(cards[3].title, /Compare Personal vs Dad/);

    for (const card of cards) {
      assert.doesNotMatch(card.title, /₹/);
      assert.doesNotMatch(card.subtitle, /₹/);
    }
  });

  it('handles all-positive portfolios without concentration spikes cleanly', () => {
    const holdings: AggregatedHolding[] = Array.from({ length: 8 }, (_, idx) =>
      makeHolding({
        id: `s-${idx}`,
        symbol: `SYM${idx}`,
        current: 12500,
        returns: 1200,
      })
    );
    const summary: PortfolioSummary = {
      totalValue: 100000,
      totalInvested: 90400,
      totalReturns: 9600,
      totalReturnsPct: 10.62,
      holdingsCount: 8,
    };

    const cards = buildPortfolioInsights(holdings, summary);
    assert.equal(cards[0].id, 'summary');
    assert.equal(cards[1].id, 'winners');
    assert.equal(cards[3].id, 'risk-audit');

    const privateCards = buildPortfolioInsights(holdings, summary, undefined, true);
    const visualCard = privateCards.find((c) => c.id === 'visual-split');
    assert.ok(visualCard);
    assert.match(visualCard.prompt, /allocation percentage and return percentage/);
    assert.doesNotMatch(visualCard.prompt, /current value/);
  });
});
