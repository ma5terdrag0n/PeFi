import type { BrokerHoldingRaw, IndmoneyCredentials } from '../types/index.js';
import { generateTotp } from './totp.js';
import {
  BrokerApiError,
  BrokerTokenExpiredError,
  type BrokerAdapter,
  type RefreshResult,
} from './types.js';

const INDMONEY_GENERATE_TOKEN_URL = 'https://api.indmoney.com/generate/token';
const INDSTOCKS_BASE_URL = 'https://api.indstocks.com';
const INDMONEY_GLOBAL_BASE_URL = 'https://api.indmoney.com/global';
const MAX_QUOTE_SCRIP_CODES = 1000;
const GLOBAL_PORTFOLIO_PAGE_LIMIT = 10;
const MAX_GLOBAL_PORTFOLIO_PAGES = 50;

interface IndstocksErrorEnvelope {
  status?: string;
  message?: string;
  error_type?: string;
  error_code?: string;
  error?: string;
  debug_info?: string;
}

interface IndmoneyGenerateTokenResponse {
  token?: string;
  expires_in?: number;
  message?: string;
}

interface IndstocksProfileResponse extends IndstocksErrorEnvelope {
  data?: {
    user_id?: string;
    first_name?: string;
    last_name?: string;
    email?: string;
  };
}

interface IndstocksHoldingItem {
  security_id?: string;
  symbol?: string;
  isin?: string;
  total_qty?: number;
  used_qty?: number;
  avg_price?: number;
  t1_qty?: number;
  t1_avg_price?: number;
  dp_qty?: number;
  dp_avg_price?: number;
}

interface IndstocksHoldingsResponse extends IndstocksErrorEnvelope {
  data?: IndstocksHoldingItem[];
}

interface IndstocksQuoteItem {
  live_price?: number;
  day_change?: number;
  day_change_percentage?: number;
  prev_close?: number;
}

interface IndstocksQuotesResponse extends IndstocksErrorEnvelope {
  data?: Record<string, IndstocksQuoteItem>;
  errors?: Record<string, { error_code?: string; message?: string }>;
}

interface IndmoneyGlobalHoldingItem {
  security_id?: string;
  symbol?: string;
  quantity?: number;
  avg_price?: number;
  invested_amount?: number | null;
  is_active?: boolean;
  updated_at?: string;
}

interface IndmoneyGlobalPortfolioResponse extends IndstocksErrorEnvelope {
  data?: {
    holdings?: IndmoneyGlobalHoldingItem[];
    limit?: number;
    offset?: number;
    next_offset?: number;
    has_more?: boolean;
  };
}

interface IndmoneyGlobalLtpItem {
  security_id?: string;
  symbol?: string;
  live_price?: number;
  session?: string;
}

interface IndmoneyGlobalLtpResponse extends IndstocksErrorEnvelope {
  data?: Record<string, IndmoneyGlobalLtpItem>;
}

async function readJsonSafe<T>(response: Response): Promise<T & IndstocksErrorEnvelope> {
  const rawText = await response.text();
  if (!rawText) return {} as T & IndstocksErrorEnvelope;
  try {
    return JSON.parse(rawText) as T & IndstocksErrorEnvelope;
  } catch {
    return { message: rawText } as T & IndstocksErrorEnvelope;
  }
}

function isTokenError(status: number, body: IndstocksErrorEnvelope): boolean {
  if (status === 401 || status === 403) return true;
  if (body.error_type === 'TokenException' || body.error_code === 'TokenException') {
    return true;
  }
  const msg = (body.message || body.error || '').toLowerCase();
  return msg.includes('tokenexception') || msg.includes('invalid token') || msg.includes('token expired');
}

function isGlobalTokenError(status: number, body: IndstocksErrorEnvelope): boolean {
  if (status === 401) return true;
  if (body.error_type === 'TokenException' || body.error_code === 'TokenException') {
    return true;
  }
  const msg = (body.message || body.error || '').toLowerCase();
  return msg.includes('tokenexception') || msg.includes('invalid token') || msg.includes('token expired');
}

function extractApiErrorMessage(body: IndstocksErrorEnvelope, status: number, fallback: string): string {
  return body.message || body.error || body.debug_info || (status ? `${fallback} (HTTP ${status})` : fallback);
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export class IndmoneyAdapter implements BrokerAdapter<IndmoneyCredentials> {
  readonly id = 'indmoney' as const;
  readonly displayName = 'INDmoney';

  constructor(
    private readonly fetchImpl: FetchLike = (...args) => globalThis.fetch(...args)
  ) {}

  hasTotpCredentials(credentials: IndmoneyCredentials): boolean {
    return Boolean(
      credentials.apiKey?.trim() &&
        credentials.pin?.trim() &&
        credentials.totpSecret?.trim()
    );
  }

  private async fetchQuotesByPrefix(
    accessToken: string,
    prefix: 'NSE' | 'BSE',
    securityIds: string[]
  ): Promise<Map<string, IndstocksQuoteItem>> {
    const results = new Map<string, IndstocksQuoteItem>();
    if (securityIds.length === 0) return results;

    for (const batch of chunkArray(securityIds, MAX_QUOTE_SCRIP_CODES)) {
      const scripCodes = batch.map((id) => `${prefix}_${id}`).join(',');
      const url = `${INDSTOCKS_BASE_URL}/market/quotes/full?scrip-codes=${encodeURIComponent(
        scripCodes
      )}`;

      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method: 'GET',
          headers: {
            Authorization: accessToken,
          },
        });
      } catch {
        // Non-auth network errors during quote lookup should not drop holdings; fall back to avg_price.
        continue;
      }

      const body = await readJsonSafe<IndstocksQuotesResponse>(response);
      if (!response.ok || body.status === 'error') {
        if (isTokenError(response.status, body)) {
          throw new BrokerTokenExpiredError(
            'indmoney',
            extractApiErrorMessage(body, response.status, 'INDmoney access token is expired or invalid.')
          );
        }
        // Gracefully ignore non-auth quote errors (e.g. partial market data outage or 400 when none match NSE).
        continue;
      }

      const dataMap = body.data ?? {};
      for (const id of batch) {
        const quote = dataMap[`${prefix}_${id}`];
        if (quote && typeof quote.live_price === 'number' && quote.live_price > 0) {
          results.set(id, quote);
        }
      }
    }

    return results;
  }

  private async fetchGlobalLtpQuotes(
    accessToken: string,
    securityIds: string[]
  ): Promise<Map<string, number>> {
    const prices = new Map<string, number>();
    if (securityIds.length === 0) return prices;

    for (const batch of chunkArray(securityIds, MAX_QUOTE_SCRIP_CODES)) {
      const url = `${INDMONEY_GLOBAL_BASE_URL}/v1/market/quotes/ltp?security_ids=${encodeURIComponent(
        batch.join(',')
      )}`;
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method: 'GET',
          headers: {
            Authorization: accessToken,
          },
        });
      } catch {
        continue;
      }

      const body = await readJsonSafe<IndmoneyGlobalLtpResponse>(response);
      if (!response.ok || body.status === 'error') {
        if (isGlobalTokenError(response.status, body)) {
          throw new BrokerTokenExpiredError(
            'indmoney',
            extractApiErrorMessage(body, response.status, 'INDmoney access token is expired or invalid.')
          );
        }
        continue;
      }

      const dataMap = body.data ?? {};
      for (const id of batch) {
        const quote = dataMap[id];
        if (quote && typeof quote.live_price === 'number' && quote.live_price > 0) {
          prices.set(id, quote.live_price);
        }
      }
    }

    return prices;
  }

  private async fetchGlobalHoldings(
    accessToken: string,
    accountId: string,
    tag: string
  ): Promise<BrokerHoldingRaw[]> {
    const rawItems: IndmoneyGlobalHoldingItem[] = [];
    let offset = 0;

    for (let page = 0; page < MAX_GLOBAL_PORTFOLIO_PAGES; page += 1) {
      const url = `${INDMONEY_GLOBAL_BASE_URL}/v1/portfolio?is_active=true&limit=${GLOBAL_PORTFOLIO_PAGE_LIMIT}&offset=${offset}`;
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method: 'GET',
          headers: {
            Authorization: accessToken,
            'Content-Type': 'application/json',
          },
        });
      } catch {
        return [];
      }

      const body = await readJsonSafe<IndmoneyGlobalPortfolioResponse>(response);
      if (!response.ok || body.status === 'error') {
        if (isGlobalTokenError(response.status, body)) {
          throw new BrokerTokenExpiredError(
            'indmoney',
            extractApiErrorMessage(body, response.status, 'INDmoney access token is expired or invalid.')
          );
        }
        // Account may not have US/Global stocks enabled; ignore non-token errors.
        return [];
      }

      const pageHoldings = body.data?.holdings ?? [];
      rawItems.push(...pageHoldings);

      const hasMore = Boolean(body.data?.has_more);
      const nextOffset = body.data?.next_offset;
      if (
        !hasMore ||
        typeof nextOffset !== 'number' ||
        nextOffset <= offset ||
        pageHoldings.length === 0
      ) {
        break;
      }
      offset = nextOffset;
    }

    const activeItems = rawItems.filter((item) => Number(item.quantity ?? 0) > 0);
    if (activeItems.length === 0) return [];

    const uniqueSecurityIds = Array.from(
      new Set(
        activeItems
          .map((item) => item.security_id?.trim())
          .filter((id): id is string => Boolean(id))
      )
    );
    const livePrices = await this.fetchGlobalLtpQuotes(accessToken, uniqueSecurityIds);

    return activeItems
      .map((item) => {
        const securityId = item.security_id?.trim() ?? '';
        const quantity = Number(item.quantity ?? 0);
        const averagePrice = Number(item.avg_price ?? 0);
        const livePrice = securityId ? livePrices.get(securityId) : undefined;
        const lastPrice = livePrice && livePrice > 0 ? livePrice : averagePrice;
        const invested =
          item.invested_amount != null ? Number(item.invested_amount) : quantity * averagePrice;
        const current = quantity * lastPrice;
        const returns = current - invested;
        const returnsPct = invested > 0 ? (returns / invested) * 100 : 0;
        const symbol = item.symbol?.trim() || securityId || 'UNKNOWN';

        return {
          accountId,
          broker: 'indmoney' as const,
          tag,
          symbol,
          name: symbol,
          assetType: 'STOCK' as const,
          currency: 'USD' as const,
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
  }

  private async fetchProfileMetadata(
    accessToken: string
  ): Promise<{ userId?: string; userName?: string }> {
    try {
      const response = await this.fetchImpl(`${INDSTOCKS_BASE_URL}/user/profile`, {
        method: 'GET',
        headers: {
          Authorization: accessToken,
          'Content-Type': 'application/json',
        },
      });
      if (!response.ok) return {};
      const body = await readJsonSafe<IndstocksProfileResponse>(response);
      if (body.status !== 'success' || !body.data) return {};
      const fullName = [body.data.first_name?.trim(), body.data.last_name?.trim()]
        .filter(Boolean)
        .join(' ');
      return {
        userId: body.data.user_id?.trim() || undefined,
        userName: fullName || undefined,
      };
    } catch {
      return {};
    }
  }

  async loginWithTotp<T extends IndmoneyCredentials>(credentials: T): Promise<T> {
    const apiKey = credentials.apiKey?.trim();
    const pin = credentials.pin?.trim();
    const totpSecret = credentials.totpSecret?.trim();

    if (!apiKey) {
      throw new BrokerApiError('indmoney', 'INDmoney Client ID (x-api-key) is required for TOTP login.');
    }
    if (!pin) {
      throw new BrokerApiError('indmoney', 'INDmoney MPIN is required for TOTP login.');
    }
    if (!totpSecret) {
      throw new BrokerApiError('indmoney', 'INDmoney TOTP secret is required for TOTP login.');
    }

    const totpCode = generateTotp(totpSecret, Date.now(), 30, 'indmoney');

    let response: Response;
    try {
      response = await this.fetchImpl(INDMONEY_GENERATE_TOKEN_URL, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mpin: pin,
          totp: totpCode,
        }),
      });
    } catch (err) {
      throw new BrokerApiError(
        'indmoney',
        `INDmoney TOTP token request failed: ${(err as Error).message}`
      );
    }

    const data = await readJsonSafe<IndmoneyGenerateTokenResponse>(response);
    const token = data.token?.trim();

    if (!response.ok || !token) {
      throw new BrokerApiError(
        'indmoney',
        data.message || `INDmoney TOTP token generation failed with status ${response.status}.`,
        response.status || 400
      );
    }

    const profile = await this.fetchProfileMetadata(token);
    const now = new Date().toISOString();

    return {
      ...credentials,
      enabled: true,
      accessToken: token,
      userId: profile.userId || credentials.userId,
      userName: profile.userName || credentials.userName,
      lastRefreshedAt: now,
      updatedAt: now,
    };
  }

  async fetchHoldings(credentials: IndmoneyCredentials): Promise<BrokerHoldingRaw[]> {
    const accessToken = credentials.accessToken?.trim();
    if (!accessToken) {
      throw new BrokerApiError('indmoney', 'INDmoney access token is required.');
    }

    const accountId = credentials.id ?? 'indmoney';
    const tag = credentials.tag ?? 'Default';

    let response: Response;
    try {
      response = await this.fetchImpl(`${INDSTOCKS_BASE_URL}/portfolio/holdings`, {
        method: 'GET',
        headers: {
          Authorization: accessToken,
          'Content-Type': 'application/json',
        },
      });
    } catch (err) {
      throw new BrokerApiError(
        'indmoney',
        `Failed to fetch INDmoney holdings: ${(err as Error).message}`
      );
    }

    const body = await readJsonSafe<IndstocksHoldingsResponse>(response);
    if (!response.ok || body.status === 'error') {
      const msg = extractApiErrorMessage(body, response.status, 'Failed to fetch INDmoney holdings.');
      if (isTokenError(response.status, body)) {
        throw new BrokerTokenExpiredError('indmoney', msg);
      }
      throw new BrokerApiError('indmoney', msg, response.status || 400);
    }

    const rawItems = (body.data ?? []).filter((item) => {
      const qty = item.total_qty ?? (item.t1_qty ?? 0) + (item.dp_qty ?? 0);
      return qty > 0;
    });

    const uniqueSecurityIds = Array.from(
      new Set(
        rawItems
          .map((item) => item.security_id?.trim())
          .filter((id): id is string => Boolean(id))
      )
    );

    const nseQuotes = await this.fetchQuotesByPrefix(accessToken, 'NSE', uniqueSecurityIds);
    const missingForBse = uniqueSecurityIds.filter((id) => !nseQuotes.has(id));
    const bseQuotes = await this.fetchQuotesByPrefix(accessToken, 'BSE', missingForBse);

    const indianHoldings = rawItems
      .map((item) => {
        const securityId = item.security_id?.trim() ?? '';
        const quantity = item.total_qty ?? (item.t1_qty ?? 0) + (item.dp_qty ?? 0);
        const averagePrice = item.avg_price ?? 0;
        const quote = (securityId ? nseQuotes.get(securityId) ?? bseQuotes.get(securityId) : undefined);
        const lastPrice =
          quote && typeof quote.live_price === 'number' && quote.live_price > 0
            ? quote.live_price
            : averagePrice;
        const invested = quantity * averagePrice;
        const current = quantity * lastPrice;
        const returns = current - invested;
        const returnsPct = invested > 0 ? (returns / invested) * 100 : 0;
        const symbol = item.symbol?.trim() || item.isin?.trim() || securityId || 'UNKNOWN';

        return {
          accountId,
          broker: 'indmoney' as const,
          tag,
          symbol,
          name: symbol,
          isin: item.isin?.trim() || undefined,
          assetType: 'STOCK' as const,
          currency: 'INR' as const,
          quantity,
          averagePrice,
          lastPrice,
          invested,
          current,
          returns,
          returnsPct,
          dayChange: quote?.day_change,
          dayChangePct: quote?.day_change_percentage,
        };
      })
      .filter((h) => h.quantity > 0 || h.current > 0);

    const globalHoldings = await this.fetchGlobalHoldings(accessToken, accountId, tag);
    return [...indianHoldings, ...globalHoldings];
  }

  canRefresh(credentials: IndmoneyCredentials): boolean {
    return this.hasTotpCredentials(credentials);
  }

  async refreshSession<T extends IndmoneyCredentials>(
    credentials: T
  ): Promise<RefreshResult<T>> {
    if (this.hasTotpCredentials(credentials)) {
      const updatedCredentials = await this.loginWithTotp(credentials);
      return {
        refreshed: true,
        updatedCredentials,
      };
    }

    throw new BrokerApiError(
      'indmoney',
      'INDmoney access tokens expire daily at 07:00 IST — provide Client ID, MPIN & TOTP Secret for auto-refresh, or paste a fresh Access Token in Settings.'
    );
  }
}
