import { useCallback, useEffect, useState } from 'react';
import {
  BarChart2,
  Bot,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { BrokerAccountModal } from '../components/BrokerAccountModal';
import type {
  ConnectableBrokerId,
  LlmProviderId,
  MaskedBrokerAccount,
  MaskedSettingsResponse,
} from '../types';
import {
  isAnalyticsConfigured,
  isAnalyticsOptedOut,
  setAnalyticsOptOut,
  syncAiAgentAnalyticsProperties,
  syncBrokerAnalyticsProperties,
  trackAiAgentConnectionTested,
  trackAiAgentSetup,
  trackBrokerOAuthConnected,
  trackBrokerRemoved,
} from '../utils/analytics';
import { brokerLabel, formatTimestamp } from '../utils/format';

export function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [settings, setSettings] = useState<MaskedSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);

  // Add / Edit modal state
  const [modalState, setModalState] = useState<
    { open: false } | { open: true; mode: 'add' } | { open: true; mode: 'edit'; account: MaskedBrokerAccount }
  >({ open: false });

  // LLM form
  const [llmProvider, setLlmProvider] = useState<LlmProviderId>('gemini');
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmModel, setLlmModel] = useState('gemini-2.5-flash');
  const [customModel, setCustomModel] = useState('');
  const [llmSaving, setLlmSaving] = useState(false);
  const [llmTesting, setLlmTesting] = useState(false);
  const [analyticsOptedOut, setAnalyticsOptedOutState] = useState<boolean>(() =>
    isAnalyticsOptedOut()
  );
  const analyticsConfigured = isAnalyticsConfigured();

  const loadSettings = useCallback(async (oauthConnectedBroker?: ConnectableBrokerId) => {
    try {
      const data = await api.getSettings();
      setSettings(data);
      syncBrokerAnalyticsProperties(data.accounts, data.demo.connected);
      syncAiAgentAnalyticsProperties(data.llm.configured);
      if (oauthConnectedBroker) {
        trackBrokerOAuthConnected({
          broker: oauthConnectedBroker,
          accounts: data.accounts,
        });
      }
      setLlmProvider(data.llm.provider);
      const suggested =
        data.llm.availableProviders.find((p) => p.id === data.llm.provider)?.suggestedModels ?? [];
      if (suggested.includes(data.llm.model)) {
        setLlmModel(data.llm.model);
        setCustomModel('');
      } else {
        setLlmModel('__custom__');
        setCustomModel(data.llm.model);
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

  // Handle Kite Connect (?request_token=...) and Upstox (?code=...&state=...) redirect callbacks
  useEffect(() => {
    const requestToken = searchParams.get('request_token');
    const kiteStatus = searchParams.get('status');
    const zerodhaState = searchParams.get('zerodha');
    const zerodhaError = searchParams.get('zerodha_error');

    const upstoxCode = searchParams.get('code');
    const upstoxStateParam = searchParams.get('state') ?? undefined;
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
      void loadSettings('zerodha');
      return;
    }

    if (upstoxState === 'connected') {
      setToast({ type: 'success', text: 'Upstox login completed and session saved!' });
      setSearchParams({}, { replace: true });
      void loadSettings('upstox');
      return;
    }

    const readPendingAccountId = (expectedBroker: 'zerodha' | 'upstox'): string | undefined => {
      try {
        const raw = sessionStorage.getItem('pefi_oauth_pending');
        if (!raw) return undefined;
        const parsed = JSON.parse(raw) as { broker?: string; accountId?: string };
        sessionStorage.removeItem('pefi_oauth_pending');
        if (parsed.broker === expectedBroker && parsed.accountId) {
          return parsed.accountId;
        }
      } catch {
        // ignore storage errors
      }
      return undefined;
    };

    if (requestToken) {
      if (kiteStatus && kiteStatus !== 'success') {
        setToast({ type: 'error', text: `Zerodha login returned status: ${kiteStatus}` });
        setSearchParams({}, { replace: true });
        return;
      }

      const accountId = readPendingAccountId('zerodha');
      setSearchParams({}, { replace: true });
      api
        .completeOAuthCallback({
          broker: 'zerodha',
          accountId,
          requestToken,
        })
        .then(({ account, settings: updated }) => {
          setSettings(updated);
          syncBrokerAnalyticsProperties(updated.accounts, updated.demo.connected);
          trackBrokerOAuthConnected({ broker: account.broker, accounts: updated.accounts });
          const who = account.userName || account.userId;
          setToast({
            type: 'success',
            text: who
              ? `Connected Zerodha (${account.tag}) as ${who}!`
              : `Zerodha (${account.tag}) session generated and encrypted!`,
          });
        })
        .catch((err: Error) => {
          setToast({ type: 'error', text: err.message });
        });
      return;
    }

    if (upstoxCode) {
      const accountId = readPendingAccountId('upstox');
      setSearchParams({}, { replace: true });
      const fallbackRedirect =
        typeof window !== 'undefined' ? `${window.location.origin}/settings` : undefined;

      api
        .completeOAuthCallback({
          broker: 'upstox',
          accountId,
          state: upstoxStateParam,
          code: upstoxCode,
          redirectUri: fallbackRedirect,
        })
        .then(({ account, settings: updated }) => {
          setSettings(updated);
          syncBrokerAnalyticsProperties(updated.accounts, updated.demo.connected);
          trackBrokerOAuthConnected({ broker: account.broker, accounts: updated.accounts });
          const who = account.userName || account.userId;
          setToast({
            type: 'success',
            text: who
              ? `Connected Upstox (${account.tag}) as ${who}!`
              : `Upstox (${account.tag}) access token generated and encrypted!`,
          });
        })
        .catch((err: Error) => {
          setToast({ type: 'error', text: err.message });
        });
    }
  }, [searchParams, setSearchParams, loadSettings]);

  async function handleAccountLogin(account: MaskedBrokerAccount) {
    setBusyAccountId(account.id);
    setToast(null);
    try {
      sessionStorage.setItem(
        'pefi_oauth_pending',
        JSON.stringify({ broker: account.broker, accountId: account.id })
      );
      const fallbackRedirect =
        typeof window !== 'undefined' ? `${window.location.origin}/settings` : undefined;
      const { loginUrl } = await api.getAccountLoginUrl(
        account.id,
        account.broker === 'upstox' ? account.redirectUri || fallbackRedirect : undefined
      );
      window.location.assign(loginUrl);
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
      setBusyAccountId(null);
    }
  }

  async function handleRefreshAccount(account: MaskedBrokerAccount) {
    setBusyAccountId(account.id);
    setToast(null);
    try {
      const result = await api.refreshAccountToken(account.id);
      setSettings(result.settings);
      setToast({
        type: 'success',
        text: `${brokerLabel(account.broker)} (${account.tag}) token refreshed at ${formatTimestamp(
          result.refreshedAt
        )}.`,
      });
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
    } finally {
      setBusyAccountId(null);
    }
  }

  async function handleDeleteAccount(account: MaskedBrokerAccount) {
    setBusyAccountId(account.id);
    setToast(null);
    try {
      const updated = await api.deleteAccount(account.id);
      setSettings(updated);
      trackBrokerRemoved({ broker: account.broker, accounts: updated.accounts });
      syncBrokerAnalyticsProperties(updated.accounts, updated.demo.connected);
      setToast({
        type: 'success',
        text: `Removed ${brokerLabel(account.broker)} account "${account.tag}".`,
      });
    } catch (err) {
      setToast({ type: 'error', text: (err as Error).message });
    } finally {
      setBusyAccountId(null);
    }
  }

  async function handleToggleDemo() {
    if (!settings) return;
    setToast(null);
    try {
      const updated = await api.setDemoMode(!settings.demo.connected);
      setSettings(updated);
      syncBrokerAnalyticsProperties(updated.accounts, updated.demo.connected);
      setToast({
        type: 'success',
        text: updated.demo.connected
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

    const isInitialSetup = !(settings?.llm.configured ?? false);
    const apiKeyUpdated = Boolean(llmApiKey.trim());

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
      trackAiAgentSetup({
        provider: updated.llm.provider,
        model: updated.llm.model,
        isInitialSetup,
        apiKeyUpdated,
      });
      syncAiAgentAnalyticsProperties(updated.llm.configured);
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
    const targetModel = resolvedModel() || settings?.llm.model || 'gemini-2.5-flash';
    try {
      const result = await api.testLlmConnection({
        provider: llmProvider,
        apiKey: llmApiKey || undefined,
        model: resolvedModel() || undefined,
      });
      trackAiAgentConnectionTested({
        provider: llmProvider,
        model: targetModel,
        success: true,
      });
      setToast({ type: 'success', text: result.message });
    } catch (err) {
      trackAiAgentConnectionTested({
        provider: llmProvider,
        model: targetModel,
        success: false,
      });
      setToast({ type: 'error', text: (err as Error).message });
    } finally {
      setLlmTesting(false);
    }
  }

  function handleToggleAnalytics() {
    const nextOptOut = !analyticsOptedOut;
    setAnalyticsOptOut(nextOptOut);
    setAnalyticsOptedOutState(nextOptOut);
    if (!nextOptOut && settings) {
      syncBrokerAnalyticsProperties(settings.accounts, settings.demo.connected);
      syncAiAgentAnalyticsProperties(settings.llm.configured);
    }
    setToast({
      type: 'success',
      text: nextOptOut
        ? 'Anonymous usage analytics disabled for this browser.'
        : analyticsConfigured
          ? 'Anonymous usage analytics enabled for this browser.'
          : 'Preference saved (analytics remains inactive because no GA4 Measurement ID is configured).',
    });
  }

  if (loading) {
    return <div className="p-6 text-sm text-slate-500 dark:text-slate-400">Loading settings...</div>;
  }

  const activeProviderMeta = settings?.llm.availableProviders.find(
    (p) => p.id === llmProvider
  );

  const inputClass = 'pefi-input w-full px-3 py-2 text-xs';
  const cardClass = 'pefi-card';

  const accounts = settings?.accounts ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 pb-20 sm:p-6 sm:pb-20 md:pb-6">
      <header className="border-b border-slate-300/80 pb-4 dark:border-slate-800">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Settings
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Connect one or more broker accounts with unique tags per broker and configure your
          backend LLM agent. All secrets are encrypted with AES-256-GCM on your Node server.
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

      {/* Broker Connections (Row-based) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Broker API Connections
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Add Zerodha, Upstox, or INDmoney accounts for yourself or family members using
                unique tags per broker.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setModalState({ open: true, mode: 'add' })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Broker API</span>
          </button>
        </div>

        <div className={`overflow-hidden ${cardClass}`}>
          {accounts.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                <KeyRound className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
                No broker accounts configured yet
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                Click <strong>Add Broker API</strong> to connect a Zerodha Kite, Upstox, or
                INDmoney account, or enable Demo Mode below to explore sample holdings.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-700/80">
              {accounts.map((acct) => {
                const isBusy = busyAccountId === acct.id;
                const usesTotp =
                  (acct.broker === 'upstox' && acct.hasTotpSecret && acct.hasPin) ||
                  (acct.broker === 'indmoney' &&
                    acct.hasApiKey &&
                    acct.hasTotpSecret &&
                    acct.hasPin) ||
                  (acct.broker === 'zerodha' &&
                    acct.hasTotpSecret &&
                    acct.hasPassword &&
                    Boolean(acct.userId));
                const canLogin =
                  acct.hasApiKey &&
                  (acct.hasApiSecret ||
                    ((acct.broker === 'upstox' || acct.broker === 'indmoney') && usesTotp));
                return (
                  <div
                    key={acct.id}
                    className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-slate-50/80 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-slate-800/35"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                          {acct.broker === 'zerodha'
                            ? 'Zerodha Kite'
                            : acct.broker === 'upstox'
                              ? 'Upstox API v2'
                              : 'INDmoney (INDstocks)'}
                        </span>

                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-indigo-500/25 dark:bg-indigo-500/15 dark:text-indigo-300">
                          <Tag className="h-3 w-3" />
                          {acct.tag}
                        </span>

                        {!acct.enabled ? (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            Disabled
                          </span>
                        ) : acct.connected ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Connected
                          </span>
                        ) : canLogin ? (
                          <span className="rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-500/30 dark:text-amber-300">
                            Login required
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            Incomplete
                          </span>
                        )}

                        {usesTotp && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2.5 py-0.5 text-xs font-medium text-sky-700 ring-1 ring-sky-500/25 dark:bg-sky-500/15 dark:text-sky-300">
                            <ShieldCheck className="h-3 w-3" />
                            TOTP Auto-Login
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                        {(acct.userName || acct.userId) && (
                          <span>
                            User:{' '}
                            <span className="font-medium text-slate-800 dark:text-slate-200">
                              {acct.userName ?? 'Authenticated'}
                              {acct.userId ? ` (${acct.userId})` : ''}
                            </span>
                          </span>
                        )}
                        {acct.apiKeyMasked && (
                          <span>
                            {acct.broker === 'indmoney' ? 'Client ID' : 'API Key'}:{' '}
                            <code className="font-mono text-slate-800 dark:text-slate-200">
                              {acct.apiKeyMasked}
                            </code>
                          </span>
                        )}
                        {acct.accessTokenMasked && (
                          <span>
                            Access Token:{' '}
                            <code className="font-mono text-slate-800 dark:text-slate-200">
                              {acct.accessTokenMasked}
                            </code>
                          </span>
                        )}
                        <span className="text-[11px] text-slate-500">
                          {acct.lastRefreshedAt
                            ? `Authenticated ${formatTimestamp(acct.lastRefreshedAt)}`
                            : `Updated ${formatTimestamp(acct.updatedAt)}`}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {usesTotp &&
                      acct.hasApiKey &&
                      (acct.broker === 'upstox' ||
                        acct.broker === 'indmoney' ||
                        acct.hasApiSecret) ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRefreshAccount(acct)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>{acct.connected ? 'Refresh (TOTP)' : 'Login (TOTP)'}</span>
                        </button>
                      ) : (
                        acct.hasApiKey &&
                        acct.hasApiSecret && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAccountLogin(acct)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>{acct.connected ? 'Re-login' : 'Login'}</span>
                          </button>
                        )
                      )}

                      {acct.connected && acct.broker === 'zerodha' && acct.hasRefreshToken && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRefreshAccount(acct)}
                          className="pefi-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Refresh</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setModalState({ open: true, mode: 'edit', account: acct })
                        }
                        className="pefi-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteAccount(acct)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
                        title={`Remove ${acct.tag}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span className="sr-only sm:not-sr-only">Delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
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
                Populate sample Zerodha &amp; Upstox stocks and mutual funds tagged as{' '}
                <strong>Demo</strong> without live tokens.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleToggleDemo()}
            className={[
              'rounded-xl px-4 py-2 text-xs font-semibold transition-colors',
              settings?.demo.connected
                ? 'border border-rose-500/30 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20'
                : 'border border-indigo-500/30 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/40 dark:bg-indigo-500/20 dark:text-indigo-200 dark:hover:bg-indigo-500/30',
            ].join(' ')}
          >
            {settings?.demo.connected ? 'Disable Demo Mode' : 'Enable Demo Mode'}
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

        <form onSubmit={handleSaveLlm} className={`overflow-hidden ${cardClass}`}>
          <div className="pefi-card-header flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Backend AI Provider &amp; Model
              </h3>
            </div>
            {settings?.llm.configured ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                Configured ({settings.llm.apiKeyMasked})
              </span>
            ) : (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-500 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700">
                Not configured
              </span>
            )}
          </div>

          <div className="p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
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
              className="pefi-btn-secondary rounded-xl px-4 py-2 text-xs font-medium disabled:opacity-50"
            >
              {llmTesting ? 'Testing...' : 'Test Connection'}
            </button>
          </div>
          </div>
        </form>
      </section>

      {/* Privacy & Analytics */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <BarChart2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Privacy &amp; Usage Analytics
          </h2>
        </div>

        <div className={`flex flex-wrap items-center justify-between gap-4 px-5 py-4 ${cardClass}`}>
          <div className="max-w-2xl space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Anonymous Google Analytics (GA4)
              </h3>
              {!analyticsConfigured ? (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700">
                  Not configured in this build
                </span>
              ) : analyticsOptedOut ? (
                <span className="rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-500/30 dark:text-amber-300">
                  Opted out
                </span>
              ) : (
                <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                  Active
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Shares only aggregate product usage counts (first-time app opens, number of connected
              brokers, AI agent setup, and AI interaction counts). Broker credentials, account tags,
              portfolio amounts, and chat messages are never sent.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={!analyticsOptedOut}
            aria-label="Toggle anonymous usage analytics"
            onClick={handleToggleAnalytics}
            className="flex shrink-0 items-center gap-2.5 rounded-xl border border-slate-300/85 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-950/75 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
          >
            <span>{analyticsOptedOut ? 'Analytics Off' : 'Analytics On'}</span>
            <span
              className={[
                'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
                !analyticsOptedOut ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700',
              ].join(' ')}
            >
              <span
                className={[
                  'inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform',
                  !analyticsOptedOut ? 'translate-x-4.5' : 'translate-x-1',
                ].join(' ')}
              />
            </span>
          </button>
        </div>
      </section>

      {modalState.open && (
        <BrokerAccountModal
          mode={modalState.mode}
          account={modalState.mode === 'edit' ? modalState.account : undefined}
          onClose={() => setModalState({ open: false })}
          onSaved={(updatedSettings, message) => {
            setSettings(updatedSettings);
            setModalState({ open: false });
            setToast({ type: 'success', text: message });
          }}
        />
      )}
    </div>
  );
}
