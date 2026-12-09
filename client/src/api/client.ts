import type {
  ChatMessage,
  LlmProviderId,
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

  saveZerodha(payload: {
    apiKey?: string;
    apiSecret?: string;
    accessToken?: string;
    refreshToken?: string;
    requestToken?: string;
    enabled?: boolean;
  }): Promise<MaskedSettingsResponse> {
    return request<MaskedSettingsResponse>('/api/settings/brokers/zerodha', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  getZerodhaLoginUrl(): Promise<{ loginUrl: string }> {
    return request<{ loginUrl: string }>('/api/settings/brokers/zerodha/login-url');
  },

  completeZerodhaCallback(requestToken: string): Promise<MaskedSettingsResponse> {
    return request<MaskedSettingsResponse>('/api/settings/brokers/zerodha/callback', {
      method: 'POST',
      body: JSON.stringify({ requestToken }),
    });
  },

  saveUpstox(payload: {
    accessToken?: string;
    apiKey?: string;
    apiSecret?: string;
    redirectUri?: string;
    refreshToken?: string;
    authCode?: string;
    enabled?: boolean;
  }): Promise<MaskedSettingsResponse> {
    return request<MaskedSettingsResponse>('/api/settings/brokers/upstox', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  getUpstoxLoginUrl(redirectUri?: string): Promise<{ loginUrl: string }> {
    const query = redirectUri
      ? `?redirectUri=${encodeURIComponent(redirectUri)}`
      : '';
    return request<{ loginUrl: string }>(`/api/settings/brokers/upstox/login-url${query}`);
  },

  completeUpstoxCallback(
    code: string,
    redirectUri?: string
  ): Promise<MaskedSettingsResponse> {
    return request<MaskedSettingsResponse>('/api/settings/brokers/upstox/callback', {
      method: 'POST',
      body: JSON.stringify({ code, redirectUri }),
    });
  },

  setDemoMode(enabled: boolean): Promise<MaskedSettingsResponse> {
    return request<MaskedSettingsResponse>('/api/settings/brokers/demo', {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    });
  },

  disconnectBroker(broker: 'zerodha' | 'upstox' | 'demo'): Promise<MaskedSettingsResponse> {
    return request<MaskedSettingsResponse>(`/api/settings/brokers/${broker}`, {
      method: 'DELETE',
    });
  },

  refreshBrokerToken(
    broker: 'zerodha' | 'upstox'
  ): Promise<{ refreshedAt: string; settings: MaskedSettingsResponse }> {
    return request(`/api/settings/brokers/${broker}/refresh`, {
      method: 'POST',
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

  sendChatMessage(payload: {
    message: string;
    history: ChatMessage[];
  }): Promise<{ reply: string; provider: LlmProviderId; model: string }> {
    return request('/api/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
