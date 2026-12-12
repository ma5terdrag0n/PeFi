import UpstoxClient, {
  type UpstoxGetHoldingsResponse,
  type UpstoxGetMutualFundHoldingsResponse,
  type UpstoxSdkError,
  type UpstoxTokenResponse,
} from 'upstox-js-sdk';
import type { BrokerHoldingRaw, UpstoxCredentials } from '../types/index.js';
import { generateTotp } from './totp.js';
import {
  BrokerApiError,
  BrokerTokenExpiredError,
  type BrokerAdapter,
  type RefreshResult,
} from './types.js';

const UPSTOX_API_VERSION = '2.0';
const UPSTOX_AUTH_DIALOG_URL = 'https://api.upstox.com/v2/login/authorization/dialog';
const UPSTOX_TOTP_TOKEN_URL = 'https://api.upstox.com/v2/totp-login/authorization/token';

interface UpstoxTotpTokenApiResponse {
  access_token?: string;
  user_id?: string;
  user_name?: string;
  message?: string;
  errors?: Array<{ message?: string; errorCode?: string }>;
  data?: {
    access_token?: string;
    user_id?: string;
    user_name?: string;
  };
}

export interface UpstoxSdkClientBundle {
  getHoldings(): Promise<UpstoxGetHoldingsResponse>;
  getMutualFundHoldings(): Promise<UpstoxGetMutualFundHoldingsResponse>;
  exchangeToken(opts: {
    code?: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    grantType: string;
  }): Promise<UpstoxTokenResponse>;
}

export type UpstoxClientFactory = (accessToken?: string) => UpstoxSdkClientBundle;

function extractUpstoxErrorMessage(err: unknown, fallback: string): {
  message: string;
  status?: number;
} {
  if (!err || typeof err !== 'object') {
    return { message: fallback };
  }
  const sdkErr = err as UpstoxSdkError;
  const bodyMsg =
    sdkErr.response?.body?.errors?.[0]?.message ||
    sdkErr.response?.body?.message;

  let textMsg: string | undefined;
  if (!bodyMsg && sdkErr.response?.text) {
    try {
      const parsed = JSON.parse(sdkErr.response.text) as {
        errors?: Array<{ message?: string }>;
        message?: string;
      };
      textMsg = parsed.errors?.[0]?.message || parsed.message;
    } catch {
      textMsg = sdkErr.response.text;
    }
  }

  return {
    message: bodyMsg || textMsg || sdkErr.message || fallback,
    status: sdkErr.status,
  };
}

function extractIsin(rawKey?: string): string | undefined {
  if (!rawKey) return undefined;
  const trimmed = rawKey.trim();
  if (!trimmed) return undefined;
  const parts = trimmed.split('|');
  return parts[parts.length - 1] || trimmed;
}

const defaultUpstoxFactory: UpstoxClientFactory = (accessToken?: string) => {
  // Create an isolated ApiClient per request so credentials are never shared across calls.
  const apiClient = new UpstoxClient.ApiClient();
  if (accessToken) {
    apiClient.authentications.OAUTH2.accessToken = accessToken;
  }

  return {
    getHoldings() {
      const portfolioApi = new UpstoxClient.PortfolioApi(apiClient);
      return new Promise((resolve, reject) => {
        portfolioApi.getHoldings(UPSTOX_API_VERSION, (error, data) => {
          if (error) {
            reject(error);
            return;
          }
          resolve(data ?? {});
        });
      });
    },

    getMutualFundHoldings() {
      const mfApi = new UpstoxClient.MutualFundApi(apiClient);
      return new Promise((resolve, reject) => {
        mfApi.getMutualFundHoldings((error, data) => {
          if (error) {
            reject(error);
            return;
          }
          resolve(data ?? {});
        });
      });
    },

    exchangeToken(opts) {
      const loginApi = new UpstoxClient.LoginApi(apiClient);
      return new Promise((resolve, reject) => {
        loginApi.token(UPSTOX_API_VERSION, opts, (error, data) => {
          if (error) {
            reject(error);
            return;
          }
          resolve(data ?? {});
        });
      });
    },
  };
};

export class UpstoxAdapter implements BrokerAdapter<UpstoxCredentials> {
  readonly id = 'upstox' as const;
  readonly displayName = 'Upstox';

  constructor(private readonly createClient: UpstoxClientFactory = defaultUpstoxFactory) {}

  getLoginUrl(apiKey: string, redirectUri: string, state = 'upstox'): string {
    if (!apiKey.trim()) {
      throw new BrokerApiError('upstox', 'Upstox API Key is required to generate a login URL.');
    }
    if (!redirectUri.trim()) {
      throw new BrokerApiError(
        'upstox',
        'Upstox Redirect URI is required to generate a login URL.'
      );
    }

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: apiKey.trim(),
      redirect_uri: redirectUri.trim(),
      state,
    });
    return `${UPSTOX_AUTH_DIALOG_URL}?${params.toString()}`;
  }

  async exchangeAuthCode<T extends UpstoxCredentials>(
    credentials: T,
    code: string,
    overrideRedirectUri?: string
  ): Promise<T> {
    if (!credentials.apiKey || !credentials.apiSecret) {
      throw new BrokerApiError(
        'upstox',
        'Upstox API Key and API Secret are required to exchange the authorization code.'
      );
    }
    if (!code.trim()) {
      throw new BrokerApiError('upstox', 'Upstox authorization code is required.');
    }

    const redirectUri =
      overrideRedirectUri?.trim() ||
      credentials.redirectUri?.trim() ||
      'http://localhost:5173/settings';

    const client = this.createClient();
    try {
      const tokenRes = await client.exchangeToken({
        code: code.trim(),
        clientId: credentials.apiKey,
        clientSecret: credentials.apiSecret,
        redirectUri,
        grantType: 'authorization_code',
      });

      if (!tokenRes.accessToken) {
        throw new BrokerApiError('upstox', 'Upstox token response did not include an access token.');
      }

      const now = new Date().toISOString();
      return {
        ...credentials,
        enabled: true,
        accessToken: tokenRes.accessToken,
        redirectUri,
        authCode: undefined,
        userId: tokenRes.userId || credentials.userId,
        userName: tokenRes.userName || credentials.userName,
        lastRefreshedAt: now,
        updatedAt: now,
      };
    } catch (err) {
      if (err instanceof BrokerApiError) throw err;
      const { message, status } = extractUpstoxErrorMessage(
        err,
        'Upstox authorization code exchange failed.'
      );
      throw new BrokerApiError('upstox', message, status);
    }
  }

  async loginWithTotp<T extends UpstoxCredentials>(credentials: T): Promise<T> {
    const apiKey = credentials.apiKey?.trim();
    const totpSecret = credentials.totpSecret?.trim();
    const pin = credentials.pin?.trim();

    if (!apiKey) {
      throw new BrokerApiError('upstox', 'Upstox API Key is required for TOTP login.');
    }
    if (!totpSecret) {
      throw new BrokerApiError('upstox', 'Upstox TOTP secret is required for TOTP login.');
    }
    if (!pin) {
      throw new BrokerApiError('upstox', 'Upstox 6-digit login PIN is required for TOTP login.');
    }
    if (!/^\d{6}$/.test(pin)) {
      throw new BrokerApiError('upstox', 'Upstox login PIN must be exactly 6 digits.');
    }

    const totpCode = generateTotp(totpSecret);

    let response: Response;
    try {
      response = await fetch(UPSTOX_TOTP_TOKEN_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
        },
        body: JSON.stringify({
          totp: totpCode,
          pin,
        }),
      });
    } catch (err) {
      throw new BrokerApiError(
        'upstox',
        `Upstox TOTP login request failed: ${(err as Error).message}`
      );
    }

    const rawText = await response.text();
    let data: UpstoxTotpTokenApiResponse = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText) as UpstoxTotpTokenApiResponse;
      } catch {
        data = { message: rawText };
      }
    }

    const accessToken = data.access_token || data.data?.access_token;
    if (!response.ok || !accessToken) {
      const apiMsg =
        data.errors?.[0]?.message ||
        data.message ||
        `Upstox TOTP login failed with status ${response.status}.`;
      throw new BrokerApiError('upstox', apiMsg, response.status || 400);
    }

    const now = new Date().toISOString();
    return {
      ...credentials,
      enabled: true,
      accessToken,
      authCode: undefined,
      userId: data.user_id || data.data?.user_id || credentials.userId,
      userName: data.user_name || data.data?.user_name || credentials.userName,
      lastRefreshedAt: now,
      updatedAt: now,
    };
  }

  async fetchHoldings(credentials: UpstoxCredentials): Promise<BrokerHoldingRaw[]> {
    if (!credentials.accessToken) {
      throw new BrokerApiError('upstox', 'Upstox access token is required.');
    }

    const accountId = credentials.id ?? 'upstox';
    const tag = credentials.tag ?? 'Default';
    const client = this.createClient(credentials.accessToken);

    let equityResponse: UpstoxGetHoldingsResponse;
    try {
      equityResponse = await client.getHoldings();
    } catch (err) {
      const { message, status } = extractUpstoxErrorMessage(
        err,
        'Failed to fetch Upstox holdings.'
      );
      if (status === 401) {
        throw new BrokerTokenExpiredError(
          'upstox',
          message || 'Upstox access token is expired or invalid.'
        );
      }
      throw new BrokerApiError('upstox', message, status);
    }

    let mfResponse: UpstoxGetMutualFundHoldingsResponse = {};
    try {
      mfResponse = await client.getMutualFundHoldings();
    } catch (err) {
      const { message, status } = extractUpstoxErrorMessage(
        err,
        'Failed to fetch Upstox mutual fund holdings.'
      );
      if (status === 401) {
        throw new BrokerTokenExpiredError(
          'upstox',
          message || 'Upstox access token is expired or invalid.'
        );
      }
      // Some accounts may not have mutual fund holdings enabled; ignore non-auth MF errors.
      mfResponse = {};
    }

    const equities: BrokerHoldingRaw[] = (equityResponse.data ?? [])
      .map((item) => {
        const symbol = item.tradingSymbol || item.tradingsymbol || item.isin || 'UNKNOWN';
        const name = item.companyName || symbol;
        const quantity = (item.quantity ?? 0) + (item.t1Quantity ?? 0);
        const averagePrice = item.averagePrice ?? 0;
        const lastPrice = item.lastPrice ?? 0;
        const invested = quantity * averagePrice;
        const current = quantity * lastPrice;
        const returns = current - invested;
        const returnsPct = invested > 0 ? (returns / invested) * 100 : 0;

        return {
          accountId,
          broker: 'upstox' as const,
          tag,
          symbol,
          name,
          isin: item.isin,
          assetType: 'STOCK' as const,
          quantity,
          averagePrice,
          lastPrice,
          invested,
          current,
          returns,
          returnsPct,
          dayChange: item.dayChange,
          dayChangePct: item.dayChangePercentage,
        };
      })
      .filter((h) => h.quantity > 0 || h.current > 0);

    const mutualFunds: BrokerHoldingRaw[] = (mfResponse.data ?? [])
      .map((item) => {
        const quantity = Number(item.quantity ?? 0);
        const averagePrice = Number(item.averagePrice ?? item.average_price ?? 0);
        const lastPrice = Number(item.lastPrice ?? item.last_price ?? 0);
        const invested = quantity * averagePrice;
        const current = quantity * lastPrice;
        const returns = current - invested;
        const returnsPct = invested > 0 ? (returns / invested) * 100 : 0;
        const isin = extractIsin(item.isin ?? item.instrumentKey ?? item.instrument_key);
        const name = item.fund || isin || 'Mutual Fund';
        const symbol = isin || item.folio || name;

        return {
          accountId,
          broker: 'upstox' as const,
          tag,
          symbol,
          name,
          isin,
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

  canRefresh(credentials: UpstoxCredentials): boolean {
    return Boolean(
      (credentials.apiKey && credentials.totpSecret && credentials.pin) ||
        (credentials.apiKey && credentials.apiSecret && credentials.authCode)
    );
  }

  async refreshSession<T extends UpstoxCredentials>(
    credentials: T
  ): Promise<RefreshResult<T>> {
    if (credentials.apiKey && credentials.totpSecret && credentials.pin) {
      const updatedCredentials = await this.loginWithTotp(credentials);
      return {
        refreshed: true,
        updatedCredentials,
      };
    }

    if (credentials.authCode) {
      const updatedCredentials = await this.exchangeAuthCode(credentials, credentials.authCode);
      return {
        refreshed: true,
        updatedCredentials,
      };
    }

    throw new BrokerApiError(
      'upstox',
      'Upstox tokens expire daily — click "Login with Upstox" in Settings to generate a fresh access token.'
    );
  }
}
