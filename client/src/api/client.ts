import type {
  ChatMessage,
  ChatSession,
  ConnectableBrokerId,
  LlmProviderId,
  MaskedBrokerAccount,
  MaskedSettingsResponse,
  PortfolioSnapshot,
} from '../types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };

  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }

  return data;
}

export interface BrokerAccountPayload {
  broker?: ConnectableBrokerId;
  tag?: string;
  enabled?: boolean;
  apiKey?: string;
  apiSecret?: string;
  accessToken?: string;
  refreshToken?: string;
  requestToken?: string;
  redirectUri?: string;
  authCode?: string;
  totpSecret?: string;
  pin?: string;
  userId?: string;
  password?: string;
  removeTotpSecret?: boolean;
}

export const api = {
  getPortfolio(): Promise<PortfolioSnapshot> {
    return request<PortfolioSnapshot>('/api/portfolio');
  },

  syncPortfolio(): Promise<PortfolioSnapshot> {
    return request<PortfolioSnapshot>('/api/portfolio/sync', { method: 'POST' });
  },

  getSettings(): Promise<MaskedSettingsResponse> {
    return request<MaskedSettingsResponse>('/api/settings');
  },

  createAccount(
    payload: BrokerAccountPayload & { broker: ConnectableBrokerId; tag: string }
  ): Promise<{ account: MaskedBrokerAccount; settings: MaskedSettingsResponse }> {
    return request('/api/settings/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateAccount(
    accountId: string,
    payload: BrokerAccountPayload
  ): Promise<{ account: MaskedBrokerAccount; settings: MaskedSettingsResponse }> {
    return request(`/api/settings/accounts/${encodeURIComponent(accountId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deleteAccount(accountId: string): Promise<MaskedSettingsResponse> {
    return request<MaskedSettingsResponse>(
      `/api/settings/accounts/${encodeURIComponent(accountId)}`,
      { method: 'DELETE' }
    );
  },

  getAccountLoginUrl(accountId: string, redirectUri?: string): Promise<{ loginUrl: string }> {
    const query = redirectUri ? `?redirectUri=${encodeURIComponent(redirectUri)}` : '';
    return request<{ loginUrl: string }>(
      `/api/settings/accounts/${encodeURIComponent(accountId)}/login-url${query}`
    );
  },

  completeOAuthCallback(payload: {
    broker: ConnectableBrokerId;
    accountId?: string;
    state?: string;
    requestToken?: string;
    code?: string;
    redirectUri?: string;
  }): Promise<{ account: MaskedBrokerAccount; settings: MaskedSettingsResponse }> {
    return request('/api/settings/oauth/complete', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  refreshAccountToken(
    accountId: string
  ): Promise<{ refreshedAt: string; settings: MaskedSettingsResponse }> {
    return request(`/api/settings/accounts/${encodeURIComponent(accountId)}/refresh`, {
      method: 'POST',
    });
  },

  setDemoMode(enabled: boolean): Promise<MaskedSettingsResponse> {
    return request<MaskedSettingsResponse>('/api/settings/brokers/demo', {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    });
  },

  saveLlmConfig(payload: {
    provider: LlmProviderId;
    apiKey?: string;
    model: string;
  }): Promise<MaskedSettingsResponse> {
    return request<MaskedSettingsResponse>('/api/settings/llm', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  testLlmConnection(payload?: {
    provider?: LlmProviderId;
    apiKey?: string;
    model?: string;
  }): Promise<{ ok: boolean; message: string }> {
    return request('/api/settings/llm/test', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  },

  getChatStatus(): Promise<{ configured: boolean; provider: LlmProviderId; model: string }> {
    return request('/api/chat/status');
  },

  getChatSessions(): Promise<{ sessions: ChatSession[] }> {
    return request('/api/chat/sessions');
  },

  deleteChatSession(sessionId: string): Promise<{ sessions: ChatSession[] }> {
    return request(`/api/chat/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
  },

  clearChatSessions(): Promise<{ sessions: ChatSession[] }> {
    return request('/api/chat/sessions', {
      method: 'DELETE',
    });
  },

  sendChatMessage(payload: {
    sessionId?: string;
    message: string;
    history: ChatMessage[];
    selectedTags?: string[];
    privacyMode?: boolean;
    model?: string;
  }): Promise<{
    reply: string;
    provider: LlmProviderId;
    model: string;
    sessionId?: string;
    session?: ChatSession;
  }> {
    return request('/api/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
