import type { ConnectableBrokerId, LlmProviderId, MaskedBrokerAccount } from '../types';

export const DEFAULT_GA_MEASUREMENT_ID = 'G-QDBYZ1DY6S';
export const ANALYTICS_OPT_OUT_STORAGE_KEY = 'pefi-analytics-opt-out';
export const ANALYTICS_FIRST_OPEN_STORAGE_KEY = 'pefi-analytics-first-open-tracked';

export type BrokerAuthMethod = 'totp' | 'oauth' | 'access_token';
export type AiInteractionSource =
  | 'manual_input'
  | 'insight_card'
  | 'starter_prompt'
  | 'follow_up';
export type AiOpenTrigger = 'sidebar' | 'mobile_fab' | 'insight_bridge';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface GtagFunction {
  (command: 'js', date: Date): void;
  (command: 'config', targetId: string, config?: Record<string, unknown>): void;
  (command: 'event', eventName: string, params?: Record<string, unknown>): void;
  (command: 'set', target: 'user_properties', properties: Record<string, unknown>): void;
}

export interface AnalyticsEnv {
  measurementId?: string;
  storage?: StorageLike | null;
  win?: (Window & { dataLayer?: unknown[]; gtag?: GtagFunction } & Record<string, unknown>) | null;
  doc?: Document | null;
}

const initializedIds = new Set<string>();
const loadedScriptIds = new Set<string>();

const DISABLED_ENV_VALUES = new Set(['disabled', 'off', 'false', 'none']);

export function normalizeMeasurementId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return DEFAULT_GA_MEASUREMENT_ID;
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_GA_MEASUREMENT_ID;
  if (DISABLED_ENV_VALUES.has(trimmed.toLowerCase())) return undefined;
  return trimmed;
}

function readViteMeasurementId(): string | undefined {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    return normalizeMeasurementId(metaEnv?.VITE_GA_MEASUREMENT_ID);
  } catch {
    return DEFAULT_GA_MEASUREMENT_ID;
  }
}

function defaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function defaultWindow(): AnalyticsEnv['win'] {
  if (typeof window === 'undefined') return null;
  return window as unknown as AnalyticsEnv['win'];
}

function defaultDocument(): Document | null {
  if (typeof document === 'undefined') return null;
  return document;
}

function resolveEnv(overrides?: AnalyticsEnv) {
  const measurementId =
    overrides && 'measurementId' in overrides
      ? overrides.measurementId?.trim() || undefined
      : readViteMeasurementId();
  const storage = overrides && 'storage' in overrides ? overrides.storage : defaultStorage();
  const win = overrides && 'win' in overrides ? overrides.win : defaultWindow();
  const doc = overrides && 'doc' in overrides ? overrides.doc : defaultDocument();
  return { measurementId, storage, win, doc };
}

export function isAnalyticsConfigured(overrides?: AnalyticsEnv): boolean {
  return Boolean(resolveEnv(overrides).measurementId);
}

export function isAnalyticsOptedOut(overrides?: AnalyticsEnv): boolean {
  const { storage } = resolveEnv(overrides);
  if (!storage) return false;
  try {
    return storage.getItem(ANALYTICS_OPT_OUT_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function isAnalyticsEnabled(overrides?: AnalyticsEnv): boolean {
  const { measurementId } = resolveEnv(overrides);
  if (!measurementId) return false;
  return !isAnalyticsOptedOut(overrides);
}

function syncGlobalDisableFlag(
  win: AnalyticsEnv['win'],
  measurementId: string | undefined,
  disabled: boolean
): void {
  if (!win || !measurementId) return;
  win[`ga-disable-${measurementId}`] = disabled;
}

function ensureGtagQueue(win: NonNullable<AnalyticsEnv['win']>): GtagFunction {
  if (!Array.isArray(win.dataLayer)) {
    win.dataLayer = [];
  }
  if (typeof win.gtag !== 'function') {
    win.gtag = function gtag() {
      // GA4 gtag.js expects `arguments` objects pushed to `dataLayer`
      // eslint-disable-next-line prefer-rest-params
      win.dataLayer!.push(arguments);
    } as unknown as GtagFunction;
  }
  return win.gtag;
}

function isGtmContainerId(id: string): boolean {
  return id.toUpperCase().startsWith('GTM-');
}

function buildScriptSrc(measurementId: string): string {
  const base = isGtmContainerId(measurementId)
    ? 'https://www.googletagmanager.com/gtm.js'
    : 'https://www.googletagmanager.com/gtag/js';
  return `${base}?id=${encodeURIComponent(measurementId)}`;
}

function injectGtagScript(doc: Document, measurementId: string): void {
  if (loadedScriptIds.has(measurementId)) return;
  const src = buildScriptSrc(measurementId);
  if (typeof doc.querySelector === 'function' && doc.querySelector(`script[src="${src}"]`)) {
    loadedScriptIds.add(measurementId);
    return;
  }
  const script = doc.createElement('script');
  script.async = true;
  script.src = src;
  const target = doc.head ?? doc.body ?? doc.documentElement;
  target?.appendChild(script);
  loadedScriptIds.add(measurementId);
}

function bootstrapTagManager(
  win: NonNullable<AnalyticsEnv['win']>,
  doc: Document | null | undefined,
  measurementId: string
): void {
  const gtag = ensureGtagQueue(win);
  if (doc) {
    injectGtagScript(doc, measurementId);
  }
  if (!initializedIds.has(measurementId)) {
    if (isGtmContainerId(measurementId)) {
      win.dataLayer!.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    }
    gtag('js', new Date());
    gtag('config', measurementId, {
      send_page_view: false,
      anonymize_ip: true,
    });
    initializedIds.add(measurementId);
  }
}

/**
 * Initialize Google Analytics 4 / Google Tag Manager (`gtag.js` or `gtm.js`)
 * when `VITE_GA_MEASUREMENT_ID` is set and the user has not opted out.
 * Safe to call multiple times.
 */
export function initAnalytics(overrides?: AnalyticsEnv): boolean {
  const { measurementId, storage, win, doc } = resolveEnv(overrides);
  if (!measurementId || !win) return false;

  const optedOut = isAnalyticsOptedOut({ measurementId, storage, win, doc });
  syncGlobalDisableFlag(win, measurementId, optedOut);
  if (optedOut) return false;

  bootstrapTagManager(win, doc, measurementId);
  trackWebappFirstOpen({ measurementId, storage, win, doc });
  return true;
}

export function setAnalyticsOptOut(optOut: boolean, overrides?: AnalyticsEnv): void {
  const { measurementId, storage, win, doc } = resolveEnv(overrides);
  if (storage) {
    try {
      storage.setItem(ANALYTICS_OPT_OUT_STORAGE_KEY, String(optOut));
    } catch {
      // Ignore storage failures
    }
  }
  syncGlobalDisableFlag(win, measurementId, optOut);
  if (!optOut) {
    initAnalytics({ measurementId, storage, win, doc });
  }
}

function emitEvent(
  eventName: string,
  params?: Record<string, unknown>,
  overrides?: AnalyticsEnv
): boolean {
  const { measurementId, storage, win, doc } = resolveEnv(overrides);
  if (!measurementId || !win) return false;
  if (isAnalyticsOptedOut({ measurementId, storage, win, doc })) return false;

  if (!initializedIds.has(measurementId)) {
    if (!initAnalytics({ measurementId, storage, win, doc })) {
      return false;
    }
  }

  const gtag = ensureGtagQueue(win);
  gtag('event', eventName, params ?? {});
  return true;
}

function setUserProperties(
  properties: Record<string, unknown>,
  overrides?: AnalyticsEnv
): boolean {
  const { measurementId, storage, win, doc } = resolveEnv(overrides);
  if (!measurementId || !win) return false;
  if (isAnalyticsOptedOut({ measurementId, storage, win, doc })) return false;

  if (!initializedIds.has(measurementId)) {
    if (!initAnalytics({ measurementId, storage, win, doc })) {
      return false;
    }
  }

  const gtag = ensureGtagQueue(win);
  gtag('set', 'user_properties', properties);
  return true;
}

/**
 * Fires `webapp_first_open` once per browser storage to track unique webapp
 * downloads/first-time activations alongside GA4's built-in `first_visit`.
 */
export function trackWebappFirstOpen(overrides?: AnalyticsEnv): boolean {
  const { measurementId, storage, win, doc } = resolveEnv(overrides);
  if (!measurementId || !win) return false;
  if (isAnalyticsOptedOut({ measurementId, storage, win, doc })) return false;

  try {
    if (storage?.getItem(ANALYTICS_FIRST_OPEN_STORAGE_KEY) === 'true') {
      return false;
    }
  } catch {
    return false;
  }

  bootstrapTagManager(win, doc, measurementId);
  const gtag = ensureGtagQueue(win);
  gtag('event', 'webapp_first_open', {
    app_name: 'PeFi',
  });

  try {
    storage?.setItem(ANALYTICS_FIRST_OPEN_STORAGE_KEY, 'true');
  } catch {
    // Ignore storage failures
  }
  return true;
}

/**
 * Tracks SPA route transitions without query strings so OAuth tokens/codes
 * in callback URLs are never forwarded to Google Analytics.
 */
export function trackPageView(
  pathname: string,
  title?: string,
  overrides?: AnalyticsEnv
): boolean {
  const cleanPath = pathname.split('?')[0].split('#')[0] || '/';
  return emitEvent(
    'page_view',
    {
      page_path: cleanPath,
      ...(title ? { page_title: title } : {}),
    },
    overrides
  );
}

export function syncBrokerAnalyticsProperties(
  accounts: MaskedBrokerAccount[],
  demoConnected: boolean,
  overrides?: AnalyticsEnv
): boolean {
  const uniquePlatformsCount = new Set(accounts.map((a) => a.broker)).size;
  const connectedBrokersCount = accounts.filter((a) => a.connected).length;
  return setUserProperties(
    {
      registered_brokers_count: accounts.length,
      connected_brokers_count: connectedBrokersCount,
      unique_broker_platforms_count: uniquePlatformsCount,
      demo_mode_enabled: demoConnected,
    },
    overrides
  );
}

export function syncAiAgentAnalyticsProperties(
  configured: boolean,
  overrides?: AnalyticsEnv
): boolean {
  return setUserProperties(
    {
      ai_agent_configured: configured,
    },
    overrides
  );
}

export function trackBrokerRegistered(
  params: {
    broker: ConnectableBrokerId;
    authMethod: BrokerAuthMethod;
    accounts: MaskedBrokerAccount[];
    useBeacon?: boolean;
  },
  overrides?: AnalyticsEnv
): boolean {
  const uniquePlatformsCount = new Set(params.accounts.map((a) => a.broker)).size;
  return emitEvent(
    'broker_registered',
    {
      broker: params.broker,
      auth_method: params.authMethod,
      total_brokers_count: params.accounts.length,
      unique_broker_platforms_count: uniquePlatformsCount,
      ...(params.useBeacon ? { transport_type: 'beacon' } : {}),
    },
    overrides
  );
}

export function trackBrokerOAuthConnected(
  params: {
    broker: ConnectableBrokerId;
    accounts: MaskedBrokerAccount[];
  },
  overrides?: AnalyticsEnv
): boolean {
  return emitEvent(
    'broker_oauth_connected',
    {
      broker: params.broker,
      total_brokers_count: params.accounts.length,
      connected_brokers_count: params.accounts.filter((a) => a.connected).length,
    },
    overrides
  );
}

export function trackBrokerRemoved(
  params: {
    broker: ConnectableBrokerId;
    accounts: MaskedBrokerAccount[];
  },
  overrides?: AnalyticsEnv
): boolean {
  const uniquePlatformsCount = new Set(params.accounts.map((a) => a.broker)).size;
  return emitEvent(
    'broker_removed',
    {
      broker: params.broker,
      total_brokers_count: params.accounts.length,
      unique_broker_platforms_count: uniquePlatformsCount,
    },
    overrides
  );
}

export function trackAiAgentSetup(
  params: {
    provider: LlmProviderId;
    model: string;
    isInitialSetup: boolean;
    apiKeyUpdated: boolean;
  },
  overrides?: AnalyticsEnv
): boolean {
  return emitEvent(
    'ai_agent_setup',
    {
      provider: params.provider,
      model: params.model,
      is_initial_setup: params.isInitialSetup,
      api_key_updated: params.apiKeyUpdated,
    },
    overrides
  );
}

export function trackAiAgentConnectionTested(
  params: {
    provider: LlmProviderId;
    model: string;
    success: boolean;
  },
  overrides?: AnalyticsEnv
): boolean {
  return emitEvent(
    'ai_agent_connection_tested',
    {
      provider: params.provider,
      model: params.model,
      success: params.success,
    },
    overrides
  );
}

export function trackAiAgentModelChanged(
  params: {
    provider: LlmProviderId;
    model: string;
  },
  overrides?: AnalyticsEnv
): boolean {
  return emitEvent(
    'ai_agent_model_changed',
    {
      provider: params.provider,
      model: params.model,
    },
    overrides
  );
}

export function trackAiAgentOpened(
  params: {
    trigger: AiOpenTrigger;
  },
  overrides?: AnalyticsEnv
): boolean {
  return emitEvent(
    'ai_agent_opened',
    {
      trigger: params.trigger,
    },
    overrides
  );
}

export function trackAiAgentInteraction(
  params: {
    source: AiInteractionSource;
    model: string;
    privacyMode: boolean;
    isNewSession: boolean;
    selectedTagsCount: number;
  },
  overrides?: AnalyticsEnv
): boolean {
  return emitEvent(
    'ai_agent_interaction',
    {
      interaction_source: params.source,
      model: params.model,
      privacy_mode: params.privacyMode,
      is_new_session: params.isNewSession,
      selected_tags_count: params.selectedTagsCount,
    },
    overrides
  );
}

export function trackAiAgentInteractionResult(
  params: {
    source: AiInteractionSource;
    model: string;
    status: 'success' | 'error';
  },
  overrides?: AnalyticsEnv
): boolean {
  return emitEvent(
    'ai_agent_interaction_result',
    {
      interaction_source: params.source,
      model: params.model,
      status: params.status,
    },
    overrides
  );
}

/**
 * Test helper to reset module-level initialization caches between unit tests.
 */
export function _resetAnalyticsStateForTests(): void {
  initializedIds.clear();
  loadedScriptIds.clear();
}
