import { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import type { LlmProviderId, MaskedSettingsResponse } from '../types';
import { formatTimestamp } from '../utils/format';

export function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [settings, setSettings] = useState<MaskedSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Zerodha form
  const [zApiKey, setZApiKey] = useState('');
  const [zAccessToken, setZAccessToken] = useState('');
  const [zApiSecret, setZApiSecret] = useState('');
  const [zRefreshToken, setZRefreshToken] = useState('');
  const [zRequestToken, setZRequestToken] = useState('');
  const [zSaving, setZSaving] = useState(false);
  const [zLoggingIn, setZLoggingIn] = useState(false);

  // Upstox form
  const [uAccessToken, setUAccessToken] = useState('');
  const [uApiKey, setUApiKey] = useState('');
  const [uApiSecret, setUApiSecret] = useState('');
  const [uRedirectUri, setURedirectUri] = useState(() =>
    typeof window !== 'undefined' ? `${window.location.origin}/settings` : ''
  );
  const [uAuthCode, setUAuthCode] = useState('');
  const [uSaving, setUSaving] = useState(false);
  const [uLoggingIn, setULoggingIn] = useState(false);

  // LLM form
  const [llmProvider, setLlmProvider] = useState<LlmProviderId>('gemini');
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmModel, setLlmModel] = useState('gemini-2.5-flash');
  const [customModel, setCustomModel] = useState('');
  const [llmSaving, setLlmSaving] = useState(false);
  const [llmTesting, setLlmTesting] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const data = await api.getSettings();
      setSettings(data);
      setLlmProvider(data.llm.provider);
      const suggested =
        data.llm.availableProviders.find((p) => p.id === data.llm.provider)?.suggestedModels ??
        [];
      if (suggested.includes(data.llm.model)) {
        setLlmModel(data.llm.model);
        setCustomModel('');
      } else {
        setLlmModel('__custom__');
        setCustomModel(data.llm.model);
      }
      if (data.brokers.upstox.redirectUri) {
        setURedirectUri(data.brokers.upstox.redirectUri);
      }
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  // Handle Kite Connect (?request_token=...) and Upstox (?code=...) redirect callbacks
  useEffect(() => {
    const requestToken = searchParams.get('request_token');
    const kiteStatus = searchParams.get('status');
    const zerodhaState = searchParams.get('zerodha');
    const zerodhaError = searchParams.get('zerodha_error');

    const upstoxCode = searchParams.get('code');
    const upstoxState = searchParams.get('upstox');
    const upstoxError = searchParams.get('upstox_error');

    if (zerodhaError) {
      setToast({ type: 'error', text: zerodhaError });
      setSearchParams({}, { replace: true });
      return;
    }

    if (upstoxError) {
      setToast({ type: 'error', text: upstoxError });
      setSearchParams({}, { replace: true });
      return;
    }

    if (zerodhaState === 'connected') {
      setToast({ type: 'success', text: 'Zerodha Kite login completed and session saved!' });
      setSearchParams({}, { replace: true });
      void loadSettings();
      return;
    }

    if (upstoxState === 'connected') {
      setToast({ type: 'success', text: 'Upstox login completed and session saved!' });
      setSearchParams({}, { replace: true });
      void loadSettings();
      return;
    }

    if (requestToken) {
      if (kiteStatus && kiteStatus !== 'success') {
        setToast({ type: 'error', text: `Zerodha login returned status: ${kiteStatus}` });
        setSearchParams({}, { replace: true });
        return;
      }

      setSearchParams({}, { replace: true });
      setZLoggingIn(true);
      api
        .completeZerodhaCallback(requestToken)
        .then((updated) => {
          setSettings(updated);
          const who = updated.brokers.zerodha.userName || updated.brokers.zerodha.userId;
          setToast({
            type: 'success',
            text: who
              ? `Connected to Zerodha Kite as ${who}!`
              : 'Zerodha Kite session generated and encrypted on backend!',
          });
        })
        .catch((err: Error) => {
          setToast({ type: 'error', text: err.message });
        })
        .finally(() => {
          setZLoggingIn(false);
        });
      return;
    }

    if (upstoxCode) {
      setSearchParams({}, { replace: true });
      setULoggingIn(true);
      const fallbackRedirect =
        typeof window !== 'undefined' ? `${window.location.origin}/settings` : undefined;
      api
        .completeUpstoxCallback(upstoxCode, uRedirectUri || fallbackRedirect)
        .then((updated) => {
          setSettings(updated);
          const who = updated.brokers.upstox.userName || updated.brokers.upstox.userId;
          setToast({
            type: 'success',
            text: who
              ? `Connected to Upstox as ${who}!`
              : 'Upstox access token generated and encrypted on backend!',
          });
        })
        .catch((err: Error) => {
          setToast({ type: 'error', text: err.message });
        })
        .finally(() => {
          setULoggingIn(false);
        });
    }
  }, [searchParams, setSearchParams, loadSettings, uRedirectUri]);

  async function handleSaveZerodha(e: React.FormEvent) {
    e.preventDefault();
    setZSaving(true);
    setToast(null);
    try {
      const updated = await api.saveZerodha({
        apiKey: zApiKey || undefined,
        accessToken: zAccessToken || undefined,
        apiSecret: zApiSecret || undefined,
        refreshToken: zRefreshToken || undefined,
        requestToken: zRequestToken || undefined,
        enabled: true,
      });
      setSettings(updated);
      setZApiKey('');
      setZAccessToken('');
      setZApiSecret('');
      setZRefreshToken('');
      setZRequestToken('');
      setToast({
        type: 'success',
        text: updated.brokers.zerodha.connected
          ? 'Zerodha Kite session saved on backend.'
          : 'Zerodha API Key & Secret saved. Click "Login with Zerodha Kite" to authorize.',
      });
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
    } finally {
      setZSaving(false);
    }
  }

  async function handleZerodhaLogin() {
    setZLoggingIn(true);
    setToast(null);
    try {
      // Save unsaved API Key / Secret first if entered in form
      if (zApiKey || zApiSecret) {
        const updated = await api.saveZerodha({
          apiKey: zApiKey || undefined,
          apiSecret: zApiSecret || undefined,
          enabled: true,
        });
        setSettings(updated);
        setZApiKey('');
        setZApiSecret('');
      }
      const { loginUrl } = await api.getZerodhaLoginUrl();
      window.location.assign(loginUrl);
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
      setZLoggingIn(false);
    }
  }

  async function handleSaveUpstox(e: React.FormEvent) {
    e.preventDefault();
    setUSaving(true);
    setToast(null);
    try {
      const updated = await api.saveUpstox({
        accessToken: uAccessToken || undefined,
        apiKey: uApiKey || undefined,
        apiSecret: uApiSecret || undefined,
        redirectUri: uRedirectUri || undefined,
        authCode: uAuthCode || undefined,
        enabled: true,
      });
      setSettings(updated);
      setUAccessToken('');
      setUApiKey('');
      setUApiSecret('');
      setUAuthCode('');
      setToast({
        type: 'success',
        text: updated.brokers.upstox.connected
          ? 'Upstox session saved on backend.'
          : 'Upstox API Key & Secret saved. Click "Login with Upstox" to authorize.',
      });
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
    } finally {
      setUSaving(false);
    }
  }

  async function handleUpstoxLogin() {
    setULoggingIn(true);
    setToast(null);
    const effectiveRedirect =
      uRedirectUri.trim() ||
      settings?.brokers.upstox.redirectUri ||
      (typeof window !== 'undefined' ? `${window.location.origin}/settings` : '');
    try {
      if (uApiKey || uApiSecret || uRedirectUri) {
        const updated = await api.saveUpstox({
          apiKey: uApiKey || undefined,
          apiSecret: uApiSecret || undefined,
          redirectUri: effectiveRedirect || undefined,
          enabled: true,
        });
        setSettings(updated);
        setUApiKey('');
        setUApiSecret('');
      }
      const { loginUrl } = await api.getUpstoxLoginUrl(effectiveRedirect || undefined);
      window.location.assign(loginUrl);
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
      setULoggingIn(false);
    }
  }

  async function handleRefreshBroker(broker: 'zerodha' | 'upstox') {
    setToast(null);
    try {
      const result = await api.refreshBrokerToken(broker);
      setSettings(result.settings);
      setToast({
        type: 'success',
        text: `${broker === 'zerodha' ? 'Zerodha' : 'Upstox'} token refreshed at ${formatTimestamp(
          result.refreshedAt
        )}.`,
      });
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleDisconnect(broker: 'zerodha' | 'upstox' | 'demo') {
    setToast(null);
    try {
      const updated = await api.disconnectBroker(broker);
      setSettings(updated);
      setToast({ type: 'success', text: `Disconnected ${broker}.` });
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleToggleDemo() {
    if (!settings) return;
    setToast(null);
    try {
      const updated = await api.setDemoMode(!settings.brokers.demo.connected);
      setSettings(updated);
      setToast({
        type: 'success',
        text: updated.brokers.demo.connected
          ? 'Demo portfolio enabled.'
          : 'Demo portfolio disabled.',
      });
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
    }
  }

  function resolvedModel(): string {
    return llmModel === '__custom__' ? customModel.trim() : llmModel;
  }

  async function handleSaveLlm(e: React.FormEvent) {
    e.preventDefault();
    const targetModel = resolvedModel();
    if (!targetModel) {
      setToast({ type: 'error', text: 'Please select or enter a model name.' });
      return;
    }

    setLlmSaving(true);
    setToast(null);
    try {
      const updated = await api.saveLlmConfig({
        provider: llmProvider,
        apiKey: llmApiKey || undefined,
        model: targetModel,
      });
      setSettings(updated);
      setLlmApiKey('');
      setToast({
        type: 'success',
        text: `LLM configuration saved (${updated.llm.provider} / ${updated.llm.model}).`,
      });
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
    } finally {
      setLlmSaving(false);
    }
  }

  async function handleTestLlm() {
    setLlmTesting(true);
    setToast(null);
    try {
      const result = await api.testLlmConnection({
        provider: llmProvider,
        apiKey: llmApiKey || undefined,
        model: resolvedModel() || undefined,
      });
      setToast({ type: 'success', text: result.message });
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
    } finally {
      setLlmTesting(false);
    }
  }

  if (loading) {
    return <div className="p-6 text-sm text-slate-500 dark:text-slate-400">Loading settings...</div>;
  }

  const activeProviderMeta = settings?.llm.availableProviders.find(
    (p) => p.id === llmProvider
  );

  const inputClass =
    'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-emerald-500/50 focus:outline-none dark:border-slate-800 dark:bg-slate-950/80 dark:text-slate-100 dark:placeholder-slate-500';
  const subInputClass =
    'w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-emerald-500/50 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:placeholder-slate-500';
  const cardClass =
    'rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800/80 dark:bg-slate-900/60 dark:shadow-none';

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Settings
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Configure broker API tokens and your backend LLM agent. Credentials are encrypted with
          AES-256-GCM on your Node server.
        </p>
      </header>

      {toast && (
        <div
          className={[
            'rounded-xl border px-4 py-3 text-sm',
            toast.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200'
              : 'border-rose-500/30 bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-200',
          ].join(' ')}
        >
          {toast.text}
        </div>
      )}

      {/* Broker Connections */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Broker API Connections
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Zerodha Kite Card */}
          <form
            onSubmit={handleSaveZerodha}
            className={`flex flex-col justify-between p-5 ${cardClass}`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Zerodha Kite Connect
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Equities &amp; Coin Mutual Funds
                  </p>
                </div>
                {settings?.brokers.zerodha.connected ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Connected
                  </span>
                ) : settings?.brokers.zerodha.hasApiKey && settings?.brokers.zerodha.hasApiSecret ? (
                  <span className="rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-500/30 dark:text-amber-300">
                    Login required
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    Not connected
                  </span>
                )}
              </div>

              {settings?.brokers.zerodha.connected && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  {(settings.brokers.zerodha.userName || settings.brokers.zerodha.userId) && (
                    <div className="font-medium text-slate-800 dark:text-slate-200">
                      User: {settings.brokers.zerodha.userName ?? 'Authenticated'}{' '}
                      {settings.brokers.zerodha.userId
                        ? `(${settings.brokers.zerodha.userId})`
                        : ''}
                    </div>
                  )}
                  <div>
                    API Key:{' '}
                    <span className="font-mono text-slate-900 dark:text-slate-200">
                      {settings.brokers.zerodha.apiKeyMasked}
                    </span>
                  </div>
                  <div>
                    Access Token:{' '}
                    <span className="font-mono text-slate-900 dark:text-slate-200">
                      {settings.brokers.zerodha.accessTokenMasked}
                    </span>
                  </div>
                  {settings.brokers.zerodha.lastRefreshedAt && (
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      Last authenticated: {formatTimestamp(settings.brokers.zerodha.lastRefreshedAt)}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    API Key {settings?.brokers.zerodha.hasApiKey ? '(leave blank to keep)' : '*'}
                  </label>
                  <input
                    type="text"
                    value={zApiKey}
                    onChange={(e) => setZApiKey(e.target.value)}
                    placeholder="Kite api_key"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    API Secret{' '}
                    {settings?.brokers.zerodha.hasApiSecret ? '(leave blank to keep)' : '*'}
                  </label>
                  <input
                    type="password"
                    value={zApiSecret}
                    onChange={(e) => setZApiSecret(e.target.value)}
                    placeholder="Kite api_secret (required for request_token exchange)"
                    className={inputClass}
                  />
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800/80 dark:bg-slate-950/40 dark:text-slate-400">
                  Set your Kite app Redirect URL to{' '}
                  <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                    {typeof window !== 'undefined' ? `${window.location.origin}/settings` : 'http://localhost:5173/settings'}
                  </code>{' '}
                  (or{' '}
                  <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                    /api/settings/brokers/zerodha/callback
                  </code>
                  ), save credentials, then click <strong>Login with Zerodha Kite</strong>.
                </div>

                <details className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800/80 dark:bg-slate-950/40">
                  <summary className="cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300">
                    Manual Request Token / Direct Token (Optional)
                  </summary>
                  <div className="mt-3 space-y-2.5">
                    <input
                      type="text"
                      value={zRequestToken}
                      onChange={(e) => setZRequestToken(e.target.value)}
                      placeholder="Paste request_token from Kite redirect to exchange"
                      className={subInputClass}
                    />
                    <input
                      type="password"
                      value={zAccessToken}
                      onChange={(e) => setZAccessToken(e.target.value)}
                      placeholder="Direct access_token (optional override)"
                      className={subInputClass}
                    />
                    <input
                      type="password"
                      value={zRefreshToken}
                      onChange={(e) => setZRefreshToken(e.target.value)}
                      placeholder="Refresh Token (if issued)"
                      className={subInputClass}
                    />
                  </div>
                </details>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={zSaving}
                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
              >
                {zSaving ? 'Saving...' : 'Save Zerodha'}
              </button>

              <button
                type="button"
                disabled={
                  zLoggingIn ||
                  (!(settings?.brokers.zerodha.hasApiKey || zApiKey) ||
                    !(settings?.brokers.zerodha.hasApiSecret || zApiSecret))
                }
                onClick={() => void handleZerodhaLogin()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{zLoggingIn ? 'Connecting...' : 'Login with Zerodha Kite'}</span>
              </button>

              {settings?.brokers.zerodha.connected && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleRefreshBroker('zerodha')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh Token
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDisconnect('zerodha')}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Disconnect
                  </button>
                </>
              )}
            </div>
          </form>

          {/* Upstox Card */}
          <form
            onSubmit={handleSaveUpstox}
            className={`flex flex-col justify-between p-5 ${cardClass}`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Upstox API v2
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Equities &amp; Mutual Funds
                  </p>
                </div>
                {settings?.brokers.upstox.connected ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Connected
                  </span>
                ) : settings?.brokers.upstox.hasApiKey && settings?.brokers.upstox.hasApiSecret ? (
                  <span className="rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-500/30 dark:text-amber-300">
                    Login required
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    Not connected
                  </span>
                )}
              </div>

              {settings?.brokers.upstox.connected && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  {(settings.brokers.upstox.userName || settings.brokers.upstox.userId) && (
                    <div className="font-medium text-slate-800 dark:text-slate-200">
                      User: {settings.brokers.upstox.userName ?? 'Authenticated'}{' '}
                      {settings.brokers.upstox.userId
                        ? `(${settings.brokers.upstox.userId})`
                        : ''}
                    </div>
                  )}
                  {settings.brokers.upstox.apiKeyMasked && (
                    <div>
                      API Key:{' '}
                      <span className="font-mono text-slate-900 dark:text-slate-200">
                        {settings.brokers.upstox.apiKeyMasked}
                      </span>
                    </div>
                  )}
                  <div>
                    Access Token:{' '}
                    <span className="font-mono text-slate-900 dark:text-slate-200">
                      {settings.brokers.upstox.accessTokenMasked}
                    </span>
                  </div>
                  {settings.brokers.upstox.lastRefreshedAt && (
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      Last authenticated: {formatTimestamp(settings.brokers.upstox.lastRefreshedAt)}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    API Key (Client ID){' '}
                    {settings?.brokers.upstox.hasApiKey ? '(leave blank to keep)' : '*'}
                  </label>
                  <input
                    type="text"
                    value={uApiKey}
                    onChange={(e) => setUApiKey(e.target.value)}
                    placeholder="Upstox api_key / client_id"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    API Secret (Client Secret){' '}
                    {settings?.brokers.upstox.hasApiSecret ? '(leave blank to keep)' : '*'}
                  </label>
                  <input
                    type="password"
                    value={uApiSecret}
                    onChange={(e) => setUApiSecret(e.target.value)}
                    placeholder="Upstox api_secret / client_secret"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Redirect URI
                  </label>
                  <input
                    type="text"
                    value={uRedirectUri}
                    onChange={(e) => setURedirectUri(e.target.value)}
                    placeholder="http://localhost:5173/settings"
                    className={inputClass}
                  />
                </div>

                <details className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800/80 dark:bg-slate-950/40">
                  <summary className="cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300">
                    Manual Auth Code / Direct Token (Optional)
                  </summary>
                  <div className="mt-3 space-y-2.5">
                    <input
                      type="text"
                      value={uAuthCode}
                      onChange={(e) => setUAuthCode(e.target.value)}
                      placeholder="Paste code from Upstox redirect to exchange"
                      className={subInputClass}
                    />
                    <input
                      type="password"
                      value={uAccessToken}
                      onChange={(e) => setUAccessToken(e.target.value)}
                      placeholder="Direct access_token (optional override)"
                      className={subInputClass}
                    />
                  </div>
                </details>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={uSaving}
                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
              >
                {uSaving ? 'Saving...' : 'Save Upstox'}
              </button>

              <button
                type="button"
                disabled={
                  uLoggingIn ||
                  (!(settings?.brokers.upstox.hasApiKey || uApiKey) ||
                    !(settings?.brokers.upstox.hasApiSecret || uApiSecret))
                }
                onClick={() => void handleUpstoxLogin()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{uLoggingIn ? 'Connecting...' : 'Login with Upstox'}</span>
              </button>

              {settings?.brokers.upstox.connected && (
                <button
                  type="button"
                  onClick={() => void handleDisconnect('upstox')}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              )}
            </div>
          </form>
        </div>

        {/* Demo Mode Card */}
        <div className={`flex flex-wrap items-center justify-between gap-4 px-5 py-4 ${cardClass}`}>
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 ring-1 ring-indigo-500/25 dark:bg-indigo-500/15 dark:text-indigo-400 dark:ring-indigo-500/30">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Demo Portfolio (Testing Mode)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Populate sample Zerodha &amp; Upstox stocks and mutual funds to test aggregation,
                scrolling, and the Gemini portfolio assistant without live tokens.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleToggleDemo()}
            className={[
              'rounded-xl px-4 py-2 text-xs font-semibold transition-colors',
              settings?.brokers.demo.connected
                ? 'border border-rose-500/30 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20'
                : 'border border-indigo-500/30 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/40 dark:bg-indigo-500/20 dark:text-indigo-200 dark:hover:bg-indigo-500/30',
            ].join(' ')}
          >
            {settings?.brokers.demo.connected ? 'Disable Demo Mode' : 'Enable Demo Mode'}
          </button>
        </div>
      </section>

      {/* LLM Agent Settings */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            LLM Agent Configuration
          </h2>
        </div>

        <form onSubmit={handleSaveLlm} className={`p-5 ${cardClass}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Backend AI Provider &amp; Model
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Starting with Google Gemini. Every inference call runs strictly through your Node
                backend.
              </p>
            </div>
            {settings?.llm.configured ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                Configured ({settings.llm.apiKeyMasked})
              </span>
            ) : (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                Not configured
              </span>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Provider
              </label>
              <select
                value={llmProvider}
                onChange={(e) => setLlmProvider(e.target.value as LlmProviderId)}
                className={inputClass}
              >
                {(settings?.llm.availableProviders ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Model
              </label>
              <select
                value={llmModel}
                onChange={(e) => setLlmModel(e.target.value)}
                className={inputClass}
              >
                {(activeProviderMeta?.suggestedModels ?? ['gemini-2.5-flash']).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
                <option value="__custom__">Custom model ID...</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                API Token {settings?.llm.hasApiKey ? '(leave blank to keep)' : '*'}
              </label>
              <input
                type="password"
                value={llmApiKey}
                onChange={(e) => setLlmApiKey(e.target.value)}
                placeholder="Paste Gemini API key"
                className={inputClass}
              />
            </div>
          </div>

          {llmModel === '__custom__' && (
            <div className="mt-3">
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Custom Model Identifier
              </label>
              <input
                type="text"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="e.g. gemini-2.5-flash-lite"
                className={`${inputClass} max-w-md`}
              />
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={llmSaving}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            >
              {llmSaving ? 'Saving...' : 'Save LLM Settings'}
            </button>

            <button
              type="button"
              onClick={() => void handleTestLlm()}
              disabled={llmTesting}
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {llmTesting ? 'Testing...' : 'Test Connection'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
