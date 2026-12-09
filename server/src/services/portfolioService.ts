import { DemoAdapter } from '../brokers/demo.js';
import {
  BrokerApiError,
  BrokerTokenExpiredError,
  type BrokerAdapter,
} from '../brokers/types.js';
import { UpstoxAdapter } from '../brokers/upstox.js';
import { ZerodhaAdapter } from '../brokers/zerodha.js';
import type { EncryptedStore } from '../storage/encryptedStore.js';
import type {
  AggregatedHolding,
  BrokerBreakdownItem,
  BrokerHoldingRaw,
  BrokerId,
  BrokerSyncStatus,
  PersistedStoreData,
  PortfolioSnapshot,
} from '../types/index.js';

export function aggregateHoldings(rawHoldings: BrokerHoldingRaw[]): AggregatedHolding[] {
  const grouped = new Map<string, {
    id: string;
    symbol: string;
    name: string;
    isin?: string;
    assetType: BrokerHoldingRaw['assetType'];
    brokers: Set<BrokerId>;
    breakdownMap: Map<BrokerId, BrokerBreakdownItem>;
    quantity: number;
    invested: number;
    current: number;
    weightedPriceNumerator: number;
  }>();

  for (const item of rawHoldings) {
    const key = item.isin
      ? `${item.assetType}:${item.isin.toUpperCase()}`
      : `${item.assetType}:${item.symbol.trim().toUpperCase()}`;

    let entry = grouped.get(key);
    if (!entry) {
      entry = {
        id: key,
        symbol: item.symbol,
        name: item.name,
        isin: item.isin,
        assetType: item.assetType,
        brokers: new Set<BrokerId>(),
        breakdownMap: new Map<BrokerId, BrokerBreakdownItem>(),
        quantity: 0,
        invested: 0,
        current: 0,
        weightedPriceNumerator: 0,
      };
      grouped.set(key, entry);
    }

    // Prefer a longer/descriptive company name if one broker provides only symbol
    if (item.name.length > entry.name.length) {
      entry.name = item.name;
    }

    entry.brokers.add(item.broker);
    entry.quantity += item.quantity;
    entry.invested += item.invested;
    entry.current += item.current;
    entry.weightedPriceNumerator += item.quantity * item.lastPrice;

    const existingBroker = entry.breakdownMap.get(item.broker);
    if (existingBroker) {
      existingBroker.quantity += item.quantity;
      existingBroker.invested += item.invested;
      existingBroker.current += item.current;
      existingBroker.returns += item.returns;
    } else {
      entry.breakdownMap.set(item.broker, {
        broker: item.broker,
        quantity: item.quantity,
        invested: item.invested,
        current: item.current,
        returns: item.returns,
      });
    }
  }

  return Array.from(grouped.values())
    .map((entry) => {
      const returns = entry.current - entry.invested;
      const returnsPct = entry.invested > 0 ? (returns / entry.invested) * 100 : 0;
      const averagePrice = entry.quantity > 0 ? entry.invested / entry.quantity : 0;
      const lastPrice =
        entry.quantity > 0 ? entry.weightedPriceNumerator / entry.quantity : 0;

      return {
        id: entry.id,
        symbol: entry.symbol,
        name: entry.name,
        isin: entry.isin,
        assetType: entry.assetType,
        brokers: Array.from(entry.brokers),
        breakdown: Array.from(entry.breakdownMap.values()),
        quantity: entry.quantity,
        averagePrice,
        lastPrice,
        invested: entry.invested,
        current: entry.current,
        returns,
        returnsPct,
      };
    })
    .sort((a, b) => b.current - a.current);
}

export class PortfolioService {
  constructor(
    private readonly store: EncryptedStore,
    private readonly zerodha = new ZerodhaAdapter(),
    private readonly upstox = new UpstoxAdapter(),
    private readonly demo = new DemoAdapter()
  ) {}

  async getZerodhaLoginUrl(): Promise<string> {
    const data = await this.store.read();
    const apiKey = data.brokers.zerodha?.apiKey;
    if (!apiKey) {
      throw new BrokerApiError(
        'zerodha',
        'Save your Zerodha API Key (and API Secret) in Settings first.'
      );
    }
    return this.zerodha.getLoginUrl(apiKey);
  }

  async completeZerodhaLogin(requestToken: string): Promise<void> {
    const data = await this.store.read();
    const creds = data.brokers.zerodha;
    if (!creds?.apiKey || !creds?.apiSecret) {
      throw new BrokerApiError(
        'zerodha',
        'Zerodha API Key and API Secret must be saved before exchanging request_token.'
      );
    }

    const updated = await this.zerodha.exchangeRequestToken(creds, requestToken);
    await this.store.update((current) => ({
      ...current,
      brokers: {
        ...current.brokers,
        zerodha: updated,
      },
      portfolioCache: undefined,
    }));
  }

  async getUpstoxLoginUrl(fallbackRedirectUri?: string): Promise<string> {
    const data = await this.store.read();
    const creds = data.brokers.upstox;
    if (!creds?.apiKey) {
      throw new BrokerApiError(
        'upstox',
        'Save your Upstox API Key (and API Secret) in Settings first.'
      );
    }
    const redirectUri =
      creds.redirectUri?.trim() ||
      fallbackRedirectUri?.trim() ||
      'http://localhost:5173/settings';
    return this.upstox.getLoginUrl(creds.apiKey, redirectUri);
  }

  async completeUpstoxLogin(code: string, redirectUri?: string): Promise<void> {
    const data = await this.store.read();
    const creds = data.brokers.upstox;
    if (!creds?.apiKey || !creds?.apiSecret) {
      throw new BrokerApiError(
        'upstox',
        'Upstox API Key and API Secret must be saved before exchanging the authorization code.'
      );
    }

    const updated = await this.upstox.exchangeAuthCode(creds, code, redirectUri);
    await this.store.update((current) => ({
      ...current,
      brokers: {
        ...current.brokers,
        upstox: updated,
      },
      portfolioCache: undefined,
    }));
  }

  getConnectedBrokers(data: PersistedStoreData): BrokerId[] {
    const connected: BrokerId[] = [];
    if (data.brokers.zerodha?.enabled && data.brokers.zerodha.accessToken) {
      connected.push('zerodha');
    }
    if (data.brokers.upstox?.enabled && data.brokers.upstox.accessToken) {
      connected.push('upstox');
    }
    if (data.brokers.demo?.enabled) {
      connected.push('demo');
    }
    return connected;
  }

  async getPortfolio(): Promise<PortfolioSnapshot> {
    const data = await this.store.read();
    const connectedBrokers = this.getConnectedBrokers(data);

    if (connectedBrokers.length === 0) {
      return {
        connectedBrokers: [],
        summary: {
          totalValue: 0,
          totalInvested: 0,
          totalReturns: 0,
          totalReturnsPct: 0,
          holdingsCount: 0,
        },
        holdings: [],
        brokerStatuses: [],
      };
    }

    if (data.portfolioCache && data.portfolioCache.holdings.length > 0) {
      return {
        ...data.portfolioCache,
        connectedBrokers,
      };
    }

    return this.syncPortfolio();
  }

  private async fetchWithAutoRefresh<TCreds>(
    adapter: BrokerAdapter<TCreds>,
    credentials: TCreds,
    persistUpdated: (updated: TCreds) => Promise<void>
  ): Promise<{ holdings: BrokerHoldingRaw[]; refreshedAt?: string }> {
    try {
      const holdings = await adapter.fetchHoldings(credentials);
      return { holdings };
    } catch (err) {
      if (err instanceof BrokerTokenExpiredError && adapter.canRefresh(credentials)) {
        const refreshResult = await adapter.refreshSession(credentials);
        await persistUpdated(refreshResult.updatedCredentials);
        const holdings = await adapter.fetchHoldings(refreshResult.updatedCredentials);
        const maybeTimestamp = (refreshResult.updatedCredentials as { lastRefreshedAt?: string })
          .lastRefreshedAt;
        return { holdings, refreshedAt: maybeTimestamp };
      }
      throw err;
    }
  }

  async refreshBrokerToken(broker: 'zerodha' | 'upstox'): Promise<{ refreshedAt: string }> {
    const data = await this.store.read();

    if (broker === 'zerodha') {
      const creds = data.brokers.zerodha;
      if (!creds?.enabled) {
        throw new BrokerApiError('zerodha', 'Zerodha is not connected.');
      }
      const result = await this.zerodha.refreshSession(creds);
      await this.store.update((current) => ({
        ...current,
        brokers: {
          ...current.brokers,
          zerodha: result.updatedCredentials,
        },
      }));
      return {
        refreshedAt: result.updatedCredentials.lastRefreshedAt ?? new Date().toISOString(),
      };
    }

    const creds = data.brokers.upstox;
    if (!creds?.enabled) {
      throw new BrokerApiError('upstox', 'Upstox is not connected.');
    }
    const result = await this.upstox.refreshSession(creds);
    await this.store.update((current) => ({
      ...current,
      brokers: {
        ...current.brokers,
        upstox: result.updatedCredentials,
      },
    }));
    return {
      refreshedAt: result.updatedCredentials.lastRefreshedAt ?? new Date().toISOString(),
    };
  }

  async syncPortfolio(): Promise<PortfolioSnapshot> {
    const data = await this.store.read();
    const connectedBrokers = this.getConnectedBrokers(data);

    if (connectedBrokers.length === 0) {
      const emptySnapshot: PortfolioSnapshot = {
        connectedBrokers: [],
        summary: {
          totalValue: 0,
          totalInvested: 0,
          totalReturns: 0,
          totalReturnsPct: 0,
          holdingsCount: 0,
        },
        holdings: [],
        brokerStatuses: [],
      };
      await this.store.update((current) => ({
        ...current,
        portfolioCache: emptySnapshot,
      }));
      return emptySnapshot;
    }

    const allRaw: BrokerHoldingRaw[] = [];
    const brokerStatuses: BrokerSyncStatus[] = [];
    const now = new Date().toISOString();

    if (data.brokers.zerodha?.enabled && data.brokers.zerodha.accessToken) {
      try {
        const result = await this.fetchWithAutoRefresh(
          this.zerodha,
          data.brokers.zerodha,
          async (updated) => {
            await this.store.update((current) => ({
              ...current,
              brokers: { ...current.brokers, zerodha: updated },
            }));
          }
        );
        allRaw.push(...result.holdings);
        brokerStatuses.push({
          broker: 'zerodha',
          connected: true,
          status: 'ok',
          holdingsCount: result.holdings.length,
          lastSyncedAt: now,
          lastRefreshedAt: result.refreshedAt ?? data.brokers.zerodha.lastRefreshedAt,
        });
      } catch (err) {
        brokerStatuses.push({
          broker: 'zerodha',
          connected: true,
          status: err instanceof BrokerTokenExpiredError ? 'token_expired' : 'error',
          holdingsCount: 0,
          lastSyncedAt: now,
          error: (err as Error).message,
        });
      }
    }

    if (data.brokers.upstox?.enabled && data.brokers.upstox.accessToken) {
      try {
        const result = await this.fetchWithAutoRefresh(
          this.upstox,
          data.brokers.upstox,
          async (updated) => {
            await this.store.update((current) => ({
              ...current,
              brokers: { ...current.brokers, upstox: updated },
            }));
          }
        );
        allRaw.push(...result.holdings);
        brokerStatuses.push({
          broker: 'upstox',
          connected: true,
          status: 'ok',
          holdingsCount: result.holdings.length,
          lastSyncedAt: now,
          lastRefreshedAt: result.refreshedAt ?? data.brokers.upstox.lastRefreshedAt,
        });
      } catch (err) {
        brokerStatuses.push({
          broker: 'upstox',
          connected: true,
          status: err instanceof BrokerTokenExpiredError ? 'token_expired' : 'error',
          holdingsCount: 0,
          lastSyncedAt: now,
          error: (err as Error).message,
        });
      }
    }

    if (data.brokers.demo?.enabled) {
      const holdings = await this.demo.fetchHoldings(data.brokers.demo);
      allRaw.push(...holdings);
      brokerStatuses.push({
        broker: 'demo',
        connected: true,
        status: 'ok',
        holdingsCount: holdings.length,
        lastSyncedAt: now,
      });
    }

    const holdings = aggregateHoldings(allRaw);
    const totalInvested = holdings.reduce((sum, h) => sum + h.invested, 0);
    const totalValue = holdings.reduce((sum, h) => sum + h.current, 0);
    const totalReturns = totalValue - totalInvested;
    const totalReturnsPct = totalInvested > 0 ? (totalReturns / totalInvested) * 100 : 0;

    const snapshot: PortfolioSnapshot = {
      connectedBrokers,
      summary: {
        totalValue,
        totalInvested,
        totalReturns,
        totalReturnsPct,
        holdingsCount: holdings.length,
      },
      holdings,
      brokerStatuses,
      lastSyncedAt: now,
    };

    await this.store.update((current) => ({
      ...current,
      portfolioCache: snapshot,
    }));

    return snapshot;
  }
}
