import { useEffect, useState } from 'react';
import { ExternalLink, KeyRound, X } from 'lucide-react';
import { api, type BrokerAccountPayload } from '../api/client';
import type { ConnectableBrokerId, MaskedBrokerAccount, MaskedSettingsResponse } from '../types';
import {
  syncBrokerAnalyticsProperties,
  trackBrokerRegistered,
  type BrokerAuthMethod,
} from '../utils/analytics';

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
  const [totpSecret, setTotpSecret] = useState('');
  const [pin, setPin] = useState('');
  const [userId, setUserId] = useState(account?.userId ?? '');
  const [password, setPassword] = useState('');
  const [removeTotpSecret, setRemoveTotpSecret] = useState(false);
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
      setUserId(account.userId ?? '');
      setRemoveTotpSecret(false);
    }
  }, [account, defaultRedirectUri]);

  const effectiveBroker: ConnectableBrokerId = mode === 'edit' && account ? account.broker : broker;

  const hasApiKey = Boolean(apiKey.trim() || (mode === 'edit' && account?.hasApiKey));
  const hasApiSecret = Boolean(apiSecret.trim() || (mode === 'edit' && account?.hasApiSecret));
  const hasSavedTotp =
    mode === 'edit' &&
    !removeTotpSecret &&
    (effectiveBroker === 'upstox'
      ? Boolean(account?.hasTotpSecret && account?.hasPin)
      : effectiveBroker === 'indmoney'
        ? Boolean(account?.hasApiKey && account?.hasTotpSecret && account?.hasPin)
        : Boolean(account?.hasTotpSecret && account?.hasPassword && account?.userId));
  const hasTotpConfigured =
    !removeTotpSecret &&
    (Boolean(totpSecret.trim()) || hasSavedTotp);
  const canOAuthLogin =
    effectiveBroker !== 'indmoney' && hasApiKey && hasApiSecret && !hasTotpConfigured;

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
      if (mode === 'edit' && removeTotpSecret) {
        payload.removeTotpSecret = true;
      } else {
        payload.userId = userId.trim() || undefined;
        payload.password = password || undefined;
        payload.totpSecret = totpSecret.trim() || undefined;
      }
    } else if (effectiveBroker === 'indmoney') {
      if (mode === 'edit' && removeTotpSecret) {
        payload.removeTotpSecret = true;
      } else {
        payload.totpSecret = totpSecret.trim() || undefined;
        payload.pin = pin.trim() || undefined;
      }
    } else {
      payload.redirectUri = redirectUri.trim() || undefined;
      payload.authCode = authCode.trim() || undefined;
      if (mode === 'edit' && removeTotpSecret) {
        payload.removeTotpSecret = true;
      } else {
        payload.totpSecret = totpSecret.trim() || undefined;
        payload.pin = pin.trim() || undefined;
      }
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

    if (effectiveBroker === 'upstox' && !removeTotpSecret) {
      const nextHasTotp = Boolean(totpSecret.trim() || (mode === 'edit' && account?.hasTotpSecret));
      const nextHasPin = Boolean(pin.trim() || (mode === 'edit' && account?.hasPin));
      if (totpSecret.trim() && !nextHasPin) {
        throw new Error('Please enter your 6-digit Upstox login PIN along with the TOTP secret.');
      }
      if (pin.trim() && !nextHasTotp) {
        throw new Error('Please enter your Upstox Base32 TOTP secret along with the login PIN.');
      }
      if (pin.trim() && !/^\d{6}$/.test(pin.trim())) {
        throw new Error('Upstox login PIN must be exactly 6 digits.');
      }
    }

    if (effectiveBroker === 'zerodha' && !removeTotpSecret) {
      const nextHasTotp = Boolean(totpSecret.trim() || (mode === 'edit' && account?.hasTotpSecret));
      const nextHasPassword = Boolean(password || (mode === 'edit' && account?.hasPassword));
      const nextHasUserId = Boolean(userId.trim() || (mode === 'edit' && account?.userId));
      const wantsTotp = Boolean(totpSecret.trim() || password);

      if (wantsTotp || (nextHasTotp && nextHasPassword)) {
        if (!hasApiSecret) {
          throw new Error('Zerodha API Secret is required for TOTP login.');
        }
        if (!nextHasUserId) {
          throw new Error('Please enter your Zerodha User ID for TOTP login.');
        }
        if (!nextHasPassword) {
          throw new Error('Please enter your Zerodha Kite password along with the TOTP secret.');
        }
        if (!nextHasTotp) {
          throw new Error('Please enter your Zerodha Base32 TOTP secret along with the password.');
        }
      }
    }

    if (effectiveBroker === 'indmoney') {
      const nextHasAccessToken = Boolean(
        accessToken.trim() || (mode === 'edit' && account?.hasAccessToken)
      );
      if (removeTotpSecret) {
        if (!nextHasAccessToken) {
          throw new Error(
            'Please provide a direct Access Token when removing INDmoney TOTP credentials.'
          );
        }
      } else {
        const nextHasTotp = Boolean(
          totpSecret.trim() || (mode === 'edit' && account?.hasTotpSecret)
        );
        const nextHasPin = Boolean(pin.trim() || (mode === 'edit' && account?.hasPin));
        const wantsTotp = Boolean(totpSecret.trim() || pin.trim() || apiKey.trim());

        if (wantsTotp || (nextHasTotp && nextHasPin)) {
          if (!hasApiKey) {
            throw new Error('Please enter your INDmoney Client ID (x-api-key) for TOTP login.');
          }
          if (!nextHasPin) {
            throw new Error('Please enter your INDmoney account MPIN along with the TOTP secret.');
          }
          if (!nextHasTotp) {
            throw new Error('Please enter your INDmoney Base32 TOTP secret along with the MPIN.');
          }
        } else if (!nextHasAccessToken) {
          throw new Error(
            'Provide your INDmoney Client ID + MPIN + TOTP Secret, or paste a direct Access Token.'
          );
        }
      }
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
      if (mode === 'add') {
        const authMethod: BrokerAuthMethod = result.account.hasTotpSecret
          ? 'totp'
          : accessToken.trim()
            ? 'access_token'
            : 'oauth';
        trackBrokerRegistered({
          broker: effectiveBroker,
          authMethod,
          accounts: result.settings.accounts,
        });
      }
      syncBrokerAnalyticsProperties(result.settings.accounts, result.settings.demo.connected);
      const brokerName =
        effectiveBroker === 'zerodha'
          ? 'Zerodha Kite'
          : effectiveBroker === 'upstox'
            ? 'Upstox'
            : 'INDmoney';
      onSaved(
        result.settings,
        mode === 'add'
          ? result.account.hasTotpSecret && result.account.connected
            ? `Added & connected ${brokerName} account "${result.account.tag}" via TOTP.`
            : `Added ${brokerName} account "${result.account.tag}".`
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
      if (mode === 'add') {
        trackBrokerRegistered({
          broker: effectiveBroker,
          authMethod: 'oauth',
          accounts: result.settings.accounts,
          useBeacon: true,
        });
      }
      syncBrokerAnalyticsProperties(result.settings.accounts, result.settings.demo.connected);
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

  const inputClass = 'pefi-input w-full px-3 py-2 text-xs';
  const subInputClass = 'pefi-input w-full rounded-lg px-3 py-1.5 text-xs';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="pefi-scroll max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-300 bg-white p-6 shadow-2xl ring-1 ring-slate-900/5 dark:border-slate-700 dark:bg-slate-900 dark:ring-white/10">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-700/80">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/25 dark:text-emerald-400">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {mode === 'add'
                  ? 'Add Broker API'
                  : `Edit ${
                      effectiveBroker === 'zerodha'
                        ? 'Zerodha'
                        : effectiveBroker === 'upstox'
                          ? 'Upstox'
                          : 'INDmoney'
                    } Account`}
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
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {([
                  { id: 'zerodha', label: 'Zerodha Kite', sub: 'Equities & Coin MF' },
                  { id: 'upstox', label: 'Upstox API v2', sub: 'Equities & MF' },
                  { id: 'indmoney', label: 'INDmoney', sub: 'INDstocks Equities' },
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
                          ? 'border-emerald-500 bg-emerald-500/10 text-emerald-900 ring-1 ring-emerald-500/20 dark:text-emerald-100'
                          : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-600',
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
                {effectiveBroker === 'zerodha'
                  ? 'Zerodha Kite Connect'
                  : effectiveBroker === 'upstox'
                    ? 'Upstox API v2'
                    : 'INDmoney (INDstocks API)'}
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
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-300">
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
          {effectiveBroker !== 'indmoney' && (
            <>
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
                      : effectiveBroker === 'upstox' && hasTotpConfigured
                        ? 'Optional when using TOTP login (required for OAuth)'
                        : effectiveBroker === 'zerodha'
                          ? 'Required for Kite login & token exchange'
                          : 'Required for OAuth login flow'
                  }
                  className={inputClass}
                />
              </div>
            </>
          )}

          {effectiveBroker === 'indmoney' && (
            <>
              <div className="pefi-inset p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      Automated TOTP Login (Recommended)
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                      Provide your Client ID (<code className="font-mono">x-api-key</code>), account
                      MPIN, and Base32 TOTP secret from{' '}
                      <code className="font-mono">indstocks.com/app/api-trading/access-tokens</code>{' '}
                      to generate &amp; auto-refresh tokens daily. Leave blank to paste a direct
                      Access Token below.
                    </p>
                  </div>
                  {mode === 'edit' && account?.hasTotpSecret && !removeTotpSecret && (
                    <button
                      type="button"
                      onClick={() => {
                        setRemoveTotpSecret(true);
                        setApiKey('');
                        setTotpSecret('');
                        setPin('');
                      }}
                      className="rounded-lg border border-rose-500/30 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 transition-colors hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
                    >
                      Remove TOTP secret
                    </button>
                  )}
                </div>

                {removeTotpSecret ? (
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                    <span>
                      Client ID, MPIN &amp; TOTP secret will be removed on save. Ensure a direct
                      Access Token is saved or pasted below.
                    </span>
                    <button
                      type="button"
                      onClick={() => setRemoveTotpSecret(false)}
                      className="shrink-0 font-semibold underline hover:no-underline"
                    >
                      Undo
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          Client ID (x-api-key)
                        </label>
                        {mode === 'edit' && account?.apiKeyMasked && (
                          <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                            {account.apiKeyMasked}
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        placeholder={
                          mode === 'edit' && account?.hasApiKey
                            ? 'Enter new Client ID'
                            : 'Client ID from TOTP setup'
                        }
                        className={subInputClass}
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          Account MPIN
                        </label>
                        {mode === 'edit' && account?.hasPin && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                            Saved
                          </span>
                        )}
                      </div>
                      <input
                        type="password"
                        inputMode="numeric"
                        value={pin}
                        onChange={(e) => setPin(e.target.value)}
                        placeholder={
                          mode === 'edit' && account?.hasPin
                            ? 'Enter new MPIN'
                            : 'INDmoney MPIN'
                        }
                        className={subInputClass}
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          TOTP Secret (Base32)
                        </label>
                        {mode === 'edit' && account?.hasTotpSecret && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                            Saved
                          </span>
                        )}
                      </div>
                      <input
                        type="password"
                        value={totpSecret}
                        onChange={(e) => setTotpSecret(e.target.value)}
                        placeholder={
                          mode === 'edit' && account?.hasTotpSecret
                            ? 'Enter new TOTP secret'
                            : 'Base32 secret from QR'
                        }
                        className={subInputClass}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Direct Access Token{' '}
                    <span className="font-normal text-slate-500">
                      (optional if TOTP configured; expires 07:00 IST daily)
                    </span>
                  </label>
                  {mode === 'edit' && account?.accessTokenMasked && (
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      Saved: {account.accessTokenMasked}
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder={
                    mode === 'edit' && account?.hasAccessToken
                      ? 'Enter new access_token to replace saved value'
                      : 'Paste access_token from INDstocks dashboard'
                  }
                  className={inputClass}
                />
              </div>
            </>
          )}

          {effectiveBroker === 'upstox' && (
            <>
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

              <div className="pefi-inset p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      Automated TOTP Login (Optional)
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                      Provide your Base32 TOTP secret and 6-digit PIN to generate &amp; auto-refresh
                      tokens without browser login. Leave blank to use the standard OAuth flow.
                    </p>
                  </div>
                  {mode === 'edit' && account?.hasTotpSecret && !removeTotpSecret && (
                    <button
                      type="button"
                      onClick={() => {
                        setRemoveTotpSecret(true);
                        setTotpSecret('');
                        setPin('');
                      }}
                      className="rounded-lg border border-rose-500/30 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 transition-colors hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
                    >
                      Remove TOTP secret
                    </button>
                  )}
                </div>

                {removeTotpSecret ? (
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                    <span>
                      TOTP secret &amp; PIN will be removed on save. Upstox will use the standard
                      OAuth login flow.
                    </span>
                    <button
                      type="button"
                      onClick={() => setRemoveTotpSecret(false)}
                      className="shrink-0 font-semibold underline hover:no-underline"
                    >
                      Undo
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          TOTP Secret (Base32)
                        </label>
                        {mode === 'edit' && account?.hasTotpSecret && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                            Saved
                          </span>
                        )}
                      </div>
                      <input
                        type="password"
                        value={totpSecret}
                        onChange={(e) => setTotpSecret(e.target.value)}
                        placeholder={
                          mode === 'edit' && account?.hasTotpSecret
                            ? 'Enter new TOTP secret to replace'
                            : 'Base32 secret from QR setup'
                        }
                        className={subInputClass}
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          Login PIN (6 digits)
                        </label>
                        {mode === 'edit' && account?.hasPin && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                            Saved
                          </span>
                        )}
                      </div>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={pin}
                        onChange={(e) => setPin(e.target.value)}
                        placeholder={
                          mode === 'edit' && account?.hasPin
                            ? 'Enter new 6-digit PIN to replace'
                            : '6-digit login PIN'
                        }
                        className={subInputClass}
                      />
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {effectiveBroker === 'zerodha' && (
            <>
              <div className="pefi-inset p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      Automated TOTP Login (Optional)
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                      Provide your Kite User ID, password, and Base32 TOTP secret (along with API
                      Key &amp; Secret) to generate &amp; auto-refresh sessions without browser
                      login. Leave blank to use the standard Kite OAuth flow.
                    </p>
                  </div>
                  {mode === 'edit' && account?.hasTotpSecret && !removeTotpSecret && (
                    <button
                      type="button"
                      onClick={() => {
                        setRemoveTotpSecret(true);
                        setTotpSecret('');
                        setPassword('');
                      }}
                      className="rounded-lg border border-rose-500/30 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 transition-colors hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
                    >
                      Remove TOTP secret
                    </button>
                  )}
                </div>

                {removeTotpSecret ? (
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                    <span>
                      TOTP secret &amp; password will be removed on save. Zerodha will use the
                      standard Kite OAuth login flow.
                    </span>
                    <button
                      type="button"
                      onClick={() => setRemoveTotpSecret(false)}
                      className="shrink-0 font-semibold underline hover:no-underline"
                    >
                      Undo
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          Kite User ID
                        </label>
                        {mode === 'edit' && account?.userId && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                            Saved
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        value={userId}
                        onChange={(e) => setUserId(e.target.value)}
                        placeholder="e.g. AB1234"
                        className={subInputClass}
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          Kite Password
                        </label>
                        {mode === 'edit' && account?.hasPassword && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                            Saved
                          </span>
                        )}
                      </div>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={
                          mode === 'edit' && account?.hasPassword
                            ? 'Enter new password to replace'
                            : 'Kite login password'
                        }
                        className={subInputClass}
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          TOTP Secret (Base32)
                        </label>
                        {mode === 'edit' && account?.hasTotpSecret && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                            Saved
                          </span>
                        )}
                      </div>
                      <input
                        type="password"
                        value={totpSecret}
                        onChange={(e) => setTotpSecret(e.target.value)}
                        placeholder={
                          mode === 'edit' && account?.hasTotpSecret
                            ? 'Enter new TOTP secret'
                            : 'Base32 secret from QR'
                        }
                        className={subInputClass}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="pefi-inset px-3 py-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                Set your Kite app Redirect URL to{' '}
                <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                  {defaultRedirectUri}
                </code>
                {hasTotpConfigured
                  ? ' (required so Kite returns a request_token during TOTP login).'
                  : ', then click Save & Login (or paste a direct Access Token below).'}
              </div>
            </>
          )}

          {/* Direct / Manual Token section */}
          {effectiveBroker !== 'indmoney' && (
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
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-700/80">
            <button
              type="button"
              onClick={onClose}
              className="pefi-btn-secondary rounded-xl px-3.5 py-2 text-xs font-medium"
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
              {saving
                ? (effectiveBroker === 'upstox' && (totpSecret.trim() || pin.trim())) ||
                  (effectiveBroker === 'indmoney' && (totpSecret.trim() || pin.trim())) ||
                  (effectiveBroker === 'zerodha' && (totpSecret.trim() || password))
                  ? 'Connecting...'
                  : 'Saving...'
                : mode === 'add'
                  ? hasTotpConfigured
                    ? 'Add & Connect (TOTP)'
                    : 'Add Account'
                  : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
