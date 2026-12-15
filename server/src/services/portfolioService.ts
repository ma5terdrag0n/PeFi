import { DemoAdapter } from '../brokers/demo.js';
import { IndmoneyAdapter } from '../brokers/indmoney.js';
import {
  BrokerApiError,
  BrokerTokenExpiredError,
  type BrokerAdapter,
} from '../brokers/types.js';
import { UpstoxAdapter } from '../brokers/upstox.js';
import { ZerodhaAdapter } from '../brokers/zerodha.js';
import type { EncryptedStore } from '../storage/encryptedStore.js';
import { FxRateService } from './fxService.js';
import type {
  AccountHoldingsCacheEntry,
  AggregatedHolding,
  BrokerBreakdownItem,
  BrokerHoldingRaw,
  BrokerId,
  BrokerSyncStatus,
  ConnectableBrokerId,
  ConnectedAccountInfo,
  HoldingCurrency,
  IndmoneyCredentials,
  PersistedStoreData,
  PortfolioSnapshot,
  PortfolioSummary,
  StoredBrokerAccount,
  UpstoxCredentials,
  ZerodhaCredentials,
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
      currency?: HoldingCurrency;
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
    const currencyPrefix = item.currency === 'USD' ? 'USD:' : '';
    const key = item.isin
      ? `${currencyPrefix}${item.assetType}:${item.isin.toUpperCase()}`
      : `${currencyPrefix}${item.assetType}:${item.symbol.trim().toUpperCase()}`;

    let entry = grouped.get(key);
    if (!entry) {
      entry = {
        id: key,
        symbol: item.symbol,
        name: item.name,
        isin: item.isin,
        assetType: item.assetType,
        currency: item.currency,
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
        ...(entry.currency ? { currency: entry.currency } : {}),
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

function summarizeHoldings(holdings: AggregatedHolding[]): PortfolioSummary {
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

function combineOverallSummaryInInr(
  domesticHoldings: AggregatedHolding[],
  foreignHoldings: AggregatedHolding[],
  usdToInr?: number
): PortfolioSummary {
  const domestic = summarizeHoldings(domesticHoldings);
  const foreign = summarizeHoldings(foreignHoldings);
  const rate = usdToInr && Number.isFinite(usdToInr) && usdToInr > 0 ? usdToInr : 0;

  const totalInvested = domestic.totalInvested + foreign.totalInvested * rate;
  const totalValue = domestic.totalValue + foreign.totalValue * rate;
  const totalReturns = totalValue - totalInvested;
  const totalReturnsPct = totalInvested > 0 ? (totalReturns / totalInvested) * 100 : 0;

  return {
    totalValue,
    totalInvested,
    totalReturns,
    totalReturnsPct,
    holdingsCount: domestic.holdingsCount + foreign.holdingsCount,
  };
}

function filterHoldingsListByTagSet(
  holdings: AggregatedHolding[],
  tagSet: Set<string>
): AggregatedHolding[] {
  const filtered: AggregatedHolding[] = [];

  for (const h of holdings) {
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

    filtered.push({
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

  filtered.sort((a, b) => b.current - a.current);
  return filtered;
}

export function filterPortfolioByTags(
  snapshot: PortfolioSnapshot,
  selectedTags?: string[]
): PortfolioSnapshot {
  if (!selectedTags || selectedTags.length === 0) {
    return snapshot;
  }

  const tagSet = new Set(selectedTags);
  const filteredHoldings = filterHoldingsListByTagSet(snapshot.holdings, tagSet);
  const filteredForeignHoldings = filterHoldingsListByTagSet(
    snapshot.foreignHoldings ?? [],
    tagSet
  );

  const foreignSummary = summarizeHoldings(filteredForeignHoldings);
  const summary = combineOverallSummaryInInr(
    filteredHoldings,
    filteredForeignHoldings,
    snapshot.fxRate?.usdToInr
  );

  return {
    ...snapshot,
    connectedAccounts: snapshot.connectedAccounts.filter((a) => tagSet.has(a.tag)),
    brokerStatuses: snapshot.brokerStatuses.filter((s) => tagSet.has(s.tag)),
    summary,
    holdings: filteredHoldings,
    ...(snapshot.foreignHoldings !== undefined
      ? { foreignHoldings: filteredForeignHoldings, foreignSummary }
      : {}),
  };
}

export class PortfolioService {
  constructor(
    private readonly store: EncryptedStore,
    private readonly zerodha = new ZerodhaAdapter(),
    private readonly upstox = new UpstoxAdapter(),
    private readonly demo = new DemoAdapter(),
    private readonly indmoney = new IndmoneyAdapter(),
    private readonly fxService = new FxRateService(store)
  ) {}

  private getCachedAccountHoldings(
    data: PersistedStoreData,
    acct: StoredBrokerAccount
  ): { holdings: BrokerHoldingRaw[]; lastFetchedAt?: string } | undefined {
    const cachedEntry = data.accountHoldingsCache?.[acct.id];
    if (cachedEntry) {
      return {
        holdings: cachedEntry.holdings.map((h) => ({
          ...h,
          accountId: acct.id,
          broker: acct.broker,
          tag: acct.tag,
        })),
        lastFetchedAt: cachedEntry.lastFetchedAt,
      };
    }

    if (!data.portfolioCache) {
      return undefined;
    }

    const prevStatus = data.portfolioCache.brokerStatuses?.find(
      (s) => s.accountId === acct.id
    );
    const reconstructed: BrokerHoldingRaw[] = [];

    for (const [currency, list] of [
      ['INR', data.portfolioCache.holdings ?? []],
      ['USD', data.portfolioCache.foreignHoldings ?? []],
    ] as const) {
      for (const h of list) {
        for (const b of h.breakdown ?? []) {
          if (b.accountId !== acct.id) continue;
          const averagePrice = b.quantity > 0 ? b.invested / b.quantity : h.averagePrice;
          const returnsPct = b.invested > 0 ? (b.returns / b.invested) * 100 : 0;
          reconstructed.push({
            accountId: acct.id,
            broker: acct.broker,
            tag: acct.tag,
            symbol: h.symbol,
            name: h.name,
            isin: h.isin,
            assetType: h.assetType,
            currency: h.currency ?? currency,
            quantity: b.quantity,
            averagePrice,
            lastPrice: b.lastPrice,
            invested: b.invested,
            current: b.current,
            returns: b.returns,
            returnsPct,
          });
        }
      }
    }

    if (reconstructed.length === 0) {
      return undefined;
    }

    const lastFetchedAt =
      prevStatus?.lastFetchedAt ??
      (prevStatus?.status === 'ok' ? prevStatus.lastSyncedAt : undefined) ??
      data.portfolioCache.lastSyncedAt;

    return {
      holdings: reconstructed,
      lastFetchedAt,
    };
  }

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
      const canAutoAuthZerodha =
        acct.broker === 'zerodha' && this.zerodha.hasTotpCredentials(acct);
      const canAutoAuthIndmoney =
        acct.broker === 'indmoney' && this.indmoney.hasTotpCredentials(acct);
      const hasCached = Boolean(this.getCachedAccountHoldings(data, acct)?.holdings.length);
      if (
        acct.enabled &&
        (acct.accessToken ||
          canAutoAuthUpstox ||
          canAutoAuthZerodha ||
          canAutoAuthIndmoney ||
          hasCached)
      ) {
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

    if (acct.broker === 'indmoney') {
      throw new BrokerApiError(
        'indmoney',
        'INDmoney uses automated TOTP login or a direct Access Token instead of OAuth browser redirect.'
      );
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

  async loginZerodhaWithTotp<T extends ZerodhaCredentials>(credentials: T): Promise<T> {
    return this.zerodha.loginWithTotp(credentials);
  }

  async loginIndmoneyWithTotp<T extends IndmoneyCredentials>(credentials: T): Promise<T> {
    return this.indmoney.loginWithTotp(credentials);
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
    } else if (acct.broker === 'upstox') {
      if (!acct.apiKey || !acct.apiSecret) {
        throw new BrokerApiError(
          'upstox',
          'Upstox API Key and API Secret must be saved before exchanging the authorization code.'
        );
      }
      updated = await this.upstox.exchangeAuthCode(acct, params.code ?? '', params.redirectUri);
    } else {
      throw new BrokerApiError(
        'indmoney',
        'INDmoney does not use OAuth callback exchange. Use TOTP login or paste an Access Token.'
      );
    }

    const cleaned: StoredBrokerAccount = {
      ...updated,
      lastLoginError: undefined,
      lastLoginErrorAt: undefined,
    };

    await this.store.update((current) => ({
      ...current,
      brokerAccounts: current.brokerAccounts.map((a) => (a.id === accountId ? cleaned : a)),
      pendingOAuth:
        current.pendingOAuth?.accountId === accountId ? undefined : current.pendingOAuth,
      portfolioCache: undefined,
    }));

    return cleaned;
  }

  async recordAccountLoginFailure(
    accountId: string,
    errorMessage: string,
    isTokenExpired = false
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.store.update((current) => {
      const acct = current.brokerAccounts.find((a) => a.id === accountId);
      if (!acct) return current;

      const updatedAccounts = current.brokerAccounts.map((a) =>
        a.id === accountId
          ? { ...a, lastLoginError: errorMessage, lastLoginErrorAt: now }
          : a
      );

      if (!current.portfolioCache) {
        return {
          ...current,
          brokerAccounts: updatedAccounts,
        };
      }

      const cached = this.getCachedAccountHoldings(current, acct);
      const hasExistingHoldings = Boolean(cached?.holdings.length);
      const prevStatus = current.portfolioCache.brokerStatuses.find(
        (s) => s.accountId === accountId
      );
      const nextStatus: BrokerSyncStatus = {
        accountId: acct.id,
        broker: acct.broker,
        tag: acct.tag,
        userName: acct.userName,
        userId: acct.userId,
        connected: true,
        status: isTokenExpired ? 'token_expired' : 'error',
        holdingsCount: cached?.holdings.length ?? prevStatus?.holdingsCount ?? 0,
        lastSyncedAt: now,
        lastFetchedAt:
          cached?.lastFetchedAt ??
          prevStatus?.lastFetchedAt ??
          (prevStatus?.status === 'ok' ? prevStatus.lastSyncedAt : undefined),
        lastRefreshedAt: acct.lastRefreshedAt,
        usingCachedHoldings: hasExistingHoldings,
        error: errorMessage,
      };

      const existingIdx = current.portfolioCache.brokerStatuses.findIndex(
        (s) => s.accountId === accountId
      );
      const nextBrokerStatuses =
        existingIdx >= 0
          ? current.portfolioCache.brokerStatuses.map((s, idx) =>
              idx === existingIdx ? nextStatus : s
            )
          : [...current.portfolioCache.brokerStatuses, nextStatus];

      return {
        ...current,
        brokerAccounts: updatedAccounts,
        portfolioCache: {
          ...current.portfolioCache,
          brokerStatuses: nextBrokerStatuses,
        },
      };
    });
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
        foreignSummary: {
          totalValue: 0,
          totalInvested: 0,
          totalReturns: 0,
          totalReturnsPct: 0,
          holdingsCount: 0,
        },
        foreignHoldings: [],
        fxRate: data.fxCache ? { ...data.fxCache, isStale: false } : undefined,
        brokerStatuses: [],
      };
    }

    const cachedForeignHoldings = data.portfolioCache?.foreignHoldings ?? [];
    if (
      data.portfolioCache &&
      (data.portfolioCache.holdings.length > 0 || cachedForeignHoldings.length > 0)
    ) {
      const brokerStatuses = (data.portfolioCache.brokerStatuses ?? []).map((status) => ({
        ...status,
        lastFetchedAt:
          status.lastFetchedAt ??
          data.accountHoldingsCache?.[status.accountId]?.lastFetchedAt ??
          (status.status === 'ok'
            ? status.lastSyncedAt ?? data.portfolioCache?.lastSyncedAt
            : undefined),
      }));

      const fxRate =
        cachedForeignHoldings.length > 0 || data.fxCache
          ? await this.fxService.getUsdToInrRate()
          : data.portfolioCache.fxRate;

      const foreignSummary =
        data.portfolioCache.foreignSummary ?? summarizeHoldings(cachedForeignHoldings);
      const summary =
        cachedForeignHoldings.length > 0
          ? combineOverallSummaryInInr(
              data.portfolioCache.holdings,
              cachedForeignHoldings,
              fxRate?.usdToInr ?? data.portfolioCache.fxRate?.usdToInr
            )
          : data.portfolioCache.summary;

      return {
        ...data.portfolioCache,
        connectedBrokers,
        connectedAccounts,
        availableTags,
        summary,
        foreignHoldings: cachedForeignHoldings,
        foreignSummary,
        fxRate: fxRate ?? data.portfolioCache.fxRate,
        brokerStatuses,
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
      await this.updateStoredAccount(
        acct.id,
        {
          ...result.updatedCredentials,
          lastLoginError: undefined,
          lastLoginErrorAt: undefined,
        },
        true
      );
      return {
        refreshedAt: result.updatedCredentials.lastRefreshedAt ?? new Date().toISOString(),
      };
    }

    if (acct.broker === 'indmoney') {
      const result = await this.indmoney.refreshSession(acct);
      await this.updateStoredAccount(
        acct.id,
        {
          ...result.updatedCredentials,
          lastLoginError: undefined,
          lastLoginErrorAt: undefined,
        },
        true
      );
      return {
        refreshedAt: result.updatedCredentials.lastRefreshedAt ?? new Date().toISOString(),
      };
    }

    const result = await this.upstox.refreshSession(acct);
    await this.updateStoredAccount(
      acct.id,
      {
        ...result.updatedCredentials,
        lastLoginError: undefined,
        lastLoginErrorAt: undefined,
      },
      true
    );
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
        foreignSummary: {
          totalValue: 0,
          totalInvested: 0,
          totalReturns: 0,
          totalReturnsPct: 0,
          holdingsCount: 0,
        },
        foreignHoldings: [],
        fxRate: data.fxCache ? { ...data.fxCache, isStale: false } : undefined,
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
    const succeededAccountCache = new Map<string, AccountHoldingsCacheEntry>();
    const failedAccountErrors = new Map<string, string>();
    const now = new Date().toISOString();

    for (const acct of data.brokerAccounts) {
      if (!acct.enabled) continue;
      const canAutoAuth =
        acct.broker === 'upstox'
          ? this.upstox.canRefresh(acct)
          : acct.broker === 'indmoney'
            ? this.indmoney.canRefresh(acct)
            : this.zerodha.hasTotpCredentials(acct);
      const cached = this.getCachedAccountHoldings(data, acct);

      if (!acct.accessToken && !canAutoAuth) {
        if (!cached) continue;
        allRaw.push(...cached.holdings);
        brokerStatuses.push({
          accountId: acct.id,
          broker: acct.broker,
          tag: acct.tag,
          userName: acct.userName,
          userId: acct.userId,
          connected: true,
          status: acct.lastLoginError ? 'error' : 'token_expired',
          holdingsCount: cached.holdings.length,
          lastSyncedAt: now,
          lastFetchedAt: cached.lastFetchedAt,
          lastRefreshedAt: acct.lastRefreshedAt,
          usingCachedHoldings: cached.holdings.length > 0,
          error:
            acct.lastLoginError ||
            'Broker login failed or session expired. Showing previously fetched holdings.',
        });
        continue;
      }

      try {
        const result =
          acct.broker === 'zerodha'
            ? await this.fetchWithAutoRefresh(this.zerodha, acct, (updated) =>
                this.updateStoredAccount(acct.id, {
                  ...acct,
                  ...updated,
                  lastLoginError: undefined,
                  lastLoginErrorAt: undefined,
                })
              )
            : acct.broker === 'indmoney'
              ? await this.fetchWithAutoRefresh(this.indmoney, acct, (updated) =>
                  this.updateStoredAccount(acct.id, {
                    ...acct,
                    ...updated,
                    lastLoginError: undefined,
                    lastLoginErrorAt: undefined,
                  })
                )
              : await this.fetchWithAutoRefresh(this.upstox, acct, (updated) =>
                  this.updateStoredAccount(acct.id, {
                    ...acct,
                    ...updated,
                    lastLoginError: undefined,
                    lastLoginErrorAt: undefined,
                  })
                );

        allRaw.push(...result.holdings);
        succeededAccountCache.set(acct.id, {
          accountId: acct.id,
          broker: acct.broker,
          tag: acct.tag,
          holdings: result.holdings,
          lastFetchedAt: now,
        });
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
          lastFetchedAt: now,
          lastRefreshedAt: result.refreshedAt ?? acct.lastRefreshedAt,
          usingCachedHoldings: false,
        });
      } catch (err) {
        const errorMessage = (err as Error).message;
        failedAccountErrors.set(acct.id, errorMessage);
        if (cached) {
          allRaw.push(...cached.holdings);
        }
        brokerStatuses.push({
          accountId: acct.id,
          broker: acct.broker,
          tag: acct.tag,
          userName: acct.userName,
          userId: acct.userId,
          connected: true,
          status: err instanceof BrokerTokenExpiredError ? 'token_expired' : 'error',
          holdingsCount: cached?.holdings.length ?? 0,
          lastSyncedAt: now,
          lastFetchedAt: cached?.lastFetchedAt,
          lastRefreshedAt: acct.lastRefreshedAt,
          usingCachedHoldings: Boolean(cached?.holdings.length),
          error: errorMessage,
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
        lastFetchedAt: now,
        usingCachedHoldings: false,
      });
    }

    const domesticRaw = allRaw.filter((h) => (h.currency ?? 'INR') === 'INR');
    const foreignRaw = allRaw.filter((h) => h.currency === 'USD');

    const holdings = aggregateHoldings(domesticRaw);
    const foreignHoldings = aggregateHoldings(foreignRaw);
    const foreignSummary = summarizeHoldings(foreignHoldings);

    const fxRate =
      foreignHoldings.length > 0 || data.fxCache
        ? await this.fxService.getUsdToInrRate(false, 15 * 60 * 1000)
        : undefined;

    const summary = combineOverallSummaryInInr(holdings, foreignHoldings, fxRate?.usdToInr);

    const snapshot: PortfolioSnapshot = {
      connectedBrokers,
      connectedAccounts,
      availableTags,
      summary,
      holdings,
      foreignSummary,
      foreignHoldings,
      fxRate,
      brokerStatuses,
      lastSyncedAt: now,
    };

    await this.store.update((current) => {
      const nextHoldingsCache: Record<string, AccountHoldingsCacheEntry> = {
        ...(current.accountHoldingsCache ?? {}),
      };
      for (const [acctId, entry] of succeededAccountCache.entries()) {
        nextHoldingsCache[acctId] = entry;
      }

      const nextAccounts = current.brokerAccounts.map((a) => {
        if (succeededAccountCache.has(a.id)) {
          return {
            ...a,
            lastLoginError: undefined,
            lastLoginErrorAt: undefined,
          };
        }
        const failMsg = failedAccountErrors.get(a.id);
        if (failMsg) {
          return {
            ...a,
            lastLoginError: failMsg,
            lastLoginErrorAt: now,
          };
        }
        return a;
      });

      return {
        ...current,
        brokerAccounts: nextAccounts,
        accountHoldingsCache: nextHoldingsCache,
        portfolioCache: snapshot,
      };
    });

    return snapshot;
  }
}
