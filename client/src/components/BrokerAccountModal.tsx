import { useEffect, useState } from 'react';
import { ExternalLink, KeyRound, X } from 'lucide-react';
import { api, type BrokerAccountPayload } from '../api/client';
import type { ConnectableBrokerId, MaskedBrokerAccount, MaskedSettingsResponse } from '../types';

interface BrokerAccountModalProps {
  mode: 'add' | 'edit';
  account?: MaskedBrokerAccount;
  onClose: () => void;
  onSaved: (settings: MaskedSettingsResponse, message: string) => void;
}

export function BrokerAccountModal({
  mode,
  account,
  onClose,
  onSaved,
}: BrokerAccountModalProps) {
  const defaultRedirectUri =
    typeof window !== 'undefined' ? `${window.location.origin}/settings` : 'http://localhost:5173/settings';

  const [broker, setBroker] = useState<ConnectableBrokerId>(account?.broker ?? 'zerodha');
  const [tag, setTag] = useState(account?.tag ?? '');
  const [enabled, setEnabled] = useState(account?.enabled ?? true);

  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [refreshToken, setRefreshToken] = useState('');
  const [requestToken, setRequestToken] = useState('');
  const [redirectUri, setRedirectUri] = useState(account?.redirectUri ?? defaultRedirectUri);
  const [authCode, setAuthCode] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [saving, setSaving] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (account) {
      setBroker(account.broker);
      setTag(account.tag);
      setEnabled(account.enabled);
      setRedirectUri(account.redirectUri ?? defaultRedirectUri);
    }
  }, [account, defaultRedirectUri]);

  const effectiveBroker: ConnectableBrokerId = mode === 'edit' && account ? account.broker : broker;

  const hasApiKey = Boolean(apiKey.trim() || (mode === 'edit' && account?.hasApiKey));
  const hasApiSecret = Boolean(apiSecret.trim() || (mode === 'edit' && account?.hasApiSecret));
  const canOAuthLogin = hasApiKey && hasApiSecret;

  function buildPayload(): BrokerAccountPayload {
    const payload: BrokerAccountPayload = {
      tag: tag.trim(),
      enabled,
      apiKey: apiKey.trim() || undefined,
      apiSecret: apiSecret.trim() || undefined,
      accessToken: accessToken.trim() || undefined,
      refreshToken: refreshToken.trim() || undefined,
    };

    if (effectiveBroker === 'zerodha') {
      payload.requestToken = requestToken.trim() || undefined;
    } else {
      payload.redirectUri = redirectUri.trim() || undefined;
      payload.authCode = authCode.trim() || undefined;
    }

    return payload;
  }

  async function saveAccount(): Promise<{
    account: MaskedBrokerAccount;
    settings: MaskedSettingsResponse;
  }> {
    const cleanTag = tag.trim();
    if (!cleanTag) {
      throw new Error('Please enter a unique tag for this account (e.g. Personal, Dad).');
    }

    const payload = buildPayload();
    if (mode === 'add') {
      return api.createAccount({
        ...payload,
        broker: effectiveBroker,
        tag: cleanTag,
      });
    }
    return api.updateAccount(account!.id, payload);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const result = await saveAccount();
      const brokerName = effectiveBroker === 'zerodha' ? 'Zerodha Kite' : 'Upstox';
      onSaved(
        result.settings,
        mode === 'add'
          ? `Added ${brokerName} account "${result.account.tag}".`
          : `Updated ${brokerName} account "${result.account.tag}".`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAndLogin() {
    setLoggingIn(true);
    setError(null);
    try {
      const result = await saveAccount();
      const targetAccount = result.account;
      sessionStorage.setItem(
        'pefi_oauth_pending',
        JSON.stringify({ broker: targetAccount.broker, accountId: targetAccount.id })
      );
      const { loginUrl } = await api.getAccountLoginUrl(
        targetAccount.id,
        effectiveBroker === 'upstox' ? redirectUri.trim() || defaultRedirectUri : undefined
      );
      window.location.assign(loginUrl);
    } catch (err) {
      setError((err as Error).message);
      setLoggingIn(false);
    }
  }

  const inputClass =
    'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-emerald-500/50 focus:outline-none dark:border-slate-800 dark:bg-slate-950/80 dark:text-slate-100 dark:placeholder-slate-500';
  const subInputClass =
    'w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-emerald-500/50 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:placeholder-slate-500';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/25 dark:text-emerald-400">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {mode === 'add' ? 'Add Broker API' : `Edit ${effectiveBroker === 'zerodha' ? 'Zerodha' : 'Upstox'} Account`}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {mode === 'add'
                  ? 'Select a broker, assign a unique tag, and enter API credentials.'
                  : 'Update tag or rotate encrypted tokens. Leave secret fields blank to keep existing values.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Broker selection */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Broker Platform
            </label>
            {mode === 'add' ? (
              <div className="grid grid-cols-2 gap-2">
                {([
                  { id: 'zerodha', label: 'Zerodha Kite', sub: 'Equities & Coin MF' },
                  { id: 'upstox', label: 'Upstox API v2', sub: 'Equities & MF' },
                ] as const).map((opt) => {
                  const active = broker === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setBroker(opt.id);
                        setError(null);
                      }}
                      className={[
                        'rounded-xl border px-3 py-2.5 text-left transition-colors',
                        active
                          ? 'border-emerald-500 bg-emerald-500/10 text-emerald-900 dark:text-emerald-100'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700',
                      ].join(' ')}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[11px] opacity-75">{opt.sub}</div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
                {effectiveBroker === 'zerodha' ? 'Zerodha Kite Connect' : 'Upstox API v2'}
              </div>
            )}
          </div>

          {/* Account Tag */}
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Account Tag *{' '}
                <span className="font-normal text-slate-500">(unique per broker)</span>
              </label>
              <input
                type="text"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                placeholder="e.g. Personal, Dad, Joint"
                maxLength={40}
                className={inputClass}
                required
              />
            </div>

            {mode === 'edit' && (
              <div className="pt-6">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-600"
                  />
                  <span>Active</span>
                </label>
              </div>
            )}
          </div>

          {/* Broker-specific fields */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {effectiveBroker === 'zerodha' ? 'API Key *' : 'API Key (Client ID)'}
              </label>
              {mode === 'edit' && account?.apiKeyMasked && (
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  Saved: {account.apiKeyMasked}
                </span>
              )}
            </div>
            <input
              type="text"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                mode === 'edit' && account?.hasApiKey
                  ? 'Enter new API key to replace saved value'
                  : effectiveBroker === 'zerodha'
                    ? 'Kite api_key'
                    : 'Upstox api_key / client_id'
              }
              className={inputClass}
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {effectiveBroker === 'zerodha' ? 'API Secret' : 'API Secret (Client Secret)'}
              </label>
              {mode === 'edit' && account?.hasApiSecret && (
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                  Secret saved
                </span>
              )}
            </div>
            <input
              type="password"
              value={apiSecret}
              onChange={(e) => setApiSecret(e.target.value)}
              placeholder={
                mode === 'edit' && account?.hasApiSecret
                  ? 'Enter new API secret to replace saved value'
                  : 'Required for OAuth login flow'
              }
              className={inputClass}
            />
          </div>

          {effectiveBroker === 'upstox' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Redirect URI
              </label>
              <input
                type="text"
                value={redirectUri}
                onChange={(e) => setRedirectUri(e.target.value)}
                placeholder={defaultRedirectUri}
                className={inputClass}
              />
            </div>
          )}

          {effectiveBroker === 'zerodha' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800/80 dark:bg-slate-950/40 dark:text-slate-400">
              Set your Kite app Redirect URL to{' '}
              <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                {defaultRedirectUri}
              </code>
              , then click <strong>Save &amp; Login</strong> (or paste a direct Access Token below).
            </div>
          )}

          {/* Direct / Manual Token section */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800/80 dark:bg-slate-950/40">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex w-full items-center justify-between text-left text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              <span>
                {effectiveBroker === 'zerodha'
                  ? 'Direct Access Token / Request Token (Optional)'
                  : 'Direct Access Token / Auth Code (Optional)'}
              </span>
              <span className="text-[11px] text-slate-500">
                {showAdvanced ? 'Hide' : 'Show'}
              </span>
            </button>

            {showAdvanced && (
              <div className="mt-3 space-y-2.5">
                {mode === 'edit' && account?.accessTokenMasked && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Saved Access Token:{' '}
                    <span className="font-mono text-slate-700 dark:text-slate-200">
                      {account.accessTokenMasked}
                    </span>
                  </div>
                )}
                <input
                  type="password"
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder={
                    mode === 'edit' && account?.hasAccessToken
                      ? 'New direct access_token (leave blank to keep)'
                      : 'Direct access_token (optional)'
                  }
                  className={subInputClass}
                />

                {effectiveBroker === 'zerodha' ? (
                  <>
                    <input
                      type="text"
                      value={requestToken}
                      onChange={(e) => setRequestToken(e.target.value)}
                      placeholder="Paste request_token from Kite redirect to exchange"
                      className={subInputClass}
                    />
                    <input
                      type="password"
                      value={refreshToken}
                      onChange={(e) => setRefreshToken(e.target.value)}
                      placeholder={
                        mode === 'edit' && account?.hasRefreshToken
                          ? 'New refresh_token (leave blank to keep)'
                          : 'Refresh Token (if issued)'
                      }
                      className={subInputClass}
                    />
                  </>
                ) : (
                  <input
                    type="text"
                    value={authCode}
                    onChange={(e) => setAuthCode(e.target.value)}
                    placeholder="Paste authorization code from Upstox redirect to exchange"
                    className={subInputClass}
                  />
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>

            {canOAuthLogin && (
              <button
                type="button"
                disabled={saving || loggingIn}
                onClick={() => void handleSaveAndLogin()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>
                  {loggingIn
                    ? 'Connecting...'
                    : `Save & Login with ${effectiveBroker === 'zerodha' ? 'Kite' : 'Upstox'}`}
                </span>
              </button>
            )}

            <button
              type="submit"
              disabled={saving || loggingIn}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
            >
              {saving ? 'Saving...' : mode === 'add' ? 'Add Account' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
