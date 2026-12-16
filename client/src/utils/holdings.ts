import type { AggregatedHolding, PortfolioSummary } from '../types';

/**
 * Computes aggregate value, invested cost basis, returns, and holding count
 * across a list of holdings in a uniform currency.
 */
export function summarizeHoldings(holdings: AggregatedHolding[]): PortfolioSummary {
  const totalInvested = holdings.reduce((sum, h) => sum + h.invested, 0);
  const totalValue = holdings.reduce((sum, h) => sum + h.current, 0);
  const totalReturns = totalValue - totalInvested;
  const totalReturnsPct = totalInvested > 0 ? (totalReturns / totalInvested) * 100 : 0;

  return {
    totalValue,
    totalInvested,
    totalReturns,
    totalReturnsPct,
    holdingsCount: holdings.length,
  };
}
