import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getLlmProvider, listLlmProviders } from '../llm/registry.js';
import { PortfolioService } from '../services/portfolioService.js';
import { EncryptedStore, maskSecret } from '../storage/encryptedStore.js';
import type {
  ConnectableBrokerId,
  MaskedBrokerAccount,
  MaskedSettingsResponse,
  PersistedStoreData,
  StoredBrokerAccount,
  UpstoxAccount,
  ZerodhaAccount,
} from '../types/index.js';

class HttpValidationError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'HttpValidationError';
  }
}

export function buildMaskedAccount(acct: StoredBrokerAccount): MaskedBrokerAccount {
  return {
    id: acct.id,
    broker: acct.broker,
    tag: acct.tag,
    enabled: acct.enabled,
    connected: Boolean(acct.enabled && acct.accessToken),
    hasApiKey: Boolean(acct.apiKey),
    hasApiSecret: Boolean(acct.apiSecret),
    hasAccessToken: Boolean(acct.accessToken),
    hasRefreshToken: Boolean(acct.refreshToken),
    apiKeyMasked: maskSecret(acct.apiKey),
    accessTokenMasked: maskSecret(acct.accessToken),
    redirectUri: acct.broker === 'upstox' ? acct.redirectUri : undefined,
    userId: acct.userId,
    userName: acct.userName,
    updatedAt: acct.updatedAt,
    lastRefreshedAt: acct.lastRefreshedAt,
  };
}

export function buildMaskedSettings(data: PersistedStoreData): MaskedSettingsResponse {
  const llm = data.llm;

  return {
    accounts: data.brokerAccounts.map(buildMaskedAccount),
    demo: {
      connected: Boolean(data.demo?.enabled),
      updatedAt: data.demo?.updatedAt,
    },
    llm: {
      configured: Boolean(llm?.apiKey && llm?.model),
      provider: llm?.provider ?? 'gemini',
      model: llm?.model ?? 'gemini-2.5-flash',
      hasApiKey: Boolean(llm?.apiKey),
      apiKeyMasked: maskSecret(llm?.apiKey),
      updatedAt: llm?.updatedAt,
      availableProviders: listLlmProviders(),
    },
  };
}

function ensureUniqueTag(
  accounts: StoredBrokerAccount[],
  broker: ConnectableBrokerId,
  tag: string,
  excludeAccountId?: string
): void {
  const normalized = tag.trim().toLowerCase();
  const conflict = accounts.find(
    (a) =>
      a.broker === broker &&
      a.id !== excludeAccountId &&
      a.tag.trim().toLowerCase() === normalized
  );
  if (conflict) {
    const label = broker === 'zerodha' ? 'Zerodha' : 'Upstox';
    throw new HttpValidationError(
      409,
      `Tag "${tag.trim()}" already exists for ${label}. Tags must be unique per broker.`
    );
  }
}

const createAccountSchema = z.object({
  broker: z.enum(['zerodha', 'upstox']),
  tag: z.string().trim().min(1, 'Account tag is required').max(40, 'Tag must be 40 characters or fewer'),
  enabled: z.boolean().optional(),
  apiKey: z.string().trim().optional(),
  apiSecret: z.string().trim().optional(),
  accessToken: z.string().trim().optional(),
  refreshToken: z.string().trim().optional(),
  requestToken: z.string().trim().optional(),
  redirectUri: z.string().trim().optional(),
  authCode: z.string().trim().optional(),
});

const updateAccountSchema = z.object({
  tag: z
    .string()
    .trim()
    .min(1, 'Account tag is required')
    .max(40, 'Tag must be 40 characters or fewer')
    .optional(),
  enabled: z.boolean().optional(),
  apiKey: z.string().trim().optional(),
  apiSecret: z.string().trim().optional(),
  accessToken: z.string().trim().optional(),
  refreshToken: z.string().trim().optional(),
  requestToken: z.string().trim().optional(),
  redirectUri: z.string().trim().optional(),
  authCode: z.string().trim().optional(),
});

const demoSchema = z.object({
  enabled: z.boolean(),
});

const llmSchema = z.object({
  provider: z.enum(['gemini']).default('gemini'),
  apiKey: z.string().trim().optional(),
  model: z.string().trim().min(1, 'Model name is required'),
});

export function createSettingsRouter(
  store: EncryptedStore,
  portfolioService: PortfolioService
): Router {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      const data = await store.read();
      res.json(buildMaskedSettings(data));
    } catch (err) {
      next(err);
    }
  });

  router.post('/accounts', async (req, res, next) => {
    try {
      const body = createAccountSchema.parse(req.body);
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      let createdAccount: StoredBrokerAccount | undefined;

      await store.update((current) => {
        ensureUniqueTag(current.brokerAccounts, body.broker, body.tag);

        if (body.broker === 'zerodha') {
          const apiKey = body.apiKey ?? '';
          const accessToken = body.accessToken ?? '';
          const apiSecret = body.apiSecret || undefined;

          if (!apiKey) {
            throw new HttpValidationError(400, 'Zerodha API Key is required.');
          }
          if (!accessToken && !apiSecret) {
            throw new HttpValidationError(
              400,
              'Provide your Zerodha API Secret (to log in via Kite) or a direct Access Token.'
            );
          }

          const account: ZerodhaAccount = {
            id,
            broker: 'zerodha',
            tag: body.tag,
            enabled: body.enabled ?? true,
            apiKey,
            apiSecret,
            accessToken,
            refreshToken: body.refreshToken || undefined,
            requestToken: body.requestToken || undefined,
            updatedAt: now,
          };
          createdAccount = account;

          return {
            ...current,
            brokerAccounts: [...current.brokerAccounts, account],
            portfolioCache: undefined,
          };
        }

        const accessToken = body.accessToken ?? '';
        const apiKey = body.apiKey || undefined;
        const apiSecret = body.apiSecret || undefined;

        if (!accessToken && !(apiKey && apiSecret)) {
          throw new HttpValidationError(
            400,
            'Provide your Upstox API Key & API Secret (to log in via Upstox) or a direct Access Token.'
          );
        }

        const account: UpstoxAccount = {
          id,
          broker: 'upstox',
          tag: body.tag,
          enabled: body.enabled ?? true,
          accessToken,
          apiKey,
          apiSecret,
          redirectUri: body.redirectUri || undefined,
          refreshToken: body.refreshToken || undefined,
          authCode: body.authCode || undefined,
          updatedAt: now,
        };
        createdAccount = account;

        return {
          ...current,
          brokerAccounts: [...current.brokerAccounts, account],
          portfolioCache: undefined,
        };
      });

      if (body.broker === 'zerodha' && body.requestToken) {
        await portfolioService.completeAccountLogin(id, { requestToken: body.requestToken });
      } else if (body.broker === 'upstox' && body.authCode) {
        await portfolioService.completeAccountLogin(id, {
          code: body.authCode,
          redirectUri: body.redirectUri,
        });
      }

      const fresh = await store.read();
      const freshAccount = fresh.brokerAccounts.find((a) => a.id === id) ?? createdAccount!;
      res.status(201).json({
        account: buildMaskedAccount(freshAccount),
        settings: buildMaskedSettings(fresh),
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0]?.message ?? 'Invalid input' });
        return;
      }
      if (err instanceof HttpValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.put('/accounts/:id', async (req, res, next) => {
    try {
      const accountId = req.params.id;
      const body = updateAccountSchema.parse(req.body);
      const now = new Date().toISOString();
      let updatedAccount: StoredBrokerAccount | undefined;

      await store.update((current) => {
        const existing = current.brokerAccounts.find((a) => a.id === accountId);
        if (!existing) {
          throw new HttpValidationError(404, 'Broker account not found.');
        }

        const nextTag = body.tag ?? existing.tag;
        ensureUniqueTag(current.brokerAccounts, existing.broker, nextTag, accountId);

        if (existing.broker === 'zerodha') {
          const apiKey = body.apiKey || existing.apiKey;
          const accessToken = body.accessToken || existing.accessToken;
          const apiSecret = body.apiSecret || existing.apiSecret;
          const refreshToken = body.refreshToken || existing.refreshToken;
          const requestToken = body.requestToken || existing.requestToken;

          if (!apiKey) {
            throw new HttpValidationError(400, 'Zerodha API Key is required.');
          }
          if (!accessToken && !apiSecret) {
            throw new HttpValidationError(
              400,
              'Provide your Zerodha API Secret (to log in via Kite) or a direct Access Token.'
            );
          }

          updatedAccount = {
            ...existing,
            tag: nextTag,
            enabled: body.enabled ?? existing.enabled,
            apiKey,
            apiSecret,
            accessToken,
            refreshToken,
            requestToken,
            updatedAt: now,
          };
        } else {
          const accessToken = body.accessToken || existing.accessToken;
          const apiKey = body.apiKey || existing.apiKey;
          const apiSecret = body.apiSecret || existing.apiSecret;
          const refreshToken = body.refreshToken || existing.refreshToken;
          const authCode = body.authCode || existing.authCode;
          const redirectUri =
            body.redirectUri !== undefined
              ? body.redirectUri || existing.redirectUri
              : existing.redirectUri;

          if (!accessToken && !(apiKey && apiSecret)) {
            throw new HttpValidationError(
              400,
              'Provide your Upstox API Key & API Secret (to log in via Upstox) or a direct Access Token.'
            );
          }

          updatedAccount = {
            ...existing,
            tag: nextTag,
            enabled: body.enabled ?? existing.enabled,
            accessToken,
            apiKey,
            apiSecret,
            redirectUri,
            refreshToken,
            authCode,
            updatedAt: now,
          };
        }

        return {
          ...current,
          brokerAccounts: current.brokerAccounts.map((a) =>
            a.id === accountId ? updatedAccount! : a
          ),
          portfolioCache: undefined,
        };
      });

      if (updatedAccount?.broker === 'zerodha' && body.requestToken) {
        await portfolioService.completeAccountLogin(accountId, {
          requestToken: body.requestToken,
        });
      } else if (updatedAccount?.broker === 'upstox' && body.authCode) {
        await portfolioService.completeAccountLogin(accountId, {
          code: body.authCode,
          redirectUri: body.redirectUri,
        });
      }

      const fresh = await store.read();
      const freshAccount = fresh.brokerAccounts.find((a) => a.id === accountId) ?? updatedAccount!;
      res.json({
        account: buildMaskedAccount(freshAccount),
        settings: buildMaskedSettings(fresh),
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0]?.message ?? 'Invalid input' });
        return;
      }
      if (err instanceof HttpValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.delete('/accounts/:id', async (req, res, next) => {
    try {
      const accountId = req.params.id;
      const data = await store.read();
      if (!data.brokerAccounts.some((a) => a.id === accountId)) {
        res.status(404).json({ error: 'Broker account not found.' });
        return;
      }

      const updated = await store.update((current) => ({
        ...current,
        brokerAccounts: current.brokerAccounts.filter((a) => a.id !== accountId),
        pendingOAuth:
          current.pendingOAuth?.accountId === accountId ? undefined : current.pendingOAuth,
        portfolioCache: undefined,
      }));
      res.json(buildMaskedSettings(updated));
    } catch (err) {
      next(err);
    }
  });

  router.get('/accounts/:id/login-url', async (req, res, next) => {
    try {
      const redirectUri =
        typeof req.query.redirectUri === 'string' ? req.query.redirectUri : undefined;
      const loginUrl = await portfolioService.getAccountLoginUrl(req.params.id, redirectUri);
      res.json({ loginUrl });
    } catch (err) {
      next(err);
    }
  });

  router.post('/accounts/:id/callback', async (req, res, next) => {
    try {
      const body = z
        .object({
          requestToken: z.string().trim().optional(),
          code: z.string().trim().optional(),
          redirectUri: z.string().trim().optional(),
        })
        .parse(req.body ?? {});

      if (!body.requestToken && !body.code) {
        res.status(400).json({ error: 'requestToken or authorization code is required' });
        return;
      }

      await portfolioService.completeAccountLogin(req.params.id, body);
      const fresh = await store.read();
      res.json(buildMaskedSettings(fresh));
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0]?.message ?? 'Invalid callback payload' });
        return;
      }
      next(err);
    }
  });

  router.post('/accounts/:id/refresh', async (req, res, next) => {
    try {
      const result = await portfolioService.refreshAccountToken(req.params.id);
      const fresh = await store.read();
      res.json({
        refreshedAt: result.refreshedAt,
        settings: buildMaskedSettings(fresh),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/brokers/zerodha/callback', async (req, res) => {
    const clientBase = process.env.CLIENT_ORIGIN?.trim() || '';
    const redirectTarget = (query: string) =>
      clientBase ? `${clientBase}/settings?${query}` : `/settings?${query}`;

    try {
      const status = typeof req.query.status === 'string' ? req.query.status : 'success';
      const requestToken =
        typeof req.query.request_token === 'string' ? req.query.request_token.trim() : '';
      const explicitAccountId =
        typeof req.query.accountId === 'string' ? req.query.accountId.trim() : undefined;

      if (status !== 'success' || !requestToken) {
        res.redirect(
          redirectTarget(
            `zerodha_error=${encodeURIComponent(
              'Zerodha login was cancelled or did not return a request_token.'
            )}`
          )
        );
        return;
      }

      const accountId = await portfolioService.resolveOAuthAccountId(
        'zerodha',
        explicitAccountId
      );
      await portfolioService.completeAccountLogin(accountId, { requestToken });
      res.redirect(redirectTarget('zerodha=connected'));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Zerodha login callback failed.';
      res.redirect(redirectTarget(`zerodha_error=${encodeURIComponent(message)}`));
    }
  });

  router.get('/brokers/upstox/callback', async (req, res) => {
    const clientBase = process.env.CLIENT_ORIGIN?.trim() || '';
    const redirectTarget = (query: string) =>
      clientBase ? `${clientBase}/settings?${query}` : `/settings?${query}`;

    try {
      const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
      const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
      const stateParam = typeof req.query.state === 'string' ? req.query.state : undefined;

      if (errorParam || !code) {
        res.redirect(
          redirectTarget(
            `upstox_error=${encodeURIComponent(
              errorParam || 'Upstox login was cancelled or did not return an authorization code.'
            )}`
          )
        );
        return;
      }

      const accountId = await portfolioService.resolveOAuthAccountId(
        'upstox',
        undefined,
        stateParam
      );
      await portfolioService.completeAccountLogin(accountId, { code });
      res.redirect(redirectTarget('upstox=connected'));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upstox login callback failed.';
      res.redirect(redirectTarget(`upstox_error=${encodeURIComponent(message)}`));
    }
  });

  // Fallback OAuth completion when frontend receives ?request_token=... or ?code=...
  router.post('/oauth/complete', async (req, res, next) => {
    try {
      const body = z
        .object({
          broker: z.enum(['zerodha', 'upstox']),
          accountId: z.string().trim().optional(),
          state: z.string().trim().optional(),
          requestToken: z.string().trim().optional(),
          code: z.string().trim().optional(),
          redirectUri: z.string().trim().optional(),
        })
        .parse(req.body ?? {});

      const targetId = await portfolioService.resolveOAuthAccountId(
        body.broker,
        body.accountId,
        body.state
      );
      const updated = await portfolioService.completeAccountLogin(targetId, {
        requestToken: body.requestToken,
        code: body.code,
        redirectUri: body.redirectUri,
      });
      const fresh = await store.read();
      res.json({
        account: buildMaskedAccount(updated),
        settings: buildMaskedSettings(fresh),
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0]?.message ?? 'Invalid OAuth callback payload' });
        return;
      }
      next(err);
    }
  });

  router.put('/brokers/demo', async (req, res, next) => {
    try {
      const body = demoSchema.parse(req.body);
      const updated = await store.update((current) => ({
        ...current,
        demo: {
          enabled: body.enabled,
          updatedAt: new Date().toISOString(),
        },
        portfolioCache: undefined,
      }));
      res.json(buildMaskedSettings(updated));
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0]?.message ?? 'Invalid input' });
        return;
      }
      next(err);
    }
  });

  router.put('/llm', async (req, res, next) => {
    try {
      const body = llmSchema.parse(req.body);
      const updated = await store.update((current) => {
        const apiKey = body.apiKey || current.llm?.apiKey || '';
        if (!apiKey) {
          throw new HttpValidationError(400, 'LLM API token is required.');
        }
        return {
          ...current,
          llm: {
            provider: body.provider,
            apiKey,
            model: body.model,
            updatedAt: new Date().toISOString(),
          },
        };
      });
      res.json(buildMaskedSettings(updated));
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0]?.message ?? 'Invalid input' });
        return;
      }
      if (err instanceof HttpValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.post('/llm/test', async (req, res, next) => {
    try {
      const data = await store.read();
      const body = z
        .object({
          provider: z.enum(['gemini']).optional(),
          apiKey: z.string().trim().optional(),
          model: z.string().trim().optional(),
        })
        .parse(req.body ?? {});

      const providerId = body.provider ?? data.llm?.provider ?? 'gemini';
      const apiKey = body.apiKey || data.llm?.apiKey;
      const model = body.model || data.llm?.model || 'gemini-2.5-flash';

      if (!apiKey) {
        res.status(400).json({ error: 'No LLM API token configured to test.' });
        return;
      }

      const provider = getLlmProvider(providerId);
      const result = await provider.testConnection(apiKey, model);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
