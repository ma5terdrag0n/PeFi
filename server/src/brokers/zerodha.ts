import {
  KiteConnect,
  type Connect,
  type KiteConnectParams,
  type MFHolding,
  type PortfolioHolding,
} from 'kiteconnect';
import type { BrokerHoldingRaw, ZerodhaCredentials } from '../types/index.js';
import {
  BrokerApiError,
  BrokerTokenExpiredError,
  type BrokerAdapter,
  type RefreshResult,
} from './types.js';

interface KiteErrorShape {
  status?: string;
  message?: string;
  error_type?: string;
}

export type KiteClientFactory = (params: KiteConnectParams) => Connect;

const defaultKiteFactory: KiteClientFactory = (params) => new KiteConnect(params);

export class ZerodhaAdapter implements BrokerAdapter<ZerodhaCredentials> {
  readonly id = 'zerodha' as const;
  readonly displayName = 'Zerodha Kite';

  constructor(private readonly createKiteClient: KiteClientFactory = defaultKiteFactory) {}

  private buildClient(credentials: ZerodhaCredentials): {
    kc: Connect;
    wasTokenExpired: () => boolean;
  } {
    let tokenExpired = false;
    const kc = this.createKiteClient({
      api_key: credentials.apiKey,
      access_token: credentials.accessToken || undefined,
    });
    if (credentials.accessToken) {
      kc.setAccessToken(credentials.accessToken);
    }
    kc.setSessionExpiryHook(() => {
      tokenExpired = true;
    });
    return {
      kc,
      wasTokenExpired: () => tokenExpired,
    };
  }

  private toBrokerError(err: unknown, wasTokenExpired: boolean, fallback: string): Error {
    const kiteErr = (typeof err === 'object' && err !== null ? err : {}) as KiteErrorShape;
    const message =
      kiteErr.message || (err instanceof Error ? err.message : fallback);

    if (wasTokenExpired || kiteErr.error_type === 'TokenException') {
      return new BrokerTokenExpiredError(
        'zerodha',
        message || 'Zerodha access token is expired or invalid.'
      );
    }

    return new BrokerApiError('zerodha', message || fallback);
  }

  getLoginUrl(apiKey: string): string {
    if (!apiKey.trim()) {
      throw new BrokerApiError('zerodha', 'Zerodha API Key is required to generate a login URL.');
    }
    const kc = this.createKiteClient({ api_key: apiKey.trim() });
    return kc.getLoginURL();
  }

  async exchangeRequestToken<T extends ZerodhaCredentials>(
    credentials: T,
    requestToken: string
  ): Promise<T> {
    if (!credentials.apiKey || !credentials.apiSecret) {
      throw new BrokerApiError(
        'zerodha',
        'Zerodha API Key and API Secret are required to exchange request_token.'
      );
    }
    if (!requestToken.trim()) {
      throw new BrokerApiError('zerodha', 'Zerodha request_token is required.');
    }

    // Per KiteConnect web-app guidance, initialise a fresh Kite client per request
    const kc = this.createKiteClient({ api_key: credentials.apiKey });
    try {
      const session = await kc.generateSession(requestToken.trim(), credentials.apiSecret);
      const now = new Date().toISOString();
      return {
        ...credentials,
        enabled: true,
        accessToken: session.access_token,
        refreshToken: session.refresh_token || credentials.refreshToken,
        requestToken: undefined,
        userId: session.user_id || credentials.userId,
        userName: session.user_name || credentials.userName,
        lastRefreshedAt: now,
        updatedAt: now,
      };
    } catch (err) {
      throw this.toBrokerError(err, false, 'Zerodha session exchange failed.');
    }
  }

  async fetchHoldings(credentials: ZerodhaCredentials): Promise<BrokerHoldingRaw[]> {
    if (!credentials.apiKey || !credentials.accessToken) {
      throw new BrokerApiError('zerodha', 'Zerodha API key and access token are required.');
    }

    const accountId = credentials.id ?? 'zerodha';
    const tag = credentials.tag ?? 'Default';
    const { kc, wasTokenExpired } = this.buildClient(credentials);

    let equityData: PortfolioHolding[];
    try {
      equityData = await kc.getHoldings();
    } catch (err) {
      throw this.toBrokerError(err, wasTokenExpired(), 'Failed to fetch Zerodha holdings.');
    }

    let mfData: MFHolding[] = [];
    try {
      mfData = await kc.getMFHoldings();
    } catch (err) {
      const mapped = this.toBrokerError(
        err,
        wasTokenExpired(),
        'Failed to fetch Zerodha mutual fund holdings.'
      );
      if (mapped instanceof BrokerTokenExpiredError) {
        throw mapped;
      }
      // Some Kite accounts do not have Coin / MF enabled; ignore non-auth MF errors.
      mfData = [];
    }

    const equities: BrokerHoldingRaw[] = (equityData ?? [])
      .map((item) => {
        const quantity = item.quantity ?? 0;
        const averagePrice = item.average_price ?? 0;
        const lastPrice = item.last_price ?? 0;
        const invested = quantity * averagePrice;
        const current = quantity * lastPrice;
        const returns = current - invested;
        const returnsPct = invested > 0 ? (returns / invested) * 100 : 0;

        return {
          accountId,
          broker: 'zerodha' as const,
          tag,
          symbol: item.tradingsymbol,
          name: item.tradingsymbol,
          isin: item.isin,
          assetType: 'STOCK' as const,
          quantity,
          averagePrice,
          lastPrice,
          invested,
          current,
          returns,
          returnsPct,
          dayChange: item.day_change,
          dayChangePct: item.day_change_percentage,
        };
      })
      .filter((h) => h.quantity > 0 || h.current > 0);

    const mutualFunds: BrokerHoldingRaw[] = (mfData ?? [])
      .map((item) => {
        const quantity = item.quantity ?? 0;
        const averagePrice = item.average_price ?? 0;
        const lastPrice = item.last_price ?? 0;
        const invested = quantity * averagePrice;
        const current = quantity * lastPrice;
        const returns = current - invested;
        const returnsPct = invested > 0 ? (returns / invested) * 100 : 0;

        return {
          accountId,
          broker: 'zerodha' as const,
          tag,
          symbol: item.tradingsymbol || item.fund,
          name: item.fund,
          // In Kite MF holdings, tradingsymbol holds the scheme ISIN.
          isin: item.tradingsymbol || undefined,
          assetType: 'MUTUAL_FUND' as const,
          quantity,
          averagePrice,
          lastPrice,
          invested,
          current,
          returns,
          returnsPct,
        };
      })
      .filter((h) => h.quantity > 0 || h.current > 0);

    return [...equities, ...mutualFunds];
  }

  canRefresh(credentials: ZerodhaCredentials): boolean {
    return Boolean(
      credentials.apiKey &&
        credentials.apiSecret &&
        (credentials.refreshToken || credentials.requestToken)
    );
  }

  async refreshSession<T extends ZerodhaCredentials>(
    credentials: T
  ): Promise<RefreshResult<T>> {
    if (!credentials.apiKey || !credentials.apiSecret) {
      throw new BrokerApiError(
        'zerodha',
        'API Key and API Secret are required to refresh a Zerodha token.'
      );
    }

    const kc = this.createKiteClient({
      api_key: credentials.apiKey,
      access_token: credentials.accessToken || undefined,
    });

    if (credentials.refreshToken) {
      try {
        const session = await kc.renewAccessToken(
          credentials.refreshToken,
          credentials.apiSecret
        );
        const now = new Date().toISOString();
        return {
          refreshed: true,
          updatedCredentials: {
            ...credentials,
            accessToken: session.access_token,
            refreshToken: session.refresh_token || credentials.refreshToken,
            userId: session.user_id || credentials.userId,
            userName: session.user_name || credentials.userName,
            lastRefreshedAt: now,
            updatedAt: now,
          },
        };
      } catch (err) {
        throw this.toBrokerError(err, false, 'Zerodha token refresh failed.');
      }
    }

    if (credentials.requestToken) {
      const updatedCredentials = await this.exchangeRequestToken(
        credentials,
        credentials.requestToken
      );
      return {
        refreshed: true,
        updatedCredentials,
      };
    }

    throw new BrokerApiError(
      'zerodha',
      'Provide a Refresh Token or Request Token (with API Secret) in Settings to refresh Zerodha.'
    );
  }
}
