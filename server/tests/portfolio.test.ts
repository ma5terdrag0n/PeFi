import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, it } from 'node:test';
import type { Express } from 'express';
import type { Connect } from 'kiteconnect';
import { createApp } from '../src/app.js';
import { BrokerTokenExpiredError } from '../src/brokers/types.js';
import { UpstoxAdapter } from '../src/brokers/upstox.js';
import { ZerodhaAdapter } from '../src/brokers/zerodha.js';
import { PortfolioService, aggregateHoldings } from '../src/services/portfolioService.js';
import { EncryptedStore } from '../src/storage/encryptedStore.js';

async function createTempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'pefi-test-'));
}

async function invokeApp<T = unknown>(
  app: Express,
  opts: { method: string; path: string; body?: unknown }
): Promise<{ status: number; body: T }> {
  const socket = new PassThrough();
  const req = new IncomingMessage(socket as never);
  req.method = opts.method;
  req.url = opts.path;
  req.headers = {
    host: 'localhost',
  };

  if (opts.body !== undefined) {
    const payload = Buffer.from(JSON.stringify(opts.body), 'utf8');
    req.headers['content-type'] = 'application/json';
    req.headers['content-length'] = String(payload.length);
    req.push(payload);
  }
  req.push(null);

  const res = new ServerResponse(req);
  const chunks: Buffer[] = [];
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);

  res.write = ((chunk: unknown, ...rest: unknown[]) => {
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    return origWrite(chunk as never, ...(rest as [never]));
  }) as typeof res.write;

  const responseDone = new Promise<{ status: number; body: T }>((resolve) => {
    res.end = ((chunk?: unknown, ...rest: unknown[]) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      const result = origEnd(chunk as never, ...(rest as [never]));
      const text = Buffer.concat(chunks).toString('utf8');
      resolve({
        status: res.statusCode,
        body: (text ? JSON.parse(text) : {}) as T,
      });
      return result;
    }) as typeof res.end;
  });

  app(req, res);
  return responseDone;
}

describe('EncryptedStore', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    for (const d of dirs.splice(0)) {
      await fs.rm(d, { recursive: true, force: true });
    }
  });

  it('encrypts secrets on disk and round-trips cleanly', async () => {
    const dir = await createTempDir();
    dirs.push(dir);
    const store = new EncryptedStore(dir);

    await store.update((cur) => ({
      ...cur,
      brokers: {
        zerodha: {
          enabled: true,
          apiKey: 'kite_key_123456',
          accessToken: 'super_secret_kite_token',
          updatedAt: new Date().toISOString(),
        },
      },
      llm: {
        provider: 'gemini',
        apiKey: 'AIzaSySecretTestKey123',
        model: 'gemini-2.5-flash',
        updatedAt: new Date().toISOString(),
      },
    }));

    const rawDisk = await fs.readFile(path.join(dir, 'store.enc.json'), 'utf8');
    assert.equal(rawDisk.includes('super_secret_kite_token'), false);
    assert.equal(rawDisk.includes('AIzaSySecretTestKey123'), false);

    const loaded = await store.read();
    assert.equal(loaded.brokers.zerodha?.accessToken, 'super_secret_kite_token');
    assert.equal(loaded.llm?.apiKey, 'AIzaSySecretTestKey123');
  });
});

describe('aggregateHoldings', () => {
  it('merges identical ISIN holdings across Zerodha and Upstox', () => {
    const merged = aggregateHoldings([
      {
        broker: 'zerodha',
        symbol: 'RELIANCE',
        name: 'RELIANCE',
        isin: 'INE002A01018',
        assetType: 'STOCK',
        quantity: 10,
        averagePrice: 2000,
        lastPrice: 2500,
        invested: 20000,
        current: 25000,
        returns: 5000,
        returnsPct: 25,
      },
      {
        broker: 'upstox',
        symbol: 'RELIANCE',
        name: 'Reliance Industries Ltd',
        isin: 'INE002A01018',
        assetType: 'STOCK',
        quantity: 5,
        averagePrice: 2200,
        lastPrice: 2500,
        invested: 11000,
        current: 12500,
        returns: 1500,
        returnsPct: 13.64,
      },
    ]);

    assert.equal(merged.length, 1);
    assert.equal(merged[0].name, 'Reliance Industries Ltd');
    assert.deepEqual(merged[0].brokers, ['zerodha', 'upstox']);
    assert.equal(merged[0].quantity, 15);
    assert.equal(merged[0].invested, 31000);
    assert.equal(merged[0].current, 37500);
    assert.equal(merged[0].returns, 6500);
    assert.equal(merged[0].breakdown.length, 2);
  });
});

describe('PeFi API routes', () => {
  const dirs: string[] = [];
  const originalFetch = globalThis.fetch;

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    for (const d of dirs.splice(0)) {
      await fs.rm(d, { recursive: true, force: true });
    }
  });

  it('returns empty connectedBrokers initially and masks saved secrets', async () => {
    const dir = await createTempDir();
    dirs.push(dir);
    const { app } = createApp({ store: new EncryptedStore(dir) });

    const initialPortfolio = await invokeApp<{
      connectedBrokers: string[];
      holdings: unknown[];
    }>(app, { method: 'GET', path: '/api/portfolio' });

    assert.equal(initialPortfolio.status, 200);
    assert.deepEqual(initialPortfolio.body.connectedBrokers, []);
    assert.equal(initialPortfolio.body.holdings.length, 0);

    const saved = await invokeApp<{
      brokers: {
        zerodha: {
          connected: boolean;
          apiKeyMasked?: string;
          accessTokenMasked?: string;
        };
      };
    }>(app, {
      method: 'PUT',
      path: '/api/settings/brokers/zerodha',
      body: {
        apiKey: 'my_kite_api_key_99',
        accessToken: 'my_kite_access_token_88',
      },
    });

    assert.equal(saved.status, 200);
    assert.equal(saved.body.brokers.zerodha.connected, true);
    assert.equal(saved.body.brokers.zerodha.apiKeyMasked?.includes('my_kite_api_key_99'), false);
    assert.equal(
      saved.body.brokers.zerodha.accessTokenMasked?.includes('my_kite_access_token_88'),
      false
    );
  });

  it('syncs Demo portfolio and invokes Gemini via backend chat endpoint', async () => {
    const dir = await createTempDir();
    dirs.push(dir);
    const { app } = createApp({ store: new EncryptedStore(dir) });

    const demoRes = await invokeApp(app, {
      method: 'PUT',
      path: '/api/settings/brokers/demo',
      body: { enabled: true },
    });
    assert.equal(demoRes.status, 200);

    const synced = await invokeApp<{
      connectedBrokers: string[];
      holdings: unknown[];
      summary: { totalValue: number; totalInvested: number };
    }>(app, {
      method: 'POST',
      path: '/api/portfolio/sync',
    });

    assert.equal(synced.status, 200);
    assert.deepEqual(synced.body.connectedBrokers, ['demo']);
    // 18 raw sample entries merge RELIANCE & HDFCBANK into 16 unique aggregated holdings
    assert.equal(synced.body.holdings.length, 16);
    assert.ok(synced.body.summary.totalValue > 0);
    assert.ok(synced.body.summary.totalInvested > 0);

    const llmRes = await invokeApp(app, {
      method: 'PUT',
      path: '/api/settings/llm',
      body: {
        provider: 'gemini',
        apiKey: 'AIzaTestBackendKey999',
        model: 'gemini-2.5-flash',
      },
    });
    assert.equal(llmRes.status, 200);

    let capturedGeminiBody = '';
    globalThis.fetch = async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      assert.ok(url.startsWith('https://generativelanguage.googleapis.com/'));
      capturedGeminiBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: 'Your top holding is Parag Parikh Flexi Cap Fund.' }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const chatRes = await invokeApp<{ reply: string; model: string }>(app, {
      method: 'POST',
      path: '/api/chat',
      body: {
        message: 'What is my top holding?',
        history: [],
      },
    });

    assert.equal(chatRes.status, 200);
    assert.equal(chatRes.body.reply, 'Your top holding is Parag Parikh Flexi Cap Fund.');
    assert.equal(chatRes.body.model, 'gemini-2.5-flash');
    assert.ok(capturedGeminiBody.includes('Reliance Industries Ltd'));
    assert.ok(capturedGeminiBody.includes('Parag Parikh Flexi Cap Fund'));
  });
});

describe('ZerodhaAdapter with kiteconnect', () => {
  it('fetches equity and MF holdings via KiteConnect and handles TokenException + refresh', async () => {
    let expiryCb: (() => void) | undefined;
    let currentToken = 'initial_access_token';

    const mockClient = {
      setAccessToken(token: string) {
        currentToken = token;
      },
      setSessionExpiryHook(cb: () => void) {
        expiryCb = cb;
      },
      async getHoldings() {
        if (currentToken === 'expired_token') {
          expiryCb?.();
          throw { error_type: 'TokenException', message: 'Invalid session' };
        }
        return [
          {
            tradingsymbol: 'INFY',
            isin: 'INE009A01021',
            quantity: 10,
            average_price: 1500,
            last_price: 1800,
            day_change: 15,
            day_change_percentage: 0.84,
          },
        ];
      },
      async getMFHoldings() {
        return [
          {
            fund: 'Parag Parikh Flexi Cap Fund',
            tradingsymbol: 'INF879O01027',
            quantity: 100,
            average_price: 60,
            last_price: 80,
          },
        ];
      },
      async renewAccessToken(refreshToken: string, apiSecret: string) {
        assert.equal(refreshToken, 'refresh_tok');
        assert.equal(apiSecret, 'api_sec');
        return {
          access_token: 'fresh_access_token',
          refresh_token: 'fresh_refresh_token',
        };
      },
      getLoginURL() {
        return 'https://kite.trade/connect/login?v=3&api_key=kite_key';
      },
      async generateSession(requestToken: string, apiSecret: string) {
        assert.equal(requestToken, 'req_tok_123');
        assert.equal(apiSecret, 'api_sec');
        return {
          access_token: 'session_access_token',
          refresh_token: 'session_refresh_token',
          user_id: 'AB1234',
          user_name: 'Test Trader',
        };
      },
    } as unknown as Connect;

    const adapter = new ZerodhaAdapter(() => mockClient);

    assert.equal(
      adapter.getLoginUrl('kite_key'),
      'https://kite.trade/connect/login?v=3&api_key=kite_key'
    );

    const holdings = await adapter.fetchHoldings({
      enabled: true,
      apiKey: 'kite_key',
      accessToken: 'valid_token',
      updatedAt: new Date().toISOString(),
    });
    assert.equal(holdings.length, 2);
    assert.equal(holdings[0].symbol, 'INFY');
    assert.equal(holdings[0].assetType, 'STOCK');
    assert.equal(holdings[1].name, 'Parag Parikh Flexi Cap Fund');
    assert.equal(holdings[1].assetType, 'MUTUAL_FUND');

    await assert.rejects(
      () =>
        adapter.fetchHoldings({
          enabled: true,
          apiKey: 'kite_key',
          accessToken: 'expired_token',
          updatedAt: new Date().toISOString(),
        }),
      BrokerTokenExpiredError
    );

    const refreshed = await adapter.refreshSession({
      enabled: true,
      apiKey: 'kite_key',
      apiSecret: 'api_sec',
      accessToken: 'expired_token',
      refreshToken: 'refresh_tok',
      updatedAt: new Date().toISOString(),
    });
    assert.equal(refreshed.refreshed, true);
    assert.equal(refreshed.updatedCredentials.accessToken, 'fresh_access_token');
    assert.equal(refreshed.updatedCredentials.refreshToken, 'fresh_refresh_token');

    // Also verify login-url and callback endpoints exchange request_token -> access_token
    const dir = await createTempDir();
    try {
      const store = new EncryptedStore(dir);
      const portfolioService = new PortfolioService(store, adapter);
      const { app } = createApp({ store, portfolioService });

      const saveRes = await invokeApp<{
        brokers: { zerodha: { connected: boolean; hasApiKey: boolean; hasApiSecret: boolean } };
      }>(app, {
        method: 'PUT',
        path: '/api/settings/brokers/zerodha',
        body: { apiKey: 'kite_key', apiSecret: 'api_sec' },
      });
      assert.equal(saveRes.status, 200);
      assert.equal(saveRes.body.brokers.zerodha.connected, false);
      assert.equal(saveRes.body.brokers.zerodha.hasApiKey, true);
      assert.equal(saveRes.body.brokers.zerodha.hasApiSecret, true);

      const urlRes = await invokeApp<{ loginUrl: string }>(app, {
        method: 'GET',
        path: '/api/settings/brokers/zerodha/login-url',
      });
      assert.equal(urlRes.status, 200);
      assert.equal(urlRes.body.loginUrl, 'https://kite.trade/connect/login?v=3&api_key=kite_key');

      const cbRes = await invokeApp<{
        brokers: {
          zerodha: { connected: boolean; userId?: string; userName?: string };
        };
      }>(app, {
        method: 'POST',
        path: '/api/settings/brokers/zerodha/callback',
        body: { requestToken: 'req_tok_123' },
      });
      assert.equal(cbRes.status, 200);
      assert.equal(cbRes.body.brokers.zerodha.connected, true);
      assert.equal(cbRes.body.brokers.zerodha.userId, 'AB1234');
      assert.equal(cbRes.body.brokers.zerodha.userName, 'Test Trader');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('UpstoxAdapter with upstox-js-sdk', () => {
  it('generates login URL, exchanges auth code, fetches equity + MF holdings, and handles 401 expiry', async () => {
    const adapter = new UpstoxAdapter((accessToken) => ({
      async getHoldings() {
        if (accessToken === 'expired_upstox_token') {
          throw { status: 401, message: 'Invalid token' };
        }
        return {
          status: 'success',
          data: [
            {
              isin: 'INE002A01018',
              companyName: 'Reliance Industries Ltd',
              tradingSymbol: 'RELIANCE',
              quantity: 12,
              t1Quantity: 3,
              averagePrice: 2400,
              lastPrice: 2900,
              dayChange: 25,
              dayChangePercentage: 0.87,
            },
          ],
        };
      },
      async getMutualFundHoldings() {
        if (accessToken === 'expired_upstox_token') {
          throw { status: 401, message: 'Invalid token' };
        }
        return {
          status: 'success',
          data: [
            {
              folio: '123456/78',
              fund: 'Parag Parikh Flexi Cap Fund',
              instrument_key: 'INF879O01027',
              quantity: 100,
              average_price: 60,
              last_price: 85,
            },
          ],
        };
      },
      async exchangeToken(opts) {
        assert.equal(opts.code, 'upstox_auth_code_123');
        assert.equal(opts.clientId, 'upstox_key');
        assert.equal(opts.clientSecret, 'upstox_secret');
        assert.equal(opts.redirectUri, 'http://localhost:5173/settings');
        assert.equal(opts.grantType, 'authorization_code');
        return {
          accessToken: 'fresh_upstox_access_token',
          userId: 'UP1234',
          userName: 'Upstox Trader',
        };
      },
    }));

    const loginUrl = adapter.getLoginUrl('upstox_key', 'http://localhost:5173/settings');
    assert.ok(loginUrl.startsWith('https://api.upstox.com/v2/login/authorization/dialog?'));
    assert.ok(loginUrl.includes('client_id=upstox_key'));

    const holdings = await adapter.fetchHoldings({
      enabled: true,
      accessToken: 'valid_upstox_token',
      updatedAt: new Date().toISOString(),
    });
    assert.equal(holdings.length, 2);
    assert.equal(holdings[0].symbol, 'RELIANCE');
    assert.equal(holdings[0].assetType, 'STOCK');
    assert.equal(holdings[0].quantity, 15);
    assert.equal(holdings[1].name, 'Parag Parikh Flexi Cap Fund');
    assert.equal(holdings[1].isin, 'INF879O01027');
    assert.equal(holdings[1].assetType, 'MUTUAL_FUND');
    assert.equal(holdings[1].invested, 6000);
    assert.equal(holdings[1].current, 8500);

    await assert.rejects(
      () =>
        adapter.fetchHoldings({
          enabled: true,
          accessToken: 'expired_upstox_token',
          updatedAt: new Date().toISOString(),
        }),
      BrokerTokenExpiredError
    );

    const dir = await createTempDir();
    try {
      const store = new EncryptedStore(dir);
      const portfolioService = new PortfolioService(store, new ZerodhaAdapter(), adapter);
      const { app } = createApp({ store, portfolioService });

      const saveRes = await invokeApp<{
        brokers: { upstox: { connected: boolean; hasApiKey: boolean; hasApiSecret: boolean } };
      }>(app, {
        method: 'PUT',
        path: '/api/settings/brokers/upstox',
        body: {
          apiKey: 'upstox_key',
          apiSecret: 'upstox_secret',
          redirectUri: 'http://localhost:5173/settings',
        },
      });
      assert.equal(saveRes.status, 200);
      assert.equal(saveRes.body.brokers.upstox.connected, false);
      assert.equal(saveRes.body.brokers.upstox.hasApiKey, true);
      assert.equal(saveRes.body.brokers.upstox.hasApiSecret, true);

      const urlRes = await invokeApp<{ loginUrl: string }>(app, {
        method: 'GET',
        path: '/api/settings/brokers/upstox/login-url',
      });
      assert.equal(urlRes.status, 200);
      assert.ok(urlRes.body.loginUrl.includes('client_id=upstox_key'));

      const cbRes = await invokeApp<{
        brokers: { upstox: { connected: boolean; userId?: string; userName?: string } };
      }>(app, {
        method: 'POST',
        path: '/api/settings/brokers/upstox/callback',
        body: { code: 'upstox_auth_code_123' },
      });
      assert.equal(cbRes.status, 200);
      assert.equal(cbRes.body.brokers.upstox.connected, true);
      assert.equal(cbRes.body.brokers.upstox.userId, 'UP1234');
      assert.equal(cbRes.body.brokers.upstox.userName, 'Upstox Trader');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
