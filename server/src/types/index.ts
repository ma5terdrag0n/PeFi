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

export interface ZerodhaCredentials {
  id?: string;
  tag?: string;
  enabled: boolean;
  apiKey: string;
  apiSecret?: string;
  accessToken: string;
  password?: string;
  totpSecret?: string;
  refreshToken?: string;
  requestToken?: string;
  userId?: string;
  userName?: string;
  updatedAt: string;
  lastRefreshedAt?: string;
  lastLoginError?: string;
  lastLoginErrorAt?: string;
}

export interface UpstoxCredentials {
  id?: string;
  tag?: string;
  enabled: boolean;
  accessToken: string;
  apiKey?: string;
  apiSecret?: string;
  redirectUri?: string;
  totpSecret?: string;
  pin?: string;
  refreshToken?: string;
  authCode?: string;
  userId?: string;
  userName?: string;
  updatedAt: string;
  lastRefreshedAt?: string;
  lastLoginError?: string;
  lastLoginErrorAt?: string;
}

export interface IndmoneyCredentials {
  id?: string;
  tag?: string;
  enabled: boolean;
  accessToken: string;
  apiKey?: string;
  totpSecret?: string;
  pin?: string;
  userId?: string;
  userName?: string;
  updatedAt: string;
  lastRefreshedAt?: string;
  lastLoginError?: string;
  lastLoginErrorAt?: string;
}

export interface ZerodhaAccount extends ZerodhaCredentials {
  id: string;
  broker: 'zerodha';
  tag: string;
}

export interface UpstoxAccount extends UpstoxCredentials {
  id: string;
  broker: 'upstox';
  tag: string;
}

export interface IndmoneyAccount extends IndmoneyCredentials {
  id: string;
  broker: 'indmoney';
  tag: string;
}

export type StoredBrokerAccount = ZerodhaAccount | UpstoxAccount | IndmoneyAccount;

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
  accountId: string;
  broker: BrokerId;
  tag: string;
  symbol: string;
  name: string;
  isin?: string;
  assetType: AssetType;
  currency?: HoldingCurrency;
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

export interface AccountHoldingsCacheEntry {
  accountId: string;
  broker: BrokerId;
  tag: string;
  holdings: BrokerHoldingRaw[];
  lastFetchedAt: string;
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

export interface PendingOAuthState {
  broker: ConnectableBrokerId;
  accountId: string;
  createdAt: string;
}

export interface LegacyBrokersMap {
  zerodha?: ZerodhaCredentials;
  upstox?: UpstoxCredentials;
  indmoney?: IndmoneyCredentials;
  demo?: DemoConfig;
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

export interface PersistedStoreData {
  version: number;
  brokerAccounts: StoredBrokerAccount[];
  demo?: DemoConfig;
  pendingOAuth?: PendingOAuthState;
  llm?: LlmConfig;
  fxCache?: FxRateInfo;
  portfolioCache?: PortfolioSnapshot;
  accountHoldingsCache?: Record<string, AccountHoldingsCacheEntry>;
  chatSessions?: ChatSession[];
  // Optional legacy v1 container migrated automatically on read
  brokers?: LegacyBrokersMap;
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
  lastLoginError?: string;
  lastLoginErrorAt?: string;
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
