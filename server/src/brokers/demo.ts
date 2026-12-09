import type { BrokerHoldingRaw, DemoConfig } from '../types/index.js';
import type { BrokerAdapter, RefreshResult } from './types.js';

function makeHolding(
  broker: 'zerodha' | 'upstox',
  symbol: string,
  name: string,
  isin: string,
  assetType: 'STOCK' | 'MUTUAL_FUND',
  quantity: number,
  averagePrice: number,
  lastPrice: number
): BrokerHoldingRaw {
  const invested = quantity * averagePrice;
  const current = quantity * lastPrice;
  const returns = current - invested;
  const returnsPct = invested > 0 ? (returns / invested) * 100 : 0;

  return {
    accountId: `demo-${broker}`,
    broker,
    tag: 'Demo',
    symbol,
    name,
    isin,
    assetType,
    quantity,
    averagePrice,
    lastPrice,
    invested,
    current,
    returns,
    returnsPct,
  };
}

export class DemoAdapter implements BrokerAdapter<DemoConfig> {
  readonly id = 'demo' as const;
  readonly displayName = 'Demo Portfolio (Zerodha + Upstox Sample)';

  async fetchHoldings(_credentials: DemoConfig): Promise<BrokerHoldingRaw[]> {
    return [
      // Overlapping across Zerodha & Upstox to demonstrate multi-broker aggregation
      makeHolding('zerodha', 'RELIANCE', 'Reliance Industries Ltd', 'INE002A01018', 'STOCK', 40, 2450, 2945),
      makeHolding('upstox', 'RELIANCE', 'Reliance Industries Ltd', 'INE002A01018', 'STOCK', 25, 2610, 2945),
      makeHolding('zerodha', 'HDFCBANK', 'HDFC Bank Ltd', 'INE040A01034', 'STOCK', 55, 1520, 1742),
      makeHolding('upstox', 'HDFCBANK', 'HDFC Bank Ltd', 'INE040A01034', 'STOCK', 30, 1615, 1742),

      // Zerodha Equities
      makeHolding('zerodha', 'TCS', 'Tata Consultancy Services Ltd', 'INE467B01029', 'STOCK', 22, 3580, 4125),
      makeHolding('zerodha', 'INFY', 'Infosys Ltd', 'INE009A01021', 'STOCK', 45, 1460, 1865),
      makeHolding('zerodha', 'ICICIBANK', 'ICICI Bank Ltd', 'INE090A01021', 'STOCK', 80, 965, 1298),
      makeHolding('zerodha', 'ITC', 'ITC Ltd', 'INE154A01025', 'STOCK', 180, 410, 478),
      makeHolding('zerodha', 'TATAMOTORS', 'Tata Motors Ltd', 'INE155A01022', 'STOCK', 95, 920, 785),
      makeHolding('zerodha', 'ASIANPAINT', 'Asian Paints Ltd', 'INE021A01026', 'STOCK', 18, 3050, 2490),

      // Upstox Equities
      makeHolding('upstox', 'BHARTIARTL', 'Bharti Airtel Ltd', 'INE397D01024', 'STOCK', 65, 1140, 1640),
      makeHolding('upstox', 'SUNPHARMA', 'Sun Pharmaceutical Industries Ltd', 'INE044A01036', 'STOCK', 42, 1385, 1815),
      makeHolding('upstox', 'LT', 'Larsen & Toubro Ltd', 'INE018A01030', 'STOCK', 24, 3190, 3675),
      makeHolding('upstox', 'BAJFINANCE', 'Bajaj Finance Ltd', 'INE296A01024', 'STOCK', 12, 6820, 7410),

      // Mutual Funds (Zerodha Coin sample)
      makeHolding(
        'zerodha',
        'PPFCF',
        'Parag Parikh Flexi Cap Fund Direct Growth',
        'INF879O01027',
        'MUTUAL_FUND',
        1850.5,
        64.2,
        84.65
      ),
      makeHolding(
        'zerodha',
        'UTI-N50',
        'UTI Nifty 50 Index Fund Direct Growth',
        'INF789F01XA0',
        'MUTUAL_FUND',
        920.25,
        132.4,
        168.1
      ),
      makeHolding(
        'zerodha',
        'HDFC-MID',
        'HDFC Mid-Cap Opportunities Fund Direct Growth',
        'INF179K01XQ0',
        'MUTUAL_FUND',
        640.8,
        148.5,
        196.4
      ),
      makeHolding(
        'zerodha',
        'QUANT-SM',
        'Quant Small Cap Fund Direct Growth',
        'INF966L01689',
        'MUTUAL_FUND',
        410.0,
        245.0,
        231.5
      ),
    ];
  }

  canRefresh(_credentials: DemoConfig): boolean {
    return false;
  }

  async refreshSession(credentials: DemoConfig): Promise<RefreshResult<DemoConfig>> {
    return { updatedCredentials: credentials, refreshed: false };
  }
}
