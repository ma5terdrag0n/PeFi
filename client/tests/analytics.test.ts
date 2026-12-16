import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { MaskedBrokerAccount } from '../src/types';
import {
  ANALYTICS_FIRST_OPEN_STORAGE_KEY,
  ANALYTICS_OPT_OUT_STORAGE_KEY,
  DEFAULT_GA_MEASUREMENT_ID,
  _resetAnalyticsStateForTests,
  initAnalytics,
  isAnalyticsConfigured,
  isAnalyticsEnabled,
  isAnalyticsOptedOut,
  normalizeMeasurementId,
  setAnalyticsOptOut,
  syncAiAgentAnalyticsProperties,
  syncBrokerAnalyticsProperties,
  trackAiAgentInteraction,
  trackAiAgentModelChanged,
  trackAiAgentSetup,
  trackBrokerRegistered,
  trackBrokerRemoved,
  trackPageView,
} from '../src/utils/analytics';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function createFakeAnalyticsEnv(measurementId?: string) {
  const storage = createMemoryStorage();
  const appendedScripts: Array<{ async: boolean; src: string }> = [];
  const win: {
    dataLayer: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: string]: unknown;
  } = {
    dataLayer: [],
  };
  const doc = {
    head: {
      appendChild(node: { async: boolean; src: string }) {
        appendedScripts.push(node);
      },
    },
    createElement() {
      return { async: false, src: '' };
    },
    querySelector() {
      return null;
    },
  } as unknown as Document;

  const env = {
    measurementId,
    storage,
    win: win as never,
    doc,
  };

  function calls(): unknown[][] {
    return win.dataLayer.map((entry) =>
      Array.isArray(entry) || (typeof entry === 'object' && entry !== null && 'length' in entry)
        ? Array.from(entry as ArrayLike<unknown>)
        : [entry]
    );
  }

  return { env, storage, win, appendedScripts, calls };
}

function makeAccount(
  id: string,
  broker: MaskedBrokerAccount['broker'],
  connected: boolean
): MaskedBrokerAccount {
  return {
    id,
    broker,
    tag: `Tag-${id}`,
    enabled: true,
    connected,
    hasApiKey: true,
    hasApiSecret: true,
    hasAccessToken: connected,
    hasRefreshToken: false,
    hasTotpSecret: false,
    hasPin: false,
    hasPassword: false,
    userId: 'SECRET_USER_ID',
    userName: 'Secret Name',
    updatedAt: '2026-12-16T00:00:00.000Z',
  };
}

describe('analytics (GA4)', () => {
  beforeEach(() => {
    _resetAnalyticsStateForTests();
  });

  it('defaults to PeFi GA4 measurement ID when env var is unset and supports disabled override', () => {
    assert.equal(DEFAULT_GA_MEASUREMENT_ID, 'G-QDBYZ1DY6S');
    assert.equal(normalizeMeasurementId(undefined), 'G-QDBYZ1DY6S');
    assert.equal(normalizeMeasurementId('   '), 'G-QDBYZ1DY6S');
    assert.equal(normalizeMeasurementId('G-CUSTOM123'), 'G-CUSTOM123');
    assert.equal(normalizeMeasurementId('disabled'), undefined);
    assert.equal(normalizeMeasurementId('OFF'), undefined);
    assert.equal(normalizeMeasurementId('false'), undefined);
    assert.equal(normalizeMeasurementId('none'), undefined);

    const { env, appendedScripts } = createFakeAnalyticsEnv(normalizeMeasurementId(undefined));
    assert.equal(initAnalytics(env), true);
    assert.equal(
      appendedScripts[0].src,
      'https://www.googletagmanager.com/gtag/js?id=G-QDBYZ1DY6S'
    );
  });

  it('acts as a safe no-op when VITE_GA_MEASUREMENT_ID is missing', () => {
    const { env, appendedScripts, calls } = createFakeAnalyticsEnv(undefined);

    assert.equal(isAnalyticsConfigured(env), false);
    assert.equal(isAnalyticsEnabled(env), false);
    assert.equal(initAnalytics(env), false);
    assert.equal(
      trackAiAgentSetup(
        { provider: 'gemini', model: 'gemini-2.5-flash', isInitialSetup: true, apiKeyUpdated: true },
        env
      ),
      false
    );
    assert.equal(appendedScripts.length, 0);
    assert.equal(calls().length, 0);
  });

  it('initializes gtag once and deduplicates webapp_first_open per browser storage', () => {
    const { env, storage, appendedScripts, calls } = createFakeAnalyticsEnv('G-TEST12345');

    assert.equal(isAnalyticsConfigured(env), true);
    assert.equal(isAnalyticsEnabled(env), true);
    assert.equal(initAnalytics(env), true);
    assert.equal(initAnalytics(env), true);

    assert.equal(appendedScripts.length, 1);
    assert.equal(
      appendedScripts[0].src,
      'https://www.googletagmanager.com/gtag/js?id=G-TEST12345'
    );
    assert.equal(storage.getItem(ANALYTICS_FIRST_OPEN_STORAGE_KEY), 'true');

    const firstOpenEvents = calls().filter(
      (args) => args[0] === 'event' && args[1] === 'webapp_first_open'
    );
    assert.equal(firstOpenEvents.length, 1);
    assert.deepEqual(firstOpenEvents[0][2], { app_name: 'PeFi' });
  });

  it('loads gtm.js and pushes gtm.start when configured with a GTM- container ID', () => {
    const { env, appendedScripts, win } = createFakeAnalyticsEnv('GTM-NNQWH7PM');

    assert.equal(initAnalytics(env), true);
    assert.equal(appendedScripts.length, 1);
    assert.equal(
      appendedScripts[0].src,
      'https://www.googletagmanager.com/gtm.js?id=GTM-NNQWH7PM'
    );
    assert.equal(
      win.dataLayer.some(
        (entry) =>
          typeof entry === 'object' &&
          entry !== null &&
          !('length' in entry) &&
          (entry as { event?: string }).event === 'gtm.js'
      ),
      true
    );
  });

  it('honors opt-out preference and disables GA tracking immediately', () => {
    const { env, storage, win, calls } = createFakeAnalyticsEnv('G-OPT999');

    setAnalyticsOptOut(true, env);
    assert.equal(storage.getItem(ANALYTICS_OPT_OUT_STORAGE_KEY), 'true');
    assert.equal(isAnalyticsOptedOut(env), true);
    assert.equal(isAnalyticsEnabled(env), false);
    assert.equal(win['ga-disable-G-OPT999'], true);
    assert.equal(initAnalytics(env), false);
    assert.equal(
      trackAiAgentInteraction(
        {
          source: 'manual_input',
          model: 'gemini-2.5-flash',
          privacyMode: false,
          isNewSession: true,
          selectedTagsCount: 1,
        },
        env
      ),
      false
    );
    assert.equal(calls().length, 0);

    setAnalyticsOptOut(false, env);
    assert.equal(isAnalyticsOptedOut(env), false);
    assert.equal(isAnalyticsEnabled(env), true);
    assert.equal(win['ga-disable-G-OPT999'], false);
    assert.equal(
      calls().some((args) => args[0] === 'event' && args[1] === 'webapp_first_open'),
      true
    );
  });

  it('tracks broker registrations, removals, and user properties without PII', () => {
    const { env, calls } = createFakeAnalyticsEnv('G-BRK111');
    const accounts = [
      makeAccount('1', 'zerodha', true),
      makeAccount('2', 'upstox', false),
      makeAccount('3', 'zerodha', true),
    ];

    initAnalytics(env);
    syncBrokerAnalyticsProperties(accounts, true, env);
    trackBrokerRegistered(
      { broker: 'zerodha', authMethod: 'totp', accounts, useBeacon: true },
      env
    );
    trackBrokerRemoved({ broker: 'upstox', accounts: [accounts[0], accounts[2]] }, env);

    const serialized = JSON.stringify(calls());
    assert.equal(serialized.includes('SECRET_USER_ID'), false);
    assert.equal(serialized.includes('Secret Name'), false);
    assert.equal(serialized.includes('Tag-1'), false);

    const userPropsCall = calls().find(
      (args) => args[0] === 'set' && args[1] === 'user_properties'
    );
    assert.deepEqual(userPropsCall?.[2], {
      registered_brokers_count: 3,
      connected_brokers_count: 2,
      unique_broker_platforms_count: 2,
      demo_mode_enabled: true,
    });

    const regCall = calls().find(
      (args) => args[0] === 'event' && args[1] === 'broker_registered'
    );
    assert.deepEqual(regCall?.[2], {
      broker: 'zerodha',
      auth_method: 'totp',
      total_brokers_count: 3,
      unique_broker_platforms_count: 2,
      transport_type: 'beacon',
    });

    const removeCall = calls().find(
      (args) => args[0] === 'event' && args[1] === 'broker_removed'
    );
    assert.deepEqual(removeCall?.[2], {
      broker: 'upstox',
      total_brokers_count: 2,
      unique_broker_platforms_count: 1,
    });
  });

  it('tracks AI setup, model changes, AI interactions, and strips query strings from page views', () => {
    const { env, calls } = createFakeAnalyticsEnv('G-AI222');
    initAnalytics(env);

    syncAiAgentAnalyticsProperties(true, env);
    trackAiAgentSetup(
      {
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        isInitialSetup: true,
        apiKeyUpdated: true,
      },
      env
    );
    trackAiAgentModelChanged({ provider: 'gemini', model: 'gemini-2.5-pro' }, env);
    trackAiAgentInteraction(
      {
        source: 'insight_card',
        model: 'gemini-2.5-pro',
        privacyMode: true,
        isNewSession: false,
        selectedTagsCount: 2,
      },
      env
    );
    trackPageView('/settings?request_token=super_secret_token&status=success', 'Settings', env);

    const pageViewCall = calls().find(
      (args) => args[0] === 'event' && args[1] === 'page_view'
    );
    assert.deepEqual(pageViewCall?.[2], {
      page_path: '/settings',
      page_title: 'Settings',
    });

    const setupCall = calls().find(
      (args) => args[0] === 'event' && args[1] === 'ai_agent_setup'
    );
    assert.deepEqual(setupCall?.[2], {
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      is_initial_setup: true,
      api_key_updated: true,
    });

    const interactionCall = calls().find(
      (args) => args[0] === 'event' && args[1] === 'ai_agent_interaction'
    );
    assert.deepEqual(interactionCall?.[2], {
      interaction_source: 'insight_card',
      model: 'gemini-2.5-pro',
      privacy_mode: true,
      is_new_session: false,
      selected_tags_count: 2,
    });
  });
});
