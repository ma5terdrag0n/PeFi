export type BrokerId = 'zerodha' | 'upstox' | 'demo';

export type AssetType = 'STOCK' | 'MUTUAL_FUND';

export type LlmProviderId = 'gemini';

export interface ZerodhaCredentials {
  enabled: boolean;
  apiKey: string;
  apiSecret?: string;
  accessToken: string;
  refreshToken?: string;
  requestToken?: string;
  userId?: string;
  userName?: string;
  updatedAt: string;
  lastRefreshedAt?: string;
}

export interface UpstoxCredentials {
  enabled: boolean;
  accessToken: string;
  apiKey?: string;
  apiSecret?: string;
  redirectUri?: string;
  refreshToken?: string;
  authCode?: string;
  userId?: string;
  userName?: string;
  updatedAt: string;
  lastRefreshedAt?: string;
}

export interface DemoConfig {
  enabled: boolean;
  updatedAt: string;
}

export interface LlmConfig {
  provider: LlmProviderId;
  apiKey: string;
  model: string;
  updatedAt: string;
}

export interface BrokerHoldingRaw {
  broker: BrokerId;
  symbol: string;
  name: string;
  isin?: string;
  assetType: AssetType;
  quantity: number;
  averagePrice: number;
  lastPrice: number;
  invested: number;
  current: number;
  returns: number;
  returnsPct: number;
  dayChange?: number;
  dayChangePct?: number;
}

export interface BrokerBreakdownItem {
  broker: BrokerId;
  quantity: number;
  invested: number;
  current: number;
  returns: number;
}

export interface AggregatedHolding {
  id: string;
  symbol: string;
  name: string;
  isin?: string;
  assetType: AssetType;
  brokers: BrokerId[];
  breakdown: BrokerBreakdownItem[];
  quantity: number;
  averagePrice: number;
  lastPrice: number;
  invested: number;
  current: number;
  returns: number;
  returnsPct: number;
}

export interface PortfolioSummary {
  totalValue: number;
  totalInvested: number;
  totalReturns: number;
  totalReturnsPct: number;
  holdingsCount: number;
}

export interface BrokerSyncStatus {
  broker: BrokerId;
  connected: boolean;
  status: 'ok' | 'error' | 'token_expired' | 'not_connected';
  holdingsCount: number;
  lastSyncedAt?: string;
  lastRefreshedAt?: string;
  error?: string;
}

export interface PortfolioSnapshot {
  connectedBrokers: BrokerId[];
  summary: PortfolioSummary;
  holdings: AggregatedHolding[];
  brokerStatuses: BrokerSyncStatus[];
  lastSyncedAt?: string;
}

export interface PersistedStoreData {
  version: number;
  brokers: {
    zerodha?: ZerodhaCredentials;
    upstox?: UpstoxCredentials;
    demo?: DemoConfig;
  };
  llm?: LlmConfig;
  portfolioCache?: PortfolioSnapshot;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface MaskedSettingsResponse {
  brokers: {
    zerodha: {
      connected: boolean;
      hasApiKey: boolean;
      hasApiSecret: boolean;
      hasAccessToken: boolean;
      hasRefreshToken: boolean;
      apiKeyMasked?: string;
      accessTokenMasked?: string;
      userId?: string;
      userName?: string;
      updatedAt?: string;
      lastRefreshedAt?: string;
    };
    upstox: {
      connected: boolean;
      hasApiKey: boolean;
      hasApiSecret: boolean;
      hasAccessToken: boolean;
      hasRefreshToken: boolean;
      apiKeyMasked?: string;
      accessTokenMasked?: string;
      redirectUri?: string;
      userId?: string;
      userName?: string;
      updatedAt?: string;
      lastRefreshedAt?: string;
    };
    demo: {
      connected: boolean;
      updatedAt?: string;
    };
  };
  llm: {
    configured: boolean;
    provider: LlmProviderId;
    model: string;
    hasApiKey: boolean;
    apiKeyMasked?: string;
    updatedAt?: string;
    availableProviders: Array<{
      id: LlmProviderId;
      name: string;
      defaultModel: string;
      suggestedModels: string[];
    }>;
  };
}
