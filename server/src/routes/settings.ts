import { Router } from 'express';
import { z } from 'zod';
import { getLlmProvider, listLlmProviders } from '../llm/registry.js';
import { PortfolioService } from '../services/portfolioService.js';
import { EncryptedStore, maskSecret } from '../storage/encryptedStore.js';
import type { MaskedSettingsResponse, PersistedStoreData } from '../types/index.js';

export function buildMaskedSettings(data: PersistedStoreData): MaskedSettingsResponse {
  const zCreds = data.brokers.zerodha;
  const uCreds = data.brokers.upstox;
  const dCreds = data.brokers.demo;
  const llm = data.llm;

  return {
    brokers: {
      zerodha: {
        connected: Boolean(zCreds?.enabled && zCreds.accessToken),
        hasApiKey: Boolean(zCreds?.apiKey),
        hasApiSecret: Boolean(zCreds?.apiSecret),
        hasAccessToken: Boolean(zCreds?.accessToken),
        hasRefreshToken: Boolean(zCreds?.refreshToken),
        apiKeyMasked: maskSecret(zCreds?.apiKey),
        accessTokenMasked: maskSecret(zCreds?.accessToken),
        userId: zCreds?.userId,
        userName: zCreds?.userName,
        updatedAt: zCreds?.updatedAt,
        lastRefreshedAt: zCreds?.lastRefreshedAt,
      },
      upstox: {
        connected: Boolean(uCreds?.enabled && uCreds.accessToken),
        hasApiKey: Boolean(uCreds?.apiKey),
        hasApiSecret: Boolean(uCreds?.apiSecret),
        hasAccessToken: Boolean(uCreds?.accessToken),
        hasRefreshToken: Boolean(uCreds?.refreshToken),
        apiKeyMasked: maskSecret(uCreds?.apiKey),
        accessTokenMasked: maskSecret(uCreds?.accessToken),
        redirectUri: uCreds?.redirectUri,
        userId: uCreds?.userId,
        userName: uCreds?.userName,
        updatedAt: uCreds?.updatedAt,
        lastRefreshedAt: uCreds?.lastRefreshedAt,
      },
      demo: {
        connected: Boolean(dCreds?.enabled),
        updatedAt: dCreds?.updatedAt,
      },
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

const zerodhaSchema = z.object({
  apiKey: z.string().trim().optional(),
  apiSecret: z.string().trim().optional(),
  accessToken: z.string().trim().optional(),
  refreshToken: z.string().trim().optional(),
  requestToken: z.string().trim().optional(),
  enabled: z.boolean().optional(),
});

const upstoxSchema = z.object({
  accessToken: z.string().trim().optional(),
  apiKey: z.string().trim().optional(),
  apiSecret: z.string().trim().optional(),
  redirectUri: z.string().trim().optional(),
  refreshToken: z.string().trim().optional(),
  authCode: z.string().trim().optional(),
  enabled: z.boolean().optional(),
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

  router.put('/brokers/zerodha', async (req, res, next) => {
    try {
      const body = zerodhaSchema.parse(req.body);
      const now = new Date().toISOString();

      const updated = await store.update((current) => {
        const prev = current.brokers.zerodha;
        const apiKey = body.apiKey || prev?.apiKey || '';
        const accessToken = body.accessToken || prev?.accessToken || '';
        const apiSecret =
          body.apiSecret !== undefined ? body.apiSecret || prev?.apiSecret : prev?.apiSecret;
        const refreshToken =
          body.refreshToken !== undefined
            ? body.refreshToken || prev?.refreshToken
            : prev?.refreshToken;
        const requestToken =
          body.requestToken !== undefined
            ? body.requestToken || prev?.requestToken
            : prev?.requestToken;

        if (!apiKey) {
          throw new Error('Zerodha API Key is required.');
        }
        if (!accessToken && !apiSecret) {
          throw new Error(
            'Provide your Zerodha API Secret (to log in via Kite) or a direct Access Token.'
          );
        }

        return {
          ...current,
          brokers: {
            ...current.brokers,
            zerodha: {
              enabled: body.enabled ?? true,
              apiKey,
              apiSecret,
              accessToken,
              refreshToken,
              requestToken,
              userId: prev?.userId,
              userName: prev?.userName,
              updatedAt: now,
              lastRefreshedAt: prev?.lastRefreshedAt,
            },
          },
          portfolioCache: undefined,
        };
      });

      // If user supplied requestToken, exchange it via KiteConnect.generateSession() right away
      if (body.requestToken && updated.brokers.zerodha) {
        await portfolioService.completeZerodhaLogin(body.requestToken);
      }

      const fresh = await store.read();
      res.json(buildMaskedSettings(fresh));
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0]?.message ?? 'Invalid input' });
        return;
      }
      if (err instanceof Error && (err.message.includes('required') || err.message.includes('Provide your Zerodha'))) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.get('/brokers/zerodha/login-url', async (_req, res, next) => {
    try {
      const loginUrl = await portfolioService.getZerodhaLoginUrl();
      res.json({ loginUrl });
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

      await portfolioService.completeZerodhaLogin(requestToken);
      res.redirect(redirectTarget('zerodha=connected'));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Zerodha login callback failed.';
      res.redirect(redirectTarget(`zerodha_error=${encodeURIComponent(message)}`));
    }
  });

  router.post('/brokers/zerodha/callback', async (req, res, next) => {
    try {
      const { requestToken } = z
        .object({
          requestToken: z.string().trim().min(1, 'request_token is required'),
        })
        .parse(req.body);

      await portfolioService.completeZerodhaLogin(requestToken);
      const fresh = await store.read();
      res.json(buildMaskedSettings(fresh));
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0]?.message ?? 'Invalid request_token' });
        return;
      }
      next(err);
    }
  });

  router.put('/brokers/upstox', async (req, res, next) => {
    try {
      const body = upstoxSchema.parse(req.body);
      const now = new Date().toISOString();

      const updated = await store.update((current) => {
        const prev = current.brokers.upstox;
        const accessToken = body.accessToken || prev?.accessToken || '';
        const apiKey = body.apiKey !== undefined ? body.apiKey || prev?.apiKey : prev?.apiKey;
        const apiSecret = body.apiSecret !== undefined ? body.apiSecret || prev?.apiSecret : prev?.apiSecret;
        const refreshToken =
          body.refreshToken !== undefined ? body.refreshToken || prev?.refreshToken : prev?.refreshToken;
        const authCode = body.authCode !== undefined ? body.authCode || prev?.authCode : prev?.authCode;
        const redirectUri =
          body.redirectUri !== undefined ? body.redirectUri || prev?.redirectUri : prev?.redirectUri;

        if (!accessToken && !(apiKey && apiSecret)) {
          throw new Error(
            'Provide your Upstox API Key & API Secret (to log in via Upstox) or a direct Access Token.'
          );
        }

        return {
          ...current,
          brokers: {
            ...current.brokers,
            upstox: {
              enabled: body.enabled ?? true,
              accessToken,
              apiKey,
              apiSecret,
              redirectUri,
              refreshToken,
              authCode,
              userId: prev?.userId,
              userName: prev?.userName,
              updatedAt: now,
              lastRefreshedAt: prev?.lastRefreshedAt,
            },
          },
          portfolioCache: undefined,
        };
      });

      if (body.authCode && updated.brokers.upstox) {
        await portfolioService.completeUpstoxLogin(body.authCode, body.redirectUri);
      }

      const fresh = await store.read();
      res.json(buildMaskedSettings(fresh));
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0]?.message ?? 'Invalid input' });
        return;
      }
      if (err instanceof Error && err.message.includes('Provide your Upstox')) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.get('/brokers/upstox/login-url', async (req, res, next) => {
    try {
      const redirectUri =
        typeof req.query.redirectUri === 'string' ? req.query.redirectUri : undefined;
      const loginUrl = await portfolioService.getUpstoxLoginUrl(redirectUri);
      res.json({ loginUrl });
    } catch (err) {
      next(err);
    }
  });

  router.get('/brokers/upstox/callback', async (req, res) => {
    const clientBase = process.env.CLIENT_ORIGIN?.trim() || '';
    const redirectTarget = (query: string) =>
      clientBase ? `${clientBase}/settings?${query}` : `/settings?${query}`;

    try {
      const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
      const errorParam = typeof req.query.error === 'string' ? req.query.error : '';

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

      await portfolioService.completeUpstoxLogin(code);
      res.redirect(redirectTarget('upstox=connected'));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upstox login callback failed.';
      res.redirect(redirectTarget(`upstox_error=${encodeURIComponent(message)}`));
    }
  });

  router.post('/brokers/upstox/callback', async (req, res, next) => {
    try {
      const { code, redirectUri } = z
        .object({
          code: z.string().trim().min(1, 'Authorization code is required'),
          redirectUri: z.string().trim().optional(),
        })
        .parse(req.body);

      await portfolioService.completeUpstoxLogin(code, redirectUri);
      const fresh = await store.read();
      res.json(buildMaskedSettings(fresh));
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0]?.message ?? 'Invalid authorization code' });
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
        brokers: {
          ...current.brokers,
          demo: {
            enabled: body.enabled,
            updatedAt: new Date().toISOString(),
          },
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

  router.delete('/brokers/:broker', async (req, res, next) => {
    try {
      const broker = req.params.broker;
      if (broker !== 'zerodha' && broker !== 'upstox' && broker !== 'demo') {
        res.status(400).json({ error: `Unknown broker: ${broker}` });
        return;
      }
      const updated = await store.update((current) => {
        const nextBrokers = { ...current.brokers };
        delete nextBrokers[broker];
        return {
          ...current,
          brokers: nextBrokers,
          portfolioCache: undefined,
        };
      });
      res.json(buildMaskedSettings(updated));
    } catch (err) {
      next(err);
    }
  });

  router.post('/brokers/:broker/refresh', async (req, res, next) => {
    try {
      const broker = req.params.broker;
      if (broker !== 'zerodha' && broker !== 'upstox') {
        res.status(400).json({ error: `Token refresh not supported for ${broker}` });
        return;
      }
      const result = await portfolioService.refreshBrokerToken(broker);
      const fresh = await store.read();
      res.json({
        refreshedAt: result.refreshedAt,
        settings: buildMaskedSettings(fresh),
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/llm', async (req, res, next) => {
    try {
      const body = llmSchema.parse(req.body);
      const updated = await store.update((current) => {
        const apiKey = body.apiKey || current.llm?.apiKey || '';
        if (!apiKey) {
          throw new Error('LLM API token is required.');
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
      if (err instanceof Error && err.message.includes('required')) {
        res.status(400).json({ error: err.message });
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
