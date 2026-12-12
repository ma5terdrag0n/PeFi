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
  ConnectableBrokerId,
  ConnectedAccountInfo,
  PersistedStoreData,
  PortfolioSnapshot,
  StoredBrokerAccount,
  UpstoxCredentials,
} from '../types/index.js';

export function aggregateHoldings(rawHoldings: BrokerHoldingRaw[]): AggregatedHolding[] {
  const grouped = new Map<
    string,
    {
      id: string;
      symbol: string;
      name: string;
      isin?: string;
      assetType: BrokerHoldingRaw['assetType'];
      brokers: Set<BrokerId>;
      tags: Set<string>;
      breakdownMap: Map<string, BrokerBreakdownItem>;
      quantity: number;
      invested: number;
      current: number;
      weightedPriceNumerator: number;
    }
  >();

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
        tags: new Set<string>(),
        breakdownMap: new Map<string, BrokerBreakdownItem>(),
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
    entry.tags.add(item.tag);
    entry.quantity += item.quantity;
    entry.invested += item.invested;
    entry.current += item.current;
    entry.weightedPriceNumerator += item.quantity * item.lastPrice;

    const existingBreakdown = entry.breakdownMap.get(item.accountId);
    if (existingBreakdown) {
      const prevQty = existingBreakdown.quantity;
      existingBreakdown.quantity += item.quantity;
      existingBreakdown.invested += item.invested;
      existingBreakdown.current += item.current;
      existingBreakdown.returns += item.returns;
      existingBreakdown.lastPrice =
        existingBreakdown.quantity > 0
          ? (existingBreakdown.lastPrice * prevQty + item.lastPrice * item.quantity) /
            existingBreakdown.quantity
          : item.lastPrice;
    } else {
      entry.breakdownMap.set(item.accountId, {
        accountId: item.accountId,
        broker: item.broker,
        tag: item.tag,
        quantity: item.quantity,
        invested: item.invested,
        current: item.current,
        returns: item.returns,
        lastPrice: item.lastPrice,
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
        tags: Array.from(entry.tags),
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

export function filterPortfolioByTags(
  snapshot: PortfolioSnapshot,
  selectedTags?: string[]
): PortfolioSnapshot {
  if (!selectedTags || selectedTags.length === 0) {
    return snapshot;
  }

  const tagSet = new Set(selectedTags);
  const filteredHoldings: AggregatedHolding[] = [];

  for (const h of snapshot.holdings) {
    const matchingBreakdown = h.breakdown.filter((b) => tagSet.has(b.tag));
    if (matchingBreakdown.length === 0) continue;

    let quantity = 0;
    let invested = 0;
    let current = 0;
    let weightedPriceNumerator = 0;
    const brokers = new Set<BrokerId>();
    const tags = new Set<string>();

    for (const b of matchingBreakdown) {
      quantity += b.quantity;
      invested += b.invested;
      current += b.current;
      weightedPriceNumerator += b.quantity * b.lastPrice;
      brokers.add(b.broker);
      tags.add(b.tag);
    }

    const returns = current - invested;
    const returnsPct = invested > 0 ? (returns / invested) * 100 : 0;
    const averagePrice = quantity > 0 ? invested / quantity : 0;
    const lastPrice = quantity > 0 ? weightedPriceNumerator / quantity : h.lastPrice;

    filteredHoldings.push({
      ...h,
      brokers: Array.from(brokers),
      tags: Array.from(tags),
      breakdown: matchingBreakdown,
      quantity,
      averagePrice,
      lastPrice,
      invested,
      current,
      returns,
      returnsPct,
    });
  }

  filteredHoldings.sort((a, b) => b.current - a.current);

  const totalInvested = filteredHoldings.reduce((sum, h) => sum + h.invested, 0);
  const totalValue = filteredHoldings.reduce((sum, h) => sum + h.current, 0);
  const totalReturns = totalValue - totalInvested;
  const totalReturnsPct = totalInvested > 0 ? (totalReturns / totalInvested) * 100 : 0;

  return {
    ...snapshot,
    connectedAccounts: snapshot.connectedAccounts.filter((a) => tagSet.has(a.tag)),
    brokerStatuses: snapshot.brokerStatuses.filter((s) => tagSet.has(s.tag)),
    summary: {
      totalValue,
      totalInvested,
      totalReturns,
      totalReturnsPct,
      holdingsCount: filteredHoldings.length,
    },
    holdings: filteredHoldings,
  };
}

export class PortfolioService {
  constructor(
    private readonly store: EncryptedStore,
    private readonly zerodha = new ZerodhaAdapter(),
    private readonly upstox = new UpstoxAdapter(),
    private readonly demo = new DemoAdapter()
  ) {}

  private getConnectedMeta(data: PersistedStoreData): {
    connectedBrokers: BrokerId[];
    connectedAccounts: ConnectedAccountInfo[];
    availableTags: string[];
  } {
    const brokerSet = new Set<BrokerId>();
    const connectedAccounts: ConnectedAccountInfo[] = [];
    const tagSet = new Set<string>();

    for (const acct of data.brokerAccounts) {
      const canAutoAuthUpstox =
        acct.broker === 'upstox' && Boolean(acct.apiKey && acct.totpSecret && acct.pin);
      if (acct.enabled && (acct.accessToken || canAutoAuthUpstox)) {
        brokerSet.add(acct.broker);
        tagSet.add(acct.tag);
        connectedAccounts.push({
          id: acct.id,
          broker: acct.broker,
          tag: acct.tag,
          userName: acct.userName,
          userId: acct.userId,
        });
      }
    }

    if (data.demo?.enabled) {
      brokerSet.add('demo');
      tagSet.add('Demo');
      connectedAccounts.push({
        id: 'demo',
        broker: 'demo',
        tag: 'Demo',
      });
    }

    return {
      connectedBrokers: Array.from(brokerSet),
      connectedAccounts,
      availableTags: Array.from(tagSet),
    };
  }

  private async updateStoredAccount(
    accountId: string,
    updated: StoredBrokerAccount,
    clearCache = false
  ): Promise<void> {
    await this.store.update((current) => ({
      ...current,
      brokerAccounts: current.brokerAccounts.map((a) => (a.id === accountId ? updated : a)),
      portfolioCache: clearCache ? undefined : current.portfolioCache,
    }));
  }

  async getAccountLoginUrl(accountId: string, fallbackRedirectUri?: string): Promise<string> {
    const data = await this.store.read();
    const acct = data.brokerAccounts.find((a) => a.id === accountId);
    if (!acct) {
      throw new BrokerApiError('zerodha', 'Broker account not found.');
    }

    await this.store.update((current) => ({
      ...current,
      pendingOAuth: {
        broker: acct.broker,
        accountId: acct.id,
        createdAt: new Date().toISOString(),
      },
    }));

    if (acct.broker === 'zerodha') {
      if (!acct.apiKey) {
        throw new BrokerApiError(
          'zerodha',
          'Save your Zerodha API Key (and API Secret) in Settings first.'
        );
      }
      return this.zerodha.getLoginUrl(acct.apiKey);
    }

    if (!acct.apiKey) {
      throw new BrokerApiError(
        'upstox',
        'Save your Upstox API Key (and API Secret) in Settings first.'
      );
    }
    const redirectUri =
      acct.redirectUri?.trim() ||
      fallbackRedirectUri?.trim() ||
      'http://localhost:5173/settings';
    return this.upstox.getLoginUrl(acct.apiKey, redirectUri, `upstox:${acct.id}`);
  }

  async resolveOAuthAccountId(
    broker: ConnectableBrokerId,
    explicitAccountId?: string,
    stateParam?: string
  ): Promise<string> {
    const data = await this.store.read();
    const candidates = data.brokerAccounts.filter((a) => a.broker === broker);

    if (explicitAccountId && candidates.some((a) => a.id === explicitAccountId)) {
      return explicitAccountId;
    }

    if (stateParam && stateParam.startsWith(`${broker}:`)) {
      const fromState = stateParam.slice(broker.length + 1);
      if (candidates.some((a) => a.id === fromState)) {
        return fromState;
      }
    }

    if (
      data.pendingOAuth?.broker === broker &&
      candidates.some((a) => a.id === data.pendingOAuth?.accountId)
    ) {
      return data.pendingOAuth.accountId;
    }

    if (candidates.length === 1) {
      return candidates[0].id;
    }

    throw new BrokerApiError(
      broker,
      candidates.length === 0
        ? `No ${broker} account configured in Settings.`
        : `Multiple ${broker} accounts exist — please initiate login from the specific account row in Settings.`
    );
  }

  async loginUpstoxWithTotp<T extends UpstoxCredentials>(credentials: T): Promise<T> {
    return this.upstox.loginWithTotp(credentials);
  }

  async completeAccountLogin(
    accountId: string,
    params: { requestToken?: string; code?: string; redirectUri?: string }
  ): Promise<StoredBrokerAccount> {
    const data = await this.store.read();
    const acct = data.brokerAccounts.find((a) => a.id === accountId);
    if (!acct) {
      throw new BrokerApiError('zerodha', 'Broker account not found.');
    }

    let updated: StoredBrokerAccount;
    if (acct.broker === 'zerodha') {
      if (!acct.apiKey || !acct.apiSecret) {
        throw new BrokerApiError(
          'zerodha',
          'Zerodha API Key and API Secret must be saved before exchanging request_token.'
        );
      }
      updated = await this.zerodha.exchangeRequestToken(acct, params.requestToken ?? '');
    } else {
      if (!acct.apiKey || !acct.apiSecret) {
        throw new BrokerApiError(
          'upstox',
          'Upstox API Key and API Secret must be saved before exchanging the authorization code.'
        );
      }
      updated = await this.upstox.exchangeAuthCode(acct, params.code ?? '', params.redirectUri);
    }

    await this.store.update((current) => ({
      ...current,
      brokerAccounts: current.brokerAccounts.map((a) => (a.id === accountId ? updated : a)),
      pendingOAuth:
        current.pendingOAuth?.accountId === accountId ? undefined : current.pendingOAuth,
      portfolioCache: undefined,
    }));

    return updated;
  }

  async getPortfolio(): Promise<PortfolioSnapshot> {
    const data = await this.store.read();
    const { connectedBrokers, connectedAccounts, availableTags } = this.getConnectedMeta(data);

    if (connectedAccounts.length === 0) {
      return {
        connectedBrokers: [],
        connectedAccounts: [],
        availableTags: [],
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
        connectedAccounts,
        availableTags,
      };
    }

    return this.syncPortfolio();
  }

  private async fetchWithAutoRefresh<
    TCreds extends { accessToken?: string; lastRefreshedAt?: string },
  >(
    adapter: BrokerAdapter<TCreds>,
    credentials: TCreds,
    persistUpdated: (updated: TCreds) => Promise<void>
  ): Promise<{ holdings: BrokerHoldingRaw[]; refreshedAt?: string }> {
    if (!credentials.accessToken && adapter.canRefresh(credentials)) {
      const refreshResult = await adapter.refreshSession(credentials);
      await persistUpdated(refreshResult.updatedCredentials);
      const holdings = await adapter.fetchHoldings(refreshResult.updatedCredentials);
      return { holdings, refreshedAt: refreshResult.updatedCredentials.lastRefreshedAt };
    }

    try {
      const holdings = await adapter.fetchHoldings(credentials);
      return { holdings };
    } catch (err) {
      if (err instanceof BrokerTokenExpiredError && adapter.canRefresh(credentials)) {
        const refreshResult = await adapter.refreshSession(credentials);
        await persistUpdated(refreshResult.updatedCredentials);
        const holdings = await adapter.fetchHoldings(refreshResult.updatedCredentials);
        return { holdings, refreshedAt: refreshResult.updatedCredentials.lastRefreshedAt };
      }
      throw err;
    }
  }

  async refreshAccountToken(accountId: string): Promise<{ refreshedAt: string }> {
    const data = await this.store.read();
    const acct = data.brokerAccounts.find((a) => a.id === accountId);

    if (!acct) {
      throw new BrokerApiError('zerodha', 'Broker account not found.');
    }
    if (!acct.enabled) {
      throw new BrokerApiError(acct.broker, `${acct.broker} (${acct.tag}) is disabled.`);
    }

    if (acct.broker === 'zerodha') {
      const result = await this.zerodha.refreshSession(acct);
      await this.updateStoredAccount(acct.id, result.updatedCredentials);
      return {
        refreshedAt: result.updatedCredentials.lastRefreshedAt ?? new Date().toISOString(),
      };
    }

    const result = await this.upstox.refreshSession(acct);
    await this.updateStoredAccount(acct.id, result.updatedCredentials);
    return {
      refreshedAt: result.updatedCredentials.lastRefreshedAt ?? new Date().toISOString(),
    };
  }

  async syncPortfolio(): Promise<PortfolioSnapshot> {
    const data = await this.store.read();
    const { connectedBrokers, connectedAccounts, availableTags } = this.getConnectedMeta(data);

    if (connectedAccounts.length === 0) {
      const emptySnapshot: PortfolioSnapshot = {
        connectedBrokers: [],
        connectedAccounts: [],
        availableTags: [],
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

    for (const acct of data.brokerAccounts) {
      const canAutoAuthUpstox = acct.broker === 'upstox' && this.upstox.canRefresh(acct);
      if (!acct.enabled || (!acct.accessToken && !canAutoAuthUpstox)) continue;

      try {
        const result =
          acct.broker === 'zerodha'
            ? await this.fetchWithAutoRefresh(this.zerodha, acct, (updated) =>
                this.updateStoredAccount(acct.id, { ...acct, ...updated })
              )
            : await this.fetchWithAutoRefresh(this.upstox, acct, (updated) =>
                this.updateStoredAccount(acct.id, { ...acct, ...updated })
              );

        allRaw.push(...result.holdings);
        brokerStatuses.push({
          accountId: acct.id,
          broker: acct.broker,
          tag: acct.tag,
          userName: acct.userName,
          userId: acct.userId,
          connected: true,
          status: 'ok',
          holdingsCount: result.holdings.length,
          lastSyncedAt: now,
          lastRefreshedAt: result.refreshedAt ?? acct.lastRefreshedAt,
        });
      } catch (err) {
        brokerStatuses.push({
          accountId: acct.id,
          broker: acct.broker,
          tag: acct.tag,
          userName: acct.userName,
          userId: acct.userId,
          connected: true,
          status: err instanceof BrokerTokenExpiredError ? 'token_expired' : 'error',
          holdingsCount: 0,
          lastSyncedAt: now,
          error: (err as Error).message,
        });
      }
    }

    if (data.demo?.enabled) {
      const holdings = await this.demo.fetchHoldings(data.demo);
      allRaw.push(...holdings);
      brokerStatuses.push({
        accountId: 'demo',
        broker: 'demo',
        tag: 'Demo',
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
      connectedAccounts,
      availableTags,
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
