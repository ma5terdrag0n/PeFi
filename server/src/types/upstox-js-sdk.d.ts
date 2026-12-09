declare module 'upstox-js-sdk' {
  export class ApiClient {
    static instance: ApiClient;
    authentications: {
      OAUTH2: {
        type: string;
        accessToken?: string;
      };
    };
    constructor(sandbox?: boolean);
  }

  export interface UpstoxHoldingsData {
    isin?: string;
    companyName?: string;
    tradingsymbol?: string;
    tradingSymbol?: string;
    quantity?: number;
    t1Quantity?: number;
    averagePrice?: number;
    lastPrice?: number;
    pnl?: number;
    dayChange?: number;
    dayChangePercentage?: number;
  }

  export interface UpstoxGetHoldingsResponse {
    status?: string;
    data?: UpstoxHoldingsData[];
  }

  export interface UpstoxMutualFundHoldingData {
    folio?: string;
    fund?: string;
    pnl?: number;
    quantity?: number;
    isin?: string;
    instrumentKey?: string;
    instrument_key?: string;
    averagePrice?: number;
    average_price?: number;
    lastPrice?: number;
    last_price?: number;
    lastPriceDate?: string;
    last_price_date?: string;
    pledgedQuantity?: number;
    pledged_quantity?: number;
  }

  export interface UpstoxGetMutualFundHoldingsResponse {
    status?: string;
    data?: UpstoxMutualFundHoldingData[];
  }

  export interface UpstoxTokenResponse {
    accessToken?: string;
    extendedToken?: string;
    userId?: string;
    userName?: string;
    email?: string;
  }

  export interface UpstoxSdkError {
    status?: number;
    message?: string;
    response?: {
      text?: string;
      body?: {
        errors?: Array<{ message?: string; errorCode?: string }>;
        message?: string;
      };
    };
  }

  export class LoginApi {
    constructor(apiClient?: ApiClient);
    token(
      apiVersion: string,
      opts: {
        code?: string;
        clientId?: string;
        clientSecret?: string;
        redirectUri?: string;
        grantType?: string;
      },
      callback: (
        error: UpstoxSdkError | null,
        data: UpstoxTokenResponse | null,
        response: unknown
      ) => void
    ): void;
  }

  export class PortfolioApi {
    constructor(apiClient?: ApiClient);
    getHoldings(
      apiVersion: string,
      callback: (
        error: UpstoxSdkError | null,
        data: UpstoxGetHoldingsResponse | null,
        response: unknown
      ) => void
    ): void;
  }

  export class MutualFundApi {
    constructor(apiClient?: ApiClient);
    getMutualFundHoldings(
      callback: (
        error: UpstoxSdkError | null,
        data: UpstoxGetMutualFundHoldingsResponse | null,
        response: unknown
      ) => void
    ): void;
  }
}
