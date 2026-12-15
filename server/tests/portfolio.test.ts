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
import { IndmoneyAdapter } from '../src/brokers/indmoney.js';
import { generateTotp, normalizeTotpSecret } from '../src/brokers/totp.js';
import { BrokerApiError, BrokerTokenExpiredError } from '../src/brokers/types.js';
import { UpstoxAdapter } from '../src/brokers/upstox.js';
import { ZerodhaAdapter } from '../src/brokers/zerodha.js';
import { buildPortfolioSystemPrompt } from '../src/llm/types.js';
import { FxRateService } from '../src/services/fxService.js';
import {
  PortfolioService,
  aggregateHoldings,
  filterPortfolioByTags,
} from '../src/services/portfolioService.js';
import { EncryptedStore } from '../src/storage/encryptedStore.js';
import type { MaskedSettingsResponse, PortfolioSnapshot } from '../src/types/index.js';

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

  it('encrypts secrets on disk and round-trips v2 accounts + migrates v1 brokers', async () => {
    const dir = await createTempDir();
    dirs.push(dir);
    const store = new EncryptedStore(dir);

    // Simulate legacy v1 persisted data
    await store.write({
      version: 1,
      brokerAccounts: [],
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
    });

    const rawDisk = await fs.readFile(path.join(dir, 'store.enc.json'), 'utf8');
    assert.equal(rawDisk.includes('super_secret_kite_token'), false);
    assert.equal(rawDisk.includes('AIzaSySecretTestKey123'), false);

    const loaded = await store.read();
    assert.equal(loaded.version, 2);
    assert.equal(loaded.brokerAccounts.length, 1);
    assert.equal(loaded.brokerAccounts[0].broker, 'zerodha');
    assert.equal(loaded.brokerAccounts[0].tag, 'Default');
    assert.equal(loaded.brokerAccounts[0].accessToken, 'super_secret_kite_token');
    assert.equal(loaded.llm?.apiKey, 'AIzaSySecretTestKey123');
  });
});

describe('aggregateHoldings & filterPortfolioByTags', () => {
  it('merges identical ISIN holdings across multiple tagged accounts and filters by tags', () => {
    const merged = aggregateHoldings([
      {
        accountId: 'z-personal',
        broker: 'zerodha',
        tag: 'Personal',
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
        accountId: 'z-dad',
        broker: 'zerodha',
        tag: 'Dad',
        symbol: 'RELIANCE',
        name: 'Reliance Industries Ltd',
        isin: 'INE002A01018',
        assetType: 'STOCK',
        quantity: 4,
        averagePrice: 2100,
        lastPrice: 2500,
        invested: 8400,
        current: 10000,
        returns: 1600,
        returnsPct: 19.05,
      },
      {
        accountId: 'u-personal',
        broker: 'upstox',
        tag: 'Personal',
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
    assert.deepEqual(merged[0].tags, ['Personal', 'Dad']);
    assert.equal(merged[0].quantity, 19);
    assert.equal(merged[0].invested, 39400);
    assert.equal(merged[0].current, 47500);
    assert.equal(merged[0].returns, 8100);
    assert.equal(merged[0].breakdown.length, 3);

    const fullSnapshot: PortfolioSnapshot = {
      connectedBrokers: ['zerodha', 'upstox'],
      connectedAccounts: [
        { id: 'z-personal', broker: 'zerodha', tag: 'Personal' },
        { id: 'z-dad', broker: 'zerodha', tag: 'Dad' },
        { id: 'u-personal', broker: 'upstox', tag: 'Personal' },
      ],
      availableTags: ['Personal', 'Dad'],
      summary: {
        totalValue: 47500,
        totalInvested: 39400,
        totalReturns: 8100,
        totalReturnsPct: (8100 / 39400) * 100,
        holdingsCount: 1,
      },
      holdings: merged,
      brokerStatuses: [],
    };

    const personalOnly = filterPortfolioByTags(fullSnapshot, ['Personal']);
    assert.equal(personalOnly.holdings.length, 1);
    assert.equal(personalOnly.holdings[0].quantity, 15);
    assert.equal(personalOnly.holdings[0].invested, 31000);
    assert.equal(personalOnly.holdings[0].current, 37500);
    assert.equal(personalOnly.summary.totalValue, 37500);
    assert.equal(personalOnly.summary.totalInvested, 31000);

    const dadOnly = filterPortfolioByTags(fullSnapshot, ['Dad']);
    assert.equal(dadOnly.holdings.length, 1);
    assert.equal(dadOnly.holdings[0].quantity, 4);
    assert.equal(dadOnly.summary.totalValue, 10000);
    assert.equal(dadOnly.summary.totalInvested, 8400);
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

  it('supports multiple accounts per broker with unique tags per broker and secret masking', async () => {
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

    // Add 1st Zerodha account ("Personal")
    const z1 = await invokeApp<{
      account: { id: string; broker: string; tag: string; connected: boolean; apiKeyMasked?: string; accessTokenMasked?: string };
      settings: MaskedSettingsResponse;
    }>(app, {
      method: 'POST',
      path: '/api/settings/accounts',
      body: {
        broker: 'zerodha',
        tag: 'Personal',
        apiKey: 'my_kite_api_key_99',
        accessToken: 'my_kite_access_token_88',
      },
    });
    assert.equal(z1.status, 201);
    assert.equal(z1.body.account.connected, true);
    assert.equal(z1.body.account.tag, 'Personal');
    assert.equal(z1.body.account.apiKeyMasked?.includes('my_kite_api_key_99'), false);
    assert.equal(z1.body.account.accessTokenMasked?.includes('my_kite_access_token_88'), false);

    // Add 2nd Zerodha account ("Dad") -> allowed
    const z2 = await invokeApp<{
      account: { id: string; tag: string };
      settings: MaskedSettingsResponse;
    }>(app, {
      method: 'POST',
      path: '/api/settings/accounts',
      body: {
        broker: 'zerodha',
        tag: 'Dad',
        apiKey: 'dad_kite_api_key_11',
        accessToken: 'dad_kite_access_token_22',
      },
    });
    assert.equal(z2.status, 201);
    assert.equal(z2.body.settings.accounts.length, 2);

    // Duplicate Zerodha tag (case-insensitive) -> rejected with 409
    const dupZerodha = await invokeApp<{ error: string }>(app, {
      method: 'POST',
      path: '/api/settings/accounts',
      body: {
        broker: 'zerodha',
        tag: 'personal',
        apiKey: 'another_key',
        accessToken: 'another_token',
      },
    });
    assert.equal(dupZerodha.status, 409);
    assert.ok(dupZerodha.body.error.includes('unique per broker'));

    // Same tag "Personal" on Upstox -> allowed because uniqueness is per broker
    const u1 = await invokeApp<{
      account: { id: string; broker: string; tag: string; connected: boolean };
      settings: MaskedSettingsResponse;
    }>(app, {
      method: 'POST',
      path: '/api/settings/accounts',
      body: {
        broker: 'upstox',
        tag: 'Personal',
        accessToken: 'upstox_access_token_personal',
      },
    });
    assert.equal(u1.status, 201);
    assert.equal(u1.body.account.connected, true);
    assert.equal(u1.body.settings.accounts.length, 3);

    // Edit Dad's account token while keeping existing API key when omitted
    const updatedZ2 = await invokeApp<{
      account: { id: string; tag: string; hasApiKey: boolean; connected: boolean };
    }>(app, {
      method: 'PUT',
      path: `/api/settings/accounts/${z2.body.account.id}`,
      body: {
        tag: 'Dad Zerodha',
        accessToken: 'dad_rotated_token_33',
      },
    });
    assert.equal(updatedZ2.status, 200);
    assert.equal(updatedZ2.body.account.tag, 'Dad Zerodha');
    assert.equal(updatedZ2.body.account.hasApiKey, true);
    assert.equal(updatedZ2.body.account.connected, true);

    // Delete Upstox account
    const afterDelete = await invokeApp<MaskedSettingsResponse>(app, {
      method: 'DELETE',
      path: `/api/settings/accounts/${u1.body.account.id}`,
    });
    assert.equal(afterDelete.status, 200);
    assert.equal(afterDelete.body.accounts.length, 2);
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
      availableTags: string[];
      holdings: unknown[];
      summary: { totalValue: number; totalInvested: number };
    }>(app, {
      method: 'POST',
      path: '/api/portfolio/sync',
    });

    assert.equal(synced.status, 200);
    assert.deepEqual(synced.body.connectedBrokers, ['demo']);
    assert.deepEqual(synced.body.availableTags, ['Demo']);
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
    let capturedGeminiUrl = '';
    globalThis.fetch = async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      assert.ok(url.startsWith('https://generativelanguage.googleapis.com/'));
      capturedGeminiUrl = url;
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
    assert.ok(capturedGeminiBody.includes('GitHub-Flavored Markdown'));
    assert.ok(capturedGeminiBody.includes('```chart'));

    // With privacyMode enabled, no monetary amounts or ₹ values should be sent to Gemini
    capturedGeminiBody = '';
    const privateChatRes = await invokeApp<{ reply: string; model: string }>(app, {
      method: 'POST',
      path: '/api/chat',
      body: {
        message: 'Analyze my allocation and gains',
        history: [],
        privacyMode: true,
      },
    });

    assert.equal(privateChatRes.status, 200);
    assert.ok(capturedGeminiBody.includes('Reliance Industries Ltd'));
    assert.ok(capturedGeminiBody.includes('allocation='));
    assert.ok(capturedGeminiBody.includes('gain='));
    assert.equal(capturedGeminiBody.includes('invested='), false);
    assert.equal(capturedGeminiBody.includes('current='), false);
    assert.equal(capturedGeminiBody.includes('Total Invested'), false);
    assert.equal(capturedGeminiBody.includes('Total Current Value'), false);
    assert.equal(capturedGeminiBody.includes('₹'), false);

    // Switching model directly in chat payload overrides the saved default model
    capturedGeminiUrl = '';
    const switchedModelRes = await invokeApp<{ reply: string; model: string }>(app, {
      method: 'POST',
      path: '/api/chat',
      body: {
        message: 'Check concentration',
        history: [],
        model: 'gemini-4-hydrogen',
      },
    });

    assert.equal(switchedModelRes.status, 200);
    assert.equal(switchedModelRes.body.model, 'gemini-4-hydrogen');
    assert.ok(capturedGeminiUrl.includes('/models/gemini-4-hydrogen:generateContent'));
  });

  it('persists encrypted AI chat sessions across reloads and supports listing & deletion', async () => {
    const dir = await createTempDir();
    dirs.push(dir);

    const { app: firstApp } = createApp({ store: new EncryptedStore(dir) });
    await invokeApp(firstApp, {
      method: 'PUT',
      path: '/api/settings/llm',
      body: {
        provider: 'gemini',
        apiKey: 'AIzaTestChatPersist999',
        model: 'gemini-2.5-flash',
      },
    });

    let replyIndex = 0;
    globalThis.fetch = async () => {
      replyIndex += 1;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: `Assistant reply #${replyIndex}` }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    // 1st message starts a new stored chat session
    const firstTurn = await invokeApp<{
      reply: string;
      sessionId: string;
      session: { id: string; title: string; messages: Array<{ role: string; content: string }> };
    }>(firstApp, {
      method: 'POST',
      path: '/api/chat',
      body: {
        message: 'Summarize my top holdings',
        history: [],
      },
    });

    assert.equal(firstTurn.status, 200);
    assert.ok(firstTurn.body.sessionId);
    assert.equal(firstTurn.body.session.title, 'Summarize my top holdings');
    assert.equal(firstTurn.body.session.messages.length, 2);

    // 2nd message with sessionId appends to the same session
    const secondTurn = await invokeApp<{
      sessionId: string;
      session: { id: string; messages: Array<{ role: string; content: string }> };
    }>(firstApp, {
      method: 'POST',
      path: '/api/chat',
      body: {
        sessionId: firstTurn.body.sessionId,
        message: 'What about concentration risk?',
        history: firstTurn.body.session.messages,
      },
    });

    assert.equal(secondTurn.status, 200);
    assert.equal(secondTurn.body.sessionId, firstTurn.body.sessionId);
    assert.equal(secondTurn.body.session.messages.length, 4);

    // 3rd message without sessionId creates a second session
    const otherChat = await invokeApp<{ sessionId: string }>(firstApp, {
      method: 'POST',
      path: '/api/chat',
      body: {
        message: 'Check mutual fund overlap',
        history: [],
      },
    });
    assert.equal(otherChat.status, 200);
    assert.notEqual(otherChat.body.sessionId, firstTurn.body.sessionId);

    // Verify encrypted store on disk does not contain chat text in plaintext
    const rawDisk = await fs.readFile(path.join(dir, 'store.enc.json'), 'utf8');
    assert.equal(rawDisk.includes('Summarize my top holdings'), false);
    assert.equal(rawDisk.includes('Assistant reply #1'), false);

    // Recreate app against the same store (simulates server restart / browser reload)
    const { app: reloadedApp } = createApp({ store: new EncryptedStore(dir) });
    const listRes = await invokeApp<{
      sessions: Array<{
        id: string;
        title: string;
        messages: Array<{ role: string; content: string; createdAt?: string }>;
      }>;
    }>(reloadedApp, {
      method: 'GET',
      path: '/api/chat/sessions',
    });

    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.sessions.length, 2);
    assert.equal(listRes.body.sessions[0].id, otherChat.body.sessionId);
    assert.equal(listRes.body.sessions[1].id, firstTurn.body.sessionId);
    assert.equal(listRes.body.sessions[1].messages.length, 4);
    assert.equal(listRes.body.sessions[1].messages[0].content, 'Summarize my top holdings');
    assert.equal(listRes.body.sessions[1].messages[3].content, 'Assistant reply #2');

    // Delete the newer session
    const deleteOne = await invokeApp<{ sessions: Array<{ id: string }> }>(reloadedApp, {
      method: 'DELETE',
      path: `/api/chat/sessions/${encodeURIComponent(otherChat.body.sessionId)}`,
    });
    assert.equal(deleteOne.status, 200);
    assert.equal(deleteOne.body.sessions.length, 1);
    assert.equal(deleteOne.body.sessions[0].id, firstTurn.body.sessionId);

    // Clear remaining sessions
    const deleteAll = await invokeApp<{ sessions: Array<{ id: string }> }>(reloadedApp, {
      method: 'DELETE',
      path: '/api/chat/sessions',
    });
    assert.equal(deleteAll.status, 200);
    assert.equal(deleteAll.body.sessions.length, 0);
  });
});

describe('buildPortfolioSystemPrompt', () => {
  it('includes crisp concise, explicit Markdown, and chart schema instructions with and without holdings', () => {
    const emptyPrompt = buildPortfolioSystemPrompt({
      connectedBrokers: [],
      connectedAccounts: [],
      availableTags: [],
      summary: {
        totalValue: 0,
        totalInvested: 0,
        totalReturns: 0,
        totalReturnsPct: 0,
        holdingsCount: 0,
      },
      holdings: [],
      brokerStatuses: [],
    });

    assert.ok(emptyPrompt.includes('Crisp & concise'));
    assert.ok(emptyPrompt.includes('GitHub-Flavored Markdown'));
    assert.ok(emptyPrompt.includes('```chart'));

    const populatedPrompt = buildPortfolioSystemPrompt({
      connectedBrokers: ['demo'],
      connectedAccounts: [{ id: 'demo', broker: 'demo', tag: 'Demo' }],
      availableTags: ['Demo'],
      summary: {
        totalValue: 120000,
        totalInvested: 100000,
        totalReturns: 20000,
        totalReturnsPct: 20,
        holdingsCount: 1,
      },
      holdings: [
        {
          id: 'INFY',
          symbol: 'INFY',
          name: 'Infosys Ltd',
          assetType: 'STOCK',
          brokers: ['demo'],
          tags: ['Demo'],
          breakdown: [
            {
              accountId: 'demo',
              broker: 'demo',
              tag: 'Demo',
              quantity: 50,
              invested: 100000,
              current: 120000,
              returns: 20000,
              lastPrice: 2400,
            },
          ],
          quantity: 50,
          averagePrice: 2000,
          lastPrice: 2400,
          invested: 100000,
          current: 120000,
          returns: 20000,
          returnsPct: 20,
        },
      ],
      brokerStatuses: [],
    });

    assert.ok(populatedPrompt.includes('Crisp & concise'));
    assert.ok(populatedPrompt.includes('GitHub-Flavored Markdown'));
    assert.ok(populatedPrompt.includes('```chart'));
    assert.ok(populatedPrompt.includes('Infosys Ltd'));

    const privacyPrompt = buildPortfolioSystemPrompt(
      {
        connectedBrokers: ['zerodha', 'upstox'],
        connectedAccounts: [
          { id: 'z1', broker: 'zerodha', tag: 'Personal' },
          { id: 'u1', broker: 'upstox', tag: 'Dad' },
        ],
        availableTags: ['Personal', 'Dad'],
        summary: {
          totalValue: 200000,
          totalInvested: 160000,
          totalReturns: 40000,
          totalReturnsPct: 25,
          holdingsCount: 2,
        },
        holdings: [
          {
            id: 'INFY',
            symbol: 'INFY',
            name: 'Infosys Ltd',
            assetType: 'STOCK',
            brokers: ['zerodha', 'upstox'],
            tags: ['Personal', 'Dad'],
            breakdown: [
              {
                accountId: 'z1',
                broker: 'zerodha',
                tag: 'Personal',
                quantity: 50,
                invested: 100000,
                current: 120000,
                returns: 20000,
                lastPrice: 2400,
              },
              {
                accountId: 'u1',
                broker: 'upstox',
                tag: 'Dad',
                quantity: 12.5,
                invested: 20000,
                current: 30000,
                returns: 10000,
                lastPrice: 2400,
              },
            ],
            quantity: 62.5,
            averagePrice: 1920,
            lastPrice: 2400,
            invested: 120000,
            current: 150000,
            returns: 30000,
            returnsPct: 25,
          },
          {
            id: 'TCS',
            symbol: 'TCS',
            name: 'Tata Consultancy Services',
            assetType: 'STOCK',
            brokers: ['zerodha'],
            tags: ['Personal'],
            breakdown: [
              {
                accountId: 'z1',
                broker: 'zerodha',
                tag: 'Personal',
                quantity: 12.5,
                invested: 40000,
                current: 50000,
                returns: 10000,
                lastPrice: 4000,
              },
            ],
            quantity: 12.5,
            averagePrice: 3200,
            lastPrice: 4000,
            invested: 40000,
            current: 50000,
            returns: 10000,
            returnsPct: 25,
          },
        ],
        brokerStatuses: [],
      },
      { privacyMode: true }
    );

    assert.ok(privacyPrompt.includes('PRIVACY MODE'));
    assert.ok(privacyPrompt.includes('Overall Portfolio Return: 25.00%'));
    assert.ok(privacyPrompt.includes('allocation=75.00%, gain=25.00%'));
    assert.ok(privacyPrompt.includes('zerodha [Personal]: allocation=60.00%, gain=20.00%'));
    assert.ok(privacyPrompt.includes('upstox [Dad]: allocation=15.00%, gain=50.00%'));
    assert.ok(privacyPrompt.includes('allocation=25.00%, gain=25.00%'));
    assert.ok(privacyPrompt.includes('"valueType":"percent"'));
    assert.equal(privacyPrompt.includes('"valueType":"currency"'), false);
    assert.equal(privacyPrompt.includes('₹'), false);
    assert.equal(privacyPrompt.includes('invested='), false);
    assert.equal(privacyPrompt.includes('current='), false);
    assert.equal(privacyPrompt.includes('qty='), false);
    assert.equal(privacyPrompt.includes('avg='), false);
    assert.equal(privacyPrompt.includes('ltp='), false);
    assert.equal(privacyPrompt.includes('150000'), false);
    assert.equal(privacyPrompt.includes('120000'), false);
    assert.equal(privacyPrompt.includes('200000'), false);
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

    // Verify per-account login-url and callback endpoints exchange request_token -> access_token
    const dir = await createTempDir();
    try {
      const store = new EncryptedStore(dir);
      const portfolioService = new PortfolioService(store, adapter);
      const { app } = createApp({ store, portfolioService });

      const saveRes = await invokeApp<{
        account: { id: string; connected: boolean; hasApiKey: boolean; hasApiSecret: boolean };
      }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: { broker: 'zerodha', tag: 'Personal', apiKey: 'kite_key', apiSecret: 'api_sec' },
      });
      assert.equal(saveRes.status, 201);
      assert.equal(saveRes.body.account.connected, false);
      assert.equal(saveRes.body.account.hasApiKey, true);
      assert.equal(saveRes.body.account.hasApiSecret, true);

      const accountId = saveRes.body.account.id;
      const urlRes = await invokeApp<{ loginUrl: string }>(app, {
        method: 'GET',
        path: `/api/settings/accounts/${accountId}/login-url`,
      });
      assert.equal(urlRes.status, 200);
      assert.equal(urlRes.body.loginUrl, 'https://kite.trade/connect/login?v=3&api_key=kite_key');

      const cbRes = await invokeApp<MaskedSettingsResponse>(app, {
        method: 'POST',
        path: `/api/settings/accounts/${accountId}/callback`,
        body: { requestToken: 'req_tok_123' },
      });
      assert.equal(cbRes.status, 200);
      assert.equal(cbRes.body.accounts[0].connected, true);
      assert.equal(cbRes.body.accounts[0].userId, 'AB1234');
      assert.equal(cbRes.body.accounts[0].userName, 'Test Trader');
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
        account: { id: string; connected: boolean; hasApiKey: boolean; hasApiSecret: boolean };
      }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'upstox',
          tag: 'Personal',
          apiKey: 'upstox_key',
          apiSecret: 'upstox_secret',
          redirectUri: 'http://localhost:5173/settings',
        },
      });
      assert.equal(saveRes.status, 201);
      assert.equal(saveRes.body.account.connected, false);
      assert.equal(saveRes.body.account.hasApiKey, true);
      assert.equal(saveRes.body.account.hasApiSecret, true);

      const accountId = saveRes.body.account.id;
      const urlRes = await invokeApp<{ loginUrl: string }>(app, {
        method: 'GET',
        path: `/api/settings/accounts/${accountId}/login-url`,
      });
      assert.equal(urlRes.status, 200);
      assert.ok(urlRes.body.loginUrl.includes('client_id=upstox_key'));
      assert.ok(urlRes.body.loginUrl.includes(encodeURIComponent(`upstox:${accountId}`)));

      const cbRes = await invokeApp<MaskedSettingsResponse>(app, {
        method: 'POST',
        path: `/api/settings/accounts/${accountId}/callback`,
        body: { code: 'upstox_auth_code_123' },
      });
      assert.equal(cbRes.status, 200);
      assert.equal(cbRes.body.accounts[0].connected, true);
      assert.equal(cbRes.body.accounts[0].userId, 'UP1234');
      assert.equal(cbRes.body.accounts[0].userName, 'Upstox Trader');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('generates RFC 6238 TOTP codes and normalizes Base32 / otpauth secrets', () => {
    const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    assert.equal(generateTotp(rfcSecret, 59_000), '287082');
    assert.equal(generateTotp(rfcSecret, 1_111_111_109_000), '081804');

    assert.equal(normalizeTotpSecret(' jbsw y3dp-ehpk 3pxp== '), 'JBSWY3DPEHPK3PXP');
    assert.equal(
      normalizeTotpSecret('otpauth://totp/Upstox:user?secret=jbswy3dpehpk3pxp&issuer=Upstox'),
      'JBSWY3DPEHPK3PXP'
    );
    assert.throws(() => normalizeTotpSecret('invalid-1890!'), BrokerApiError);
  });

  it('supports Upstox TOTP automated login, auto-refresh on 401, and removing TOTP secret later', async () => {
    const originalFetch = globalThis.fetch;
    const dir = await createTempDir();
    let totpCallCount = 0;
    let currentExpectedToken = 'totp_token_1';
    let holdingsCalls = 0;

    globalThis.fetch = async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      assert.equal(url, 'https://api.upstox.com/v2/totp-login/authorization/token');
      assert.equal(init?.method, 'POST');
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers['x-api-key'], 'upstox_totp_api_key');

      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as {
        totp?: string;
        pin?: string;
      };
      assert.match(parsedBody.totp ?? '', /^\d{6}$/);
      assert.equal(parsedBody.pin, '654321');

      totpCallCount += 1;
      currentExpectedToken = `totp_token_${totpCallCount}`;

      return new Response(
        JSON.stringify({
          access_token: currentExpectedToken,
          user_id: 'UP9999',
          user_name: 'TOTP Trader',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    try {
      const adapter = new UpstoxAdapter((accessToken) => ({
        async getHoldings() {
          holdingsCalls += 1;
          // Simulate expired initial token on first sync to verify automatic TOTP refresh
          if (accessToken === 'totp_token_1' && holdingsCalls === 1) {
            throw { status: 401, message: 'Token expired' };
          }
          assert.equal(accessToken, currentExpectedToken);
          return {
            status: 'success',
            data: [
              {
                isin: 'INE009A01021',
                companyName: 'Infosys Ltd',
                tradingSymbol: 'INFY',
                quantity: 5,
                t1Quantity: 0,
                averagePrice: 1500,
                lastPrice: 1700,
              },
            ],
          };
        },
        async getMutualFundHoldings() {
          return { status: 'success', data: [] };
        },
        async exchangeToken() {
          return {};
        },
      }));

      const store = new EncryptedStore(dir);
      const portfolioService = new PortfolioService(store, new ZerodhaAdapter(), adapter);
      const { app } = createApp({ store, portfolioService });

      // Missing PIN when TOTP secret is given should return 400 and not save anything
      const missingPinRes = await invokeApp<{ error: string }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'upstox',
          tag: 'Auto',
          apiKey: 'upstox_totp_api_key',
          totpSecret: 'JBSWY3DPEHPK3PXP',
        },
      });
      assert.equal(missingPinRes.status, 400);
      assert.ok(missingPinRes.body.error.includes('PIN'));

      // Create Upstox account with TOTP secret + PIN (without apiSecret) -> auto-connects immediately
      const createRes = await invokeApp<{
        account: {
          id: string;
          connected: boolean;
          hasApiKey: boolean;
          hasApiSecret: boolean;
          hasTotpSecret: boolean;
          hasPin: boolean;
          userId?: string;
          userName?: string;
        };
      }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'upstox',
          tag: 'Auto',
          apiKey: 'upstox_totp_api_key',
          totpSecret: 'jbsw y3dp ehpk 3pxp',
          pin: '654321',
        },
      });
      assert.equal(createRes.status, 201);
      assert.equal(totpCallCount, 1);
      assert.equal(createRes.body.account.connected, true);
      assert.equal(createRes.body.account.hasApiKey, true);
      assert.equal(createRes.body.account.hasApiSecret, false);
      assert.equal(createRes.body.account.hasTotpSecret, true);
      assert.equal(createRes.body.account.hasPin, true);
      assert.equal(createRes.body.account.userId, 'UP9999');
      assert.equal(createRes.body.account.userName, 'TOTP Trader');

      // Secrets must be encrypted on disk and never appear in plaintext
      const rawDisk = await fs.readFile(path.join(dir, 'store.enc.json'), 'utf8');
      assert.equal(rawDisk.includes('JBSWY3DPEHPK3PXP'), false);
      assert.equal(rawDisk.includes('654321'), false);
      assert.equal(rawDisk.includes('totp_token_1'), false);

      // Sync portfolio: first call hits 401, triggers automatic TOTP refresh (call #2), and succeeds
      const syncRes = await invokeApp<{
        holdings: Array<{ symbol: string; quantity: number }>;
        brokerStatuses: Array<{ status: string }>;
      }>(app, {
        method: 'POST',
        path: '/api/portfolio/sync',
      });
      assert.equal(syncRes.status, 200);
      assert.equal(totpCallCount, 2);
      assert.equal(syncRes.body.holdings.length, 1);
      assert.equal(syncRes.body.holdings[0].symbol, 'INFY');
      assert.equal(syncRes.body.brokerStatuses[0].status, 'ok');

      // Explicit refresh endpoint also uses TOTP login (call #3)
      const accountId = createRes.body.account.id;
      const refreshRes = await invokeApp<{ refreshedAt: string }>(app, {
        method: 'POST',
        path: `/api/settings/accounts/${accountId}/refresh`,
      });
      assert.equal(refreshRes.status, 200);
      assert.equal(totpCallCount, 3);
      assert.ok(refreshRes.body.refreshedAt);

      // Remove TOTP secret later and configure apiSecret to fall back to OAuth login
      const removeTotpRes = await invokeApp<{
        account: {
          hasTotpSecret: boolean;
          hasPin: boolean;
          hasApiSecret: boolean;
          connected: boolean;
        };
      }>(app, {
        method: 'PUT',
        path: `/api/settings/accounts/${accountId}`,
        body: {
          removeTotpSecret: true,
          apiSecret: 'upstox_oauth_secret',
          redirectUri: 'http://localhost:5173/settings',
        },
      });
      assert.equal(removeTotpRes.status, 200);
      assert.equal(removeTotpRes.body.account.hasTotpSecret, false);
      assert.equal(removeTotpRes.body.account.hasPin, false);
      assert.equal(removeTotpRes.body.account.hasApiSecret, true);
      assert.equal(removeTotpRes.body.account.connected, true);

      // Existing OAuth login URL flow works after removing TOTP secret
      const loginUrlRes = await invokeApp<{ loginUrl: string }>(app, {
        method: 'GET',
        path: `/api/settings/accounts/${accountId}/login-url`,
      });
      assert.equal(loginUrlRes.status, 200);
      assert.ok(
        loginUrlRes.body.loginUrl.startsWith(
          'https://api.upstox.com/v2/login/authorization/dialog?'
        )
      );

      // Refresh endpoint now rejects since TOTP secret was removed and no authCode exists
      const refreshAfterRemove = await invokeApp<{ error: string }>(app, {
        method: 'POST',
        path: `/api/settings/accounts/${accountId}/refresh`,
      });
      assert.equal(refreshAfterRemove.status, 400);
    } finally {
      globalThis.fetch = originalFetch;
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('supports Zerodha TOTP automated login, auto-refresh on TokenException, and removing TOTP secret later', async () => {
    const originalFetch = globalThis.fetch;
    const dir = await createTempDir();
    let totpLoginCount = 0;
    let currentExpectedToken = '';
    let holdingsCalls = 0;

    globalThis.fetch = async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;

      if (url === 'https://kite.zerodha.com/api/login') {
        assert.equal(init?.method, 'POST');
        const params = new URLSearchParams(String(init?.body ?? ''));
        assert.equal(params.get('user_id'), 'AB1234');
        assert.equal(params.get('password'), 'kite_pass_secret');
        return new Response(
          JSON.stringify({ status: 'success', data: { request_id: 'req_id_1' } }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'Set-Cookie': 'kf_session=sess_abc; Path=/; HttpOnly',
            },
          }
        );
      }

      if (url === 'https://kite.zerodha.com/api/twofa') {
        assert.equal(init?.method, 'POST');
        const headers = init?.headers as Record<string, string>;
        assert.ok(headers.Cookie?.includes('kf_session=sess_abc'));
        const params = new URLSearchParams(String(init?.body ?? ''));
        assert.equal(params.get('user_id'), 'AB1234');
        assert.equal(params.get('request_id'), 'req_id_1');
        assert.equal(params.get('twofa_type'), 'totp');
        assert.equal(params.get('skip_session'), 'true');
        assert.match(params.get('twofa_value') ?? '', /^\d{6}$/);
        return new Response(JSON.stringify({ status: 'success' }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Set-Cookie': 'enctoken=enc_xyz; Path=/',
          },
        });
      }

      if (url === 'https://kite.trade/connect/login?v=3&api_key=kite_totp_key') {
        assert.equal(init?.method, 'GET');
        assert.equal(init?.redirect, 'manual');
        const headers = init?.headers as Record<string, string>;
        assert.ok(headers.Cookie?.includes('enctoken=enc_xyz'));
        totpLoginCount += 1;
        return new Response(null, {
          status: 302,
          headers: {
            Location: `http://localhost:5173/settings?status=success&request_token=req_tok_totp_${totpLoginCount}`,
          },
        });
      }

      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    try {
      let clientToken = '';
      const adapter = new ZerodhaAdapter(
        () =>
          ({
            setAccessToken(token: string) {
              clientToken = token;
            },
            setSessionExpiryHook() {},
            getLoginURL() {
              return 'https://kite.trade/connect/login?v=3&api_key=kite_totp_key';
            },
            async generateSession(requestToken: string, apiSecret: string) {
              assert.equal(requestToken, `req_tok_totp_${totpLoginCount}`);
              assert.equal(apiSecret, 'kite_totp_secret');
              currentExpectedToken = `kite_totp_token_${totpLoginCount}`;
              return {
                access_token: currentExpectedToken,
                user_id: 'AB1234',
                user_name: 'Zerodha TOTP Trader',
              };
            },
            async getHoldings() {
              holdingsCalls += 1;
              if (clientToken === 'kite_totp_token_1' && holdingsCalls === 1) {
                throw { error_type: 'TokenException', message: 'Session expired' };
              }
              assert.equal(clientToken, currentExpectedToken);
              return [
                {
                  tradingsymbol: 'HDFCBANK',
                  isin: 'INE040A01034',
                  quantity: 8,
                  average_price: 1500,
                  last_price: 1750,
                },
              ];
            },
            async getMFHoldings() {
              return [];
            },
          }) as unknown as Connect
      );

      const store = new EncryptedStore(dir);
      const portfolioService = new PortfolioService(store, adapter);
      const { app } = createApp({ store, portfolioService });

      const missingPasswordRes = await invokeApp<{ error: string }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'zerodha',
          tag: 'Auto',
          apiKey: 'kite_totp_key',
          apiSecret: 'kite_totp_secret',
          userId: 'AB1234',
          totpSecret: 'JBSWY3DPEHPK3PXP',
        },
      });
      assert.equal(missingPasswordRes.status, 400);
      assert.ok(missingPasswordRes.body.error.includes('Password'));

      const missingUserIdRes = await invokeApp<{ error: string }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'zerodha',
          tag: 'Auto',
          apiKey: 'kite_totp_key',
          apiSecret: 'kite_totp_secret',
          password: 'kite_pass_secret',
          totpSecret: 'JBSWY3DPEHPK3PXP',
        },
      });
      assert.equal(missingUserIdRes.status, 400);
      assert.ok(missingUserIdRes.body.error.includes('User ID'));

      const createRes = await invokeApp<{
        account: {
          id: string;
          connected: boolean;
          hasApiKey: boolean;
          hasApiSecret: boolean;
          hasTotpSecret: boolean;
          hasPassword: boolean;
          userId?: string;
          userName?: string;
        };
      }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'zerodha',
          tag: 'Auto',
          apiKey: 'kite_totp_key',
          apiSecret: 'kite_totp_secret',
          userId: 'AB1234',
          password: 'kite_pass_secret',
          totpSecret: 'jbsw y3dp ehpk 3pxp',
        },
      });
      assert.equal(createRes.status, 201);
      assert.equal(totpLoginCount, 1);
      assert.equal(createRes.body.account.connected, true);
      assert.equal(createRes.body.account.hasApiKey, true);
      assert.equal(createRes.body.account.hasApiSecret, true);
      assert.equal(createRes.body.account.hasTotpSecret, true);
      assert.equal(createRes.body.account.hasPassword, true);
      assert.equal(createRes.body.account.userId, 'AB1234');
      assert.equal(createRes.body.account.userName, 'Zerodha TOTP Trader');

      const rawDisk = await fs.readFile(path.join(dir, 'store.enc.json'), 'utf8');
      assert.equal(rawDisk.includes('JBSWY3DPEHPK3PXP'), false);
      assert.equal(rawDisk.includes('kite_pass_secret'), false);
      assert.equal(rawDisk.includes('kite_totp_token_1'), false);

      // Sync portfolio: TokenException on call #1 triggers automatic TOTP re-login (call #2)
      const syncRes = await invokeApp<{
        holdings: Array<{ symbol: string; quantity: number }>;
        brokerStatuses: Array<{ status: string }>;
      }>(app, {
        method: 'POST',
        path: '/api/portfolio/sync',
      });
      assert.equal(syncRes.status, 200);
      assert.equal(totpLoginCount, 2);
      assert.equal(syncRes.body.holdings.length, 1);
      assert.equal(syncRes.body.holdings[0].symbol, 'HDFCBANK');
      assert.equal(syncRes.body.brokerStatuses[0].status, 'ok');

      // Explicit refresh endpoint also uses Zerodha TOTP login (call #3)
      const accountId = createRes.body.account.id;
      const refreshRes = await invokeApp<{ refreshedAt: string }>(app, {
        method: 'POST',
        path: `/api/settings/accounts/${accountId}/refresh`,
      });
      assert.equal(refreshRes.status, 200);
      assert.equal(totpLoginCount, 3);
      assert.ok(refreshRes.body.refreshedAt);

      // Removing TOTP secret clears password + TOTP secret while preserving OAuth login
      const removeTotpRes = await invokeApp<{
        account: {
          hasTotpSecret: boolean;
          hasPassword: boolean;
          hasApiSecret: boolean;
          connected: boolean;
        };
      }>(app, {
        method: 'PUT',
        path: `/api/settings/accounts/${accountId}`,
        body: {
          removeTotpSecret: true,
        },
      });
      assert.equal(removeTotpRes.status, 200);
      assert.equal(removeTotpRes.body.account.hasTotpSecret, false);
      assert.equal(removeTotpRes.body.account.hasPassword, false);
      assert.equal(removeTotpRes.body.account.hasApiSecret, true);
      assert.equal(removeTotpRes.body.account.connected, true);

      const refreshAfterRemove = await invokeApp<{ error: string }>(app, {
        method: 'POST',
        path: `/api/settings/accounts/${accountId}/refresh`,
      });
      assert.equal(refreshAfterRemove.status, 400);
    } finally {
      globalThis.fetch = originalFetch;
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('preserves previously fetched holdings and lastFetchedAt when broker login or sync fails', async () => {
    const dir = await createTempDir();
    let zerodhaShouldFail = false;

    try {
      const zerodhaAdapter = new ZerodhaAdapter(
        () =>
          ({
            setAccessToken() {},
            setSessionExpiryHook() {},
            async getHoldings() {
              if (zerodhaShouldFail) {
                throw { error_type: 'TokenException', message: 'Session expired' };
              }
              return [
                {
                  tradingsymbol: 'TCS',
                  isin: 'INE467B01029',
                  quantity: 5,
                  average_price: 3000,
                  last_price: 3600,
                },
              ];
            },
            async getMFHoldings() {
              return [];
            },
          }) as unknown as Connect
      );

      const upstoxAdapter = new UpstoxAdapter(() => ({
        async getHoldings() {
          return {
            status: 'success',
            data: [
              {
                isin: 'INE002A01018',
                companyName: 'Reliance Industries Ltd',
                tradingSymbol: 'RELIANCE',
                quantity: 4,
                t1Quantity: 0,
                averagePrice: 2400,
                lastPrice: 2800,
              },
            ],
          };
        },
        async getMutualFundHoldings() {
          return { status: 'success', data: [] };
        },
        async exchangeToken() {
          return {};
        },
      }));

      const store = new EncryptedStore(dir);
      const portfolioService = new PortfolioService(store, zerodhaAdapter, upstoxAdapter);
      const { app } = createApp({ store, portfolioService });

      const zRes = await invokeApp<{ account: { id: string } }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'zerodha',
          tag: 'Personal',
          apiKey: 'kite_key',
          apiSecret: 'kite_secret',
          accessToken: 'valid_kite_token',
        },
      });
      assert.equal(zRes.status, 201);
      const zerodhaId = zRes.body.account.id;

      const uRes = await invokeApp<{ account: { id: string } }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'upstox',
          tag: 'Dad',
          accessToken: 'valid_upstox_token',
        },
      });
      assert.equal(uRes.status, 201);

      // Initial sync succeeds for both accounts
      const firstSync = await invokeApp<PortfolioSnapshot>(app, {
        method: 'POST',
        path: '/api/portfolio/sync',
      });
      assert.equal(firstSync.status, 200);
      assert.equal(firstSync.body.holdings.length, 2);

      const initialZerodhaStatus = firstSync.body.brokerStatuses.find(
        (s) => s.accountId === zerodhaId
      );
      assert.ok(initialZerodhaStatus);
      assert.equal(initialZerodhaStatus.status, 'ok');
      assert.equal(initialZerodhaStatus.usingCachedHoldings, false);
      const initialFetchedAt = initialZerodhaStatus.lastFetchedAt;
      assert.ok(initialFetchedAt);

      // Simulate time advancing + Zerodha session expiring / login failing
      await new Promise((resolve) => setTimeout(resolve, 15));
      zerodhaShouldFail = true;

      // Failed manual refresh in Settings also records failure without losing holdings
      const failedRefresh = await invokeApp<{ error: string }>(app, {
        method: 'POST',
        path: `/api/settings/accounts/${zerodhaId}/refresh`,
      });
      assert.equal(failedRefresh.status, 400);

      const afterFailedRefresh = await invokeApp<PortfolioSnapshot>(app, {
        method: 'GET',
        path: '/api/portfolio',
      });
      assert.equal(afterFailedRefresh.status, 200);
      assert.equal(afterFailedRefresh.body.holdings.length, 2);
      const refreshFailedStatus = afterFailedRefresh.body.brokerStatuses.find(
        (s) => s.accountId === zerodhaId
      );
      assert.ok(refreshFailedStatus);
      assert.equal(refreshFailedStatus.status, 'error');
      assert.equal(refreshFailedStatus.usingCachedHoldings, true);
      assert.equal(refreshFailedStatus.lastFetchedAt, initialFetchedAt);

      // Subsequent sync fails for Zerodha but succeeds for Upstox:
      // Zerodha holdings remain visible with original lastFetchedAt; Upstox gets a newer timestamp
      const secondSync = await invokeApp<PortfolioSnapshot>(app, {
        method: 'POST',
        path: '/api/portfolio/sync',
      });
      assert.equal(secondSync.status, 200);
      assert.equal(secondSync.body.holdings.length, 2);
      const tcsHolding = secondSync.body.holdings.find((h) => h.symbol === 'TCS');
      assert.ok(tcsHolding);
      assert.equal(tcsHolding.current, 18000);

      const failedStatus = secondSync.body.brokerStatuses.find((s) => s.accountId === zerodhaId);
      const okStatus = secondSync.body.brokerStatuses.find((s) => s.broker === 'upstox');
      assert.ok(failedStatus);
      assert.ok(okStatus);
      assert.equal(failedStatus.status, 'token_expired');
      assert.equal(failedStatus.usingCachedHoldings, true);
      assert.equal(failedStatus.holdingsCount, 1);
      assert.equal(failedStatus.lastFetchedAt, initialFetchedAt);
      assert.equal(okStatus.status, 'ok');
      assert.equal(okStatus.usingCachedHoldings, false);
      assert.notEqual(okStatus.lastFetchedAt, initialFetchedAt);

      // Renaming tag while Zerodha is still failing clears portfolioCache,
      // yet getPortfolio() still falls back to accountHoldingsCache with the new tag!
      const renameRes = await invokeApp(app, {
        method: 'PUT',
        path: `/api/settings/accounts/${zerodhaId}`,
        body: { tag: 'Self' },
      });
      assert.equal(renameRes.status, 200);

      const afterRename = await invokeApp<PortfolioSnapshot>(app, {
        method: 'GET',
        path: '/api/portfolio',
      });
      assert.equal(afterRename.status, 200);
      assert.ok(afterRename.body.availableTags.includes('Self'));
      const renamedHolding = afterRename.body.holdings.find((h) => h.symbol === 'TCS');
      assert.ok(renamedHolding);
      assert.deepEqual(renamedHolding.tags, ['Self']);
      const renamedStatus = afterRename.body.brokerStatuses.find((s) => s.accountId === zerodhaId);
      assert.equal(renamedStatus?.lastFetchedAt, initialFetchedAt);
      assert.equal(renamedStatus?.usingCachedHoldings, true);

      // Deleting the account cleans up its cached holdings
      const delRes = await invokeApp(app, {
        method: 'DELETE',
        path: `/api/settings/accounts/${zerodhaId}`,
      });
      assert.equal(delRes.status, 200);
      const rawStoreAfterDelete = await store.read();
      assert.equal(rawStoreAfterDelete.accountHoldingsCache?.[zerodhaId], undefined);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('IndmoneyAdapter', () => {
  it('fetches holdings with NSE/BSE quote fallback and handles TokenException expiry', async () => {
    const requestedUrls: string[] = [];
    const adapter = new IndmoneyAdapter(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      const headers = (init?.headers ?? {}) as Record<string, string>;

      if (url === 'https://api.indstocks.com/portfolio/holdings') {
        if (headers.Authorization === 'expired_ind_token') {
          return new Response(
            JSON.stringify({
              status: 'error',
              error_type: 'TokenException',
              message: 'Invalid or expired token',
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          );
        }

        assert.equal(headers.Authorization, 'valid_ind_token');
        return new Response(
          JSON.stringify({
            status: 'success',
            data: [
              {
                security_id: '2885',
                symbol: 'RELIANCE',
                isin: 'INE002A01018',
                total_qty: 10,
                used_qty: 0,
                avg_price: 2500,
                t1_qty: 2,
                dp_qty: 8,
              },
              {
                security_id: '500112',
                symbol: 'SBIN',
                isin: 'INE062A01020',
                total_qty: 5,
                used_qty: 0,
                avg_price: 700,
                t1_qty: 0,
                dp_qty: 5,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.startsWith('https://api.indstocks.com/market/quotes/full?')) {
        const parsed = new URL(url);
        const codes = parsed.searchParams.get('scrip-codes') ?? '';
        if (codes.includes('NSE_2885')) {
          return new Response(
            JSON.stringify({
              status: 'success',
              data: {
                NSE_2885: {
                  live_price: 2900,
                  day_change: 40,
                  day_change_percentage: 1.4,
                },
              },
              errors: {
                NSE_500112: { error_code: 'QUOTE_NOT_AVAILABLE', message: 'Not on NSE' },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (codes === 'BSE_500112') {
          return new Response(
            JSON.stringify({
              status: 'success',
              data: {
                BSE_500112: {
                  live_price: 820,
                  day_change: 12,
                  day_change_percentage: 1.48,
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }

      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const holdings = await adapter.fetchHoldings({
      id: 'ind-1',
      tag: 'Personal',
      enabled: true,
      accessToken: 'valid_ind_token',
      updatedAt: new Date().toISOString(),
    });

    assert.equal(holdings.length, 2);
    assert.equal(holdings[0].broker, 'indmoney');
    assert.equal(holdings[0].symbol, 'RELIANCE');
    assert.equal(holdings[0].quantity, 10);
    assert.equal(holdings[0].lastPrice, 2900);
    assert.equal(holdings[0].invested, 25000);
    assert.equal(holdings[0].current, 29000);
    assert.equal(holdings[0].returns, 4000);

    assert.equal(holdings[1].symbol, 'SBIN');
    assert.equal(holdings[1].lastPrice, 820);
    assert.equal(holdings[1].current, 4100);
    assert.ok(requestedUrls.some((u) => u.includes('BSE_500112')));

    await assert.rejects(
      () =>
        adapter.fetchHoldings({
          enabled: true,
          accessToken: 'expired_ind_token',
          updatedAt: new Date().toISOString(),
        }),
      BrokerTokenExpiredError
    );
  });

  it('supports INDmoney TOTP token generation, auto-refresh on TokenException, and removing TOTP secret later', async () => {
    const dir = await createTempDir();
    let tokenCallCount = 0;
    let currentExpectedToken = '';
    let holdingsCallCount = 0;

    const adapter = new IndmoneyAdapter(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = (init?.headers ?? {}) as Record<string, string>;

      if (url === 'https://api.indmoney.com/generate/token') {
        assert.equal(init?.method, 'POST');
        assert.equal(headers['x-api-key'], 'ind_client_id_123');
        const body = JSON.parse(String(init?.body ?? '{}')) as { mpin?: string; totp?: string };
        assert.equal(body.mpin, '1234');
        assert.match(body.totp ?? '', /^\d{6}$/);

        tokenCallCount += 1;
        currentExpectedToken = `ind_totp_token_${tokenCallCount}`;
        return new Response(
          JSON.stringify({
            token: currentExpectedToken,
            expires_in: 1752557400,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url === 'https://api.indstocks.com/user/profile') {
        assert.equal(headers.Authorization, currentExpectedToken);
        return new Response(
          JSON.stringify({
            status: 'success',
            data: {
              user_id: '5960668',
              first_name: 'Aarav',
              last_name: 'Mehta',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url === 'https://api.indstocks.com/portfolio/holdings') {
        holdingsCallCount += 1;
        if (headers.Authorization === 'ind_totp_token_1' && holdingsCallCount === 1) {
          return new Response(
            JSON.stringify({
              status: 'error',
              error_type: 'TokenException',
              message: 'Token expired at 07:00 IST',
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          );
        }
        assert.equal(headers.Authorization, currentExpectedToken);
        return new Response(
          JSON.stringify({
            status: 'success',
            data: [
              {
                security_id: '11536',
                symbol: 'TCS',
                isin: 'INE467B01029',
                total_qty: 4,
                used_qty: 0,
                avg_price: 3500,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.startsWith('https://api.indstocks.com/market/quotes/full?')) {
        return new Response(
          JSON.stringify({
            status: 'success',
            data: {
              NSE_11536: { live_price: 4000 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    try {
      const store = new EncryptedStore(dir);
      const portfolioService = new PortfolioService(
        store,
        new ZerodhaAdapter(),
        new UpstoxAdapter(),
        undefined,
        adapter
      );
      const { app } = createApp({ store, portfolioService });

      // Missing MPIN when TOTP secret is given should return 400
      const missingPinRes = await invokeApp<{ error: string }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'indmoney',
          tag: 'Personal',
          apiKey: 'ind_client_id_123',
          totpSecret: 'JBSWY3DPEHPK3PXP',
        },
      });
      assert.equal(missingPinRes.status, 400);
      assert.ok(missingPinRes.body.error.includes('MPIN'));

      // Create INDmoney account with Client ID + MPIN + TOTP secret -> auto-connects immediately
      const createRes = await invokeApp<{
        account: {
          id: string;
          broker: string;
          connected: boolean;
          hasApiKey: boolean;
          hasApiSecret: boolean;
          hasTotpSecret: boolean;
          hasPin: boolean;
          userId?: string;
          userName?: string;
        };
      }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'indmoney',
          tag: 'Personal',
          apiKey: 'ind_client_id_123',
          pin: '1234',
          totpSecret: 'jbsw y3dp ehpk 3pxp',
        },
      });
      assert.equal(createRes.status, 201);
      assert.equal(tokenCallCount, 1);
      assert.equal(createRes.body.account.broker, 'indmoney');
      assert.equal(createRes.body.account.connected, true);
      assert.equal(createRes.body.account.hasApiKey, true);
      assert.equal(createRes.body.account.hasApiSecret, false);
      assert.equal(createRes.body.account.hasTotpSecret, true);
      assert.equal(createRes.body.account.hasPin, true);
      assert.equal(createRes.body.account.userId, '5960668');
      assert.equal(createRes.body.account.userName, 'Aarav Mehta');

      // Secrets must be encrypted on disk
      const rawDisk = await fs.readFile(path.join(dir, 'store.enc.json'), 'utf8');
      assert.equal(rawDisk.includes('JBSWY3DPEHPK3PXP'), false);
      assert.equal(rawDisk.includes('ind_totp_token_1'), false);

      // Sync portfolio: TokenException on call #1 triggers automatic TOTP refresh (call #2)
      const syncRes = await invokeApp<{
        connectedBrokers: string[];
        holdings: Array<{ symbol: string; quantity: number; current: number }>;
        brokerStatuses: Array<{ broker: string; status: string }>;
      }>(app, {
        method: 'POST',
        path: '/api/portfolio/sync',
      });
      assert.equal(syncRes.status, 200);
      assert.equal(tokenCallCount, 2);
      assert.deepEqual(syncRes.body.connectedBrokers, ['indmoney']);
      assert.equal(syncRes.body.holdings.length, 1);
      assert.equal(syncRes.body.holdings[0].symbol, 'TCS');
      assert.equal(syncRes.body.holdings[0].current, 16000);
      assert.equal(syncRes.body.brokerStatuses[0].broker, 'indmoney');
      assert.equal(syncRes.body.brokerStatuses[0].status, 'ok');

      // Explicit refresh endpoint also generates a fresh token via TOTP (call #3)
      const accountId = createRes.body.account.id;
      const refreshRes = await invokeApp<{ refreshedAt: string }>(app, {
        method: 'POST',
        path: `/api/settings/accounts/${accountId}/refresh`,
      });
      assert.equal(refreshRes.status, 200);
      assert.equal(tokenCallCount, 3);
      assert.ok(refreshRes.body.refreshedAt);

      // Remove TOTP credentials while preserving the active accessToken
      const removeTotpRes = await invokeApp<{
        account: {
          hasTotpSecret: boolean;
          hasPin: boolean;
          hasApiKey: boolean;
          connected: boolean;
        };
      }>(app, {
        method: 'PUT',
        path: `/api/settings/accounts/${accountId}`,
        body: {
          removeTotpSecret: true,
        },
      });
      assert.equal(removeTotpRes.status, 200);
      assert.equal(removeTotpRes.body.account.hasTotpSecret, false);
      assert.equal(removeTotpRes.body.account.hasPin, false);
      assert.equal(removeTotpRes.body.account.hasApiKey, false);
      assert.equal(removeTotpRes.body.account.connected, true);

      // Refresh after removing TOTP credentials returns 400
      const refreshAfterRemove = await invokeApp<{ error: string }>(app, {
        method: 'POST',
        path: `/api/settings/accounts/${accountId}/refresh`,
      });
      assert.equal(refreshAfterRemove.status, 400);

      // Direct Access Token account creation & per-broker tag uniqueness
      const directRes = await invokeApp<{
        account: { id: string; broker: string; tag: string; connected: boolean; hasAccessToken: boolean };
      }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'indmoney',
          tag: 'Dad',
          accessToken: 'direct_ind_access_token_xyz',
        },
      });
      assert.equal(directRes.status, 201);
      assert.equal(directRes.body.account.broker, 'indmoney');
      assert.equal(directRes.body.account.connected, true);
      assert.equal(directRes.body.account.hasAccessToken, true);

      const dupIndRes = await invokeApp<{ error: string }>(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'indmoney',
          tag: 'dad',
          accessToken: 'another_ind_token',
        },
      });
      assert.equal(dupIndRes.status, 409);
      assert.ok(dupIndRes.body.error.includes('unique per broker'));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('FxRateService & Foreign Investments', () => {
  it('fetches USD-INR conversion rate from open websites, caches locally, and falls back to stale cache when offline', async () => {
    const dir = await createTempDir();
    let fetchCalls = 0;
    let shouldFail = false;

    try {
      const store = new EncryptedStore(dir);
      const fxService = new FxRateService(store, async (input) => {
        fetchCalls += 1;
        const url = typeof input === 'string' ? input : input.toString();
        if (shouldFail) {
          throw new Error('Network unreachable');
        }
        // Fail primary to verify fallback to frankfurter.app
        if (url.includes('open.er-api.com')) {
          return new Response('rate limited', { status: 429 });
        }
        if (url.includes('frankfurter.app')) {
          return new Response(JSON.stringify({ rates: { INR: 85.5 } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        throw new Error(`Unexpected FX URL: ${url}`);
      });

      // 1st call fetches live rate via fallback provider and persists locally
      const first = await fxService.getUsdToInrRate();
      assert.ok(first);
      assert.equal(first.usdToInr, 85.5);
      assert.equal(first.source, 'frankfurter.app');
      assert.equal(first.isStale, false);
      assert.equal(fetchCalls, 2);

      // 2nd call within TTL uses local cache without hitting network
      const second = await fxService.getUsdToInrRate();
      assert.ok(second);
      assert.equal(second.usdToInr, 85.5);
      assert.equal(fetchCalls, 2);

      // Verify persisted in EncryptedStore across new FxRateService instance
      shouldFail = true;
      const fxReloaded = new FxRateService(new EncryptedStore(dir), async () => {
        throw new Error('Offline');
      });
      const cachedWhileFresh = await fxReloaded.getUsdToInrRate();
      assert.ok(cachedWhileFresh);
      assert.equal(cachedWhileFresh.usdToInr, 85.5);

      // Force refresh when offline returns cached rate marked stale
      const staleFallback = await fxReloaded.getUsdToInrRate(true);
      assert.ok(staleFallback);
      assert.equal(staleFallback.usdToInr, 85.5);
      assert.equal(staleFallback.isStale, true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('aggregates foreign investments from INDmoney and Upstox, converts overall top summary to INR, and filters by tag', async () => {
    const dir = await createTempDir();

    try {
      const store = new EncryptedStore(dir);
      const fxService = new FxRateService(store, async () =>
        new Response(JSON.stringify({ result: 'success', rates: { INR: 85 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      const indmoneyAdapter = new IndmoneyAdapter(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === 'https://api.indstocks.com/portfolio/holdings') {
          return new Response(
            JSON.stringify({
              status: 'success',
              data: [
                {
                  security_id: '2885',
                  symbol: 'RELIANCE',
                  isin: 'INE002A01018',
                  total_qty: 10,
                  avg_price: 2500,
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.startsWith('https://api.indstocks.com/market/quotes/full?')) {
          return new Response(
            JSON.stringify({
              status: 'success',
              data: { NSE_2885: { live_price: 3000 } },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.startsWith('https://api.indmoney.com/global/v1/portfolio')) {
          return new Response(
            JSON.stringify({
              status: 'success',
              data: {
                holdings: [
                  {
                    security_id: '116532',
                    symbol: 'AAPL',
                    quantity: 2,
                    avg_price: 200,
                    invested_amount: 400,
                    is_active: true,
                  },
                  {
                    security_id: '116533',
                    symbol: 'VTI',
                    quantity: 1,
                    avg_price: 250,
                    invested_amount: 250,
                    is_active: true,
                  },
                ],
                has_more: false,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.startsWith('https://api.indmoney.com/global/v1/market/quotes/ltp?')) {
          return new Response(
            JSON.stringify({
              status: 'success',
              data: {
                '116532': { security_id: '116532', symbol: 'AAPL', live_price: 250 },
                '116533': { security_id: '116533', symbol: 'VTI', live_price: 300 },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error(`Unexpected INDmoney URL: ${url}`);
      });

      const upstoxAdapter = new UpstoxAdapter(() => ({
        async getHoldings() {
          return { status: 'success', data: [] };
        },
        async getMutualFundHoldings() {
          return { status: 'success', data: [] };
        },
        async getUsHoldings() {
          return {
            status: 'success',
            data: [
              {
                instrument_key: 'US_EQ|AAPL',
                trading_symbol: 'AAPL',
                company_name: 'Apple Inc.',
                exchange: 'US_EQ',
                average_price: 180,
                quantity: 1,
                invested_value: 180,
                last_price: 250,
                current_value: 250,
                pnl: 70,
              },
            ],
          };
        },
        async exchangeToken() {
          return {};
        },
      }));

      const portfolioService = new PortfolioService(
        store,
        zerodhaAdapterPlaceholder(),
        upstoxAdapter,
        undefined,
        indmoneyAdapter,
        fxService
      );
      const { app } = createApp({ store, portfolioService });

      await invokeApp(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'indmoney',
          tag: 'Personal',
          accessToken: 'ind_tok',
        },
      });
      await invokeApp(app, {
        method: 'POST',
        path: '/api/settings/accounts',
        body: {
          broker: 'upstox',
          tag: 'Dad',
          accessToken: 'upstox_tok',
        },
      });

      const syncRes = await invokeApp<PortfolioSnapshot>(app, {
        method: 'POST',
        path: '/api/portfolio/sync',
      });
      assert.equal(syncRes.status, 200);

      // Domestic holdings: RELIANCE invested=25000, current=30000
      assert.equal(syncRes.body.holdings.length, 1);
      assert.equal(syncRes.body.holdings[0].symbol, 'RELIANCE');

      // Foreign holdings: AAPL merged across INDmoney (2) + Upstox (1) = 3 shares ($580 invested, $750 current)
      // plus VTI ($250 invested, $300 current) => Foreign USD total: $830 invested, $1050 current, +$220 returns
      assert.ok(syncRes.body.foreignHoldings);
      assert.equal(syncRes.body.foreignHoldings.length, 2);
      const aapl = syncRes.body.foreignHoldings.find((h) => h.symbol === 'AAPL');
      assert.ok(aapl);
      assert.equal(aapl.name, 'Apple Inc.');
      assert.equal(aapl.quantity, 3);
      assert.equal(aapl.invested, 580);
      assert.equal(aapl.current, 750);
      assert.deepEqual(aapl.brokers, ['indmoney', 'upstox']);

      assert.ok(syncRes.body.foreignSummary);
      assert.equal(syncRes.body.foreignSummary.totalInvested, 830);
      assert.equal(syncRes.body.foreignSummary.totalValue, 1050);
      assert.equal(syncRes.body.foreignSummary.totalReturns, 220);

      // FX rate = 85 INR/USD => Foreign in INR: invested = 70550, current = 89250
      // Overall top summary in INR = Domestic + Foreign*85 => invested = 95550, current = 119250
      assert.equal(syncRes.body.fxRate?.usdToInr, 85);
      assert.equal(syncRes.body.summary.totalInvested, 95550);
      assert.equal(syncRes.body.summary.totalValue, 119250);
      assert.equal(syncRes.body.summary.totalReturns, 23700);
      assert.equal(syncRes.body.summary.holdingsCount, 3);

      // Tag filter for 'Dad' shows only Upstox AAPL foreign holding (0 domestic, $180->$250, INR 15300->21250)
      const dadOnly = filterPortfolioByTags(syncRes.body, ['Dad']);
      assert.equal(dadOnly.holdings.length, 0);
      assert.equal(dadOnly.foreignHoldings?.length, 1);
      assert.equal(dadOnly.foreignSummary?.totalInvested, 180);
      assert.equal(dadOnly.foreignSummary?.totalValue, 250);
      assert.equal(dadOnly.summary.totalInvested, 15300);
      assert.equal(dadOnly.summary.totalValue, 21250);

      // System prompt includes foreign holdings in both normal and privacy modes
      const normalPrompt = buildPortfolioSystemPrompt(syncRes.body);
      assert.ok(normalPrompt.includes('FOREIGN HOLDINGS (USD, FX 1 USD = ₹85.00)'));
      assert.ok(normalPrompt.includes('Apple Inc.'));

      const privacyPrompt = buildPortfolioSystemPrompt(syncRes.body, { privacyMode: true });
      assert.ok(privacyPrompt.includes('FOREIGN HOLDINGS (USD / GLOBAL, PERCENTAGES ONLY)'));
      assert.equal(privacyPrompt.includes('$'), false);
      assert.equal(privacyPrompt.includes('₹'), false);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

function zerodhaAdapterPlaceholder() {
  return new ZerodhaAdapter();
}
