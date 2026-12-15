export type ConnectableBrokerId = 'zerodha' | 'upstox' | 'indmoney';

export type BrokerId = ConnectableBrokerId | 'demo';

export type AssetType = 'STOCK' | 'MUTUAL_FUND';

export type HoldingCurrency = 'INR' | 'USD';

export type LlmProviderId = 'gemini';

export interface FxRateInfo {
  usdToInr: number;
  fetchedAt: string;
  source: string;
  isStale?: boolean;
}

export interface BrokerBreakdownItem {
  accountId: string;
  broker: BrokerId;
  tag: string;
  quantity: number;
  invested: number;
  current: number;
  returns: number;
  lastPrice: number;
}

export interface AggregatedHolding {
  id: string;
  symbol: string;
  name: string;
  isin?: string;
  assetType: AssetType;
  currency?: HoldingCurrency;
  brokers: BrokerId[];
  tags: string[];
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

export interface ConnectedAccountInfo {
  id: string;
  broker: BrokerId;
  tag: string;
  userName?: string;
  userId?: string;
}

export interface BrokerSyncStatus {
  accountId: string;
  broker: BrokerId;
  tag: string;
  userName?: string;
  userId?: string;
  connected: boolean;
  status: 'ok' | 'error' | 'token_expired' | 'not_connected';
  holdingsCount: number;
  lastSyncedAt?: string;
  lastFetchedAt?: string;
  lastRefreshedAt?: string;
  usingCachedHoldings?: boolean;
  error?: string;
}

export interface PortfolioSnapshot {
  connectedBrokers: BrokerId[];
  connectedAccounts: ConnectedAccountInfo[];
  availableTags: string[];
  summary: PortfolioSummary;
  holdings: AggregatedHolding[];
  foreignSummary?: PortfolioSummary;
  foreignHoldings?: AggregatedHolding[];
  fxRate?: FxRateInfo;
  brokerStatuses: BrokerSyncStatus[];
  lastSyncedAt?: string;
}

export interface MaskedBrokerAccount {
  id: string;
  broker: ConnectableBrokerId;
  tag: string;
  enabled: boolean;
  connected: boolean;
  hasApiKey: boolean;
  hasApiSecret: boolean;
  hasAccessToken: boolean;
  hasRefreshToken: boolean;
  hasTotpSecret: boolean;
  hasPin: boolean;
  hasPassword: boolean;
  apiKeyMasked?: string;
  accessTokenMasked?: string;
  redirectUri?: string;
  userId?: string;
  userName?: string;
  updatedAt: string;
  lastRefreshedAt?: string;
}

export interface MaskedSettingsResponse {
  accounts: MaskedBrokerAccount[];
  demo: {
    connected: boolean;
    updatedAt?: string;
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

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  createdAt?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  model?: string;
  privacyMode?: boolean;
  selectedTags?: string[];
  messages: ChatMessage[];
}
