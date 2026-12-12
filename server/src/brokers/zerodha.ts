import {
  KiteConnect,
  type Connect,
  type KiteConnectParams,
  type MFHolding,
  type PortfolioHolding,
} from 'kiteconnect';
import type { BrokerHoldingRaw, ZerodhaCredentials } from '../types/index.js';
import { generateTotp } from './totp.js';
import {
  BrokerApiError,
  BrokerTokenExpiredError,
  type BrokerAdapter,
  type RefreshResult,
} from './types.js';

const KITE_WEB_LOGIN_URL = 'https://kite.zerodha.com/api/login';
const KITE_WEB_TWOFA_URL = 'https://kite.zerodha.com/api/twofa';
const MAX_OAUTH_REDIRECTS = 10;

interface KiteErrorShape {
  status?: string;
  message?: string;
  error_type?: string;
}

interface KiteWebApiResponse {
  status?: string;
  message?: string;
  data?: {
    request_id?: string;
  };
}

class SimpleCookieJar {
  private readonly cookies = new Map<string, string>();

  collect(response: Response): void {
    const headers = response.headers as Headers & { getSetCookie?: () => string[] };
    const hasGetSetCookie = typeof headers.getSetCookie === 'function';
    const rawHeaders = hasGetSetCookie
      ? headers.getSetCookie!()
      : headers.get('set-cookie')
        ? [headers.get('set-cookie')!]
        : [];

    for (const raw of rawHeaders) {
      const entries = hasGetSetCookie
        ? [raw]
        : raw.split(/,(?=\s*[^;=,\s]+=[^;]*)/);
      for (const entry of entries) {
        const pair = entry.split(';', 1)[0]?.trim();
        if (!pair) continue;
        const eqIdx = pair.indexOf('=');
        if (eqIdx <= 0) continue;
        const name = pair.slice(0, eqIdx).trim();
        const value = pair.slice(eqIdx + 1).trim();
        if (name) {
          this.cookies.set(name, value);
        }
      }
    }
  }

  toHeader(): string {
    return Array.from(this.cookies.entries())
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
  }
}

async function readKiteWebJson(response: Response): Promise<KiteWebApiResponse> {
  const rawText = await response.text();
  if (!rawText) return {};
  try {
    return JSON.parse(rawText) as KiteWebApiResponse;
  } catch {
    return { message: rawText };
  }
}

function extractRequestTokenFromRedirect(rawUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  const status = parsed.searchParams.get('status')?.trim();
  const requestToken = parsed.searchParams.get('request_token')?.trim();

  if (requestToken) {
    if (status && status !== 'success') {
      throw new BrokerApiError('zerodha', `Zerodha login returned status "${status}".`);
    }
    return requestToken;
  }

  if (status === 'error' || status === 'cancelled') {
    throw new BrokerApiError('zerodha', `Zerodha login returned status "${status}".`);
  }

  return null;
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

  hasTotpCredentials(credentials: ZerodhaCredentials): boolean {
    return Boolean(
      credentials.apiKey?.trim() &&
        credentials.apiSecret?.trim() &&
        credentials.userId?.trim() &&
        credentials.password &&
        credentials.totpSecret?.trim()
    );
  }

  async loginWithTotp<T extends ZerodhaCredentials>(credentials: T): Promise<T> {
    const apiKey = credentials.apiKey?.trim();
    const apiSecret = credentials.apiSecret?.trim();
    const userId = credentials.userId?.trim();
    const password = credentials.password;
    const totpSecret = credentials.totpSecret?.trim();

    if (!apiKey || !apiSecret) {
      throw new BrokerApiError(
        'zerodha',
        'Zerodha API Key and API Secret are required for TOTP login.'
      );
    }
    if (!userId) {
      throw new BrokerApiError('zerodha', 'Zerodha User ID is required for TOTP login.');
    }
    if (!password) {
      throw new BrokerApiError('zerodha', 'Zerodha Password is required for TOTP login.');
    }
    if (!totpSecret) {
      throw new BrokerApiError('zerodha', 'Zerodha TOTP secret is required for TOTP login.');
    }

    const jar = new SimpleCookieJar();

    let loginRes: Response;
    try {
      loginRes = await fetch(KITE_WEB_LOGIN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Kite-Version': '3',
        },
        body: new URLSearchParams({
          user_id: userId,
          password,
        }).toString(),
      });
    } catch (err) {
      throw new BrokerApiError(
        'zerodha',
        `Zerodha login request failed: ${(err as Error).message}`
      );
    }

    jar.collect(loginRes);
    const loginData = await readKiteWebJson(loginRes);
    const requestId = loginData.data?.request_id?.trim();

    if (!loginRes.ok || loginData.status !== 'success' || !requestId) {
      throw new BrokerApiError(
        'zerodha',
        loginData.message || `Zerodha login failed with status ${loginRes.status}.`,
        loginRes.status || 400
      );
    }

    const totpCode = generateTotp(totpSecret, Date.now(), 30, 'zerodha');
    const twofaHeaders: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Kite-Version': '3',
    };
    const cookieAfterLogin = jar.toHeader();
    if (cookieAfterLogin) {
      twofaHeaders.Cookie = cookieAfterLogin;
    }

    let twofaRes: Response;
    try {
      twofaRes = await fetch(KITE_WEB_TWOFA_URL, {
        method: 'POST',
        headers: twofaHeaders,
        body: new URLSearchParams({
          user_id: userId,
          request_id: requestId,
          twofa_value: totpCode,
          twofa_type: 'totp',
          skip_session: 'true',
        }).toString(),
      });
    } catch (err) {
      throw new BrokerApiError(
        'zerodha',
        `Zerodha TOTP verification request failed: ${(err as Error).message}`
      );
    }

    jar.collect(twofaRes);
    const twofaData = await readKiteWebJson(twofaRes);

    if (!twofaRes.ok || twofaData.status !== 'success') {
      throw new BrokerApiError(
        'zerodha',
        twofaData.message || `Zerodha TOTP verification failed with status ${twofaRes.status}.`,
        twofaRes.status || 400
      );
    }

    let currentUrl = this.getLoginUrl(apiKey);
    let requestToken: string | null = null;

    for (let hop = 0; hop < MAX_OAUTH_REDIRECTS; hop += 1) {
      const headers: Record<string, string> = {};
      const cookieHeader = jar.toHeader();
      if (cookieHeader) {
        headers.Cookie = cookieHeader;
      }

      let navRes: Response;
      try {
        navRes = await fetch(currentUrl, {
          method: 'GET',
          headers,
          redirect: 'manual',
        });
      } catch (err) {
        throw new BrokerApiError(
          'zerodha',
          `Zerodha OAuth redirect failed: ${(err as Error).message}`
        );
      }

      jar.collect(navRes);

      const location = navRes.headers.get('location');
      if (location) {
        const nextUrl = new URL(location, currentUrl).toString();
        requestToken = extractRequestTokenFromRedirect(nextUrl);
        if (requestToken) {
          break;
        }
        currentUrl = nextUrl;
        continue;
      }

      if (navRes.url) {
        requestToken = extractRequestTokenFromRedirect(navRes.url);
        if (requestToken) {
          break;
        }
      }

      break;
    }

    if (!requestToken) {
      throw new BrokerApiError(
        'zerodha',
        'Zerodha did not redirect with a request_token. Ensure your Kite app Redirect URL is configured and complete one interactive browser login if this app has not been authorized yet.'
      );
    }

    return this.exchangeRequestToken({ ...credentials, userId }, requestToken);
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
        (credentials.refreshToken ||
          credentials.requestToken ||
          this.hasTotpCredentials(credentials))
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
        if (!this.hasTotpCredentials(credentials)) {
          throw this.toBrokerError(err, false, 'Zerodha token refresh failed.');
        }
      }
    }

    if (this.hasTotpCredentials(credentials)) {
      const updatedCredentials = await this.loginWithTotp(credentials);
      return {
        refreshed: true,
        updatedCredentials,
      };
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
      'Provide TOTP credentials, a Refresh Token, or a Request Token (with API Secret) in Settings to refresh Zerodha.'
    );
  }
}
