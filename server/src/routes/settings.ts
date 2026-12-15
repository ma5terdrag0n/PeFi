import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { normalizeTotpSecret } from '../brokers/totp.js';
import { BrokerTokenExpiredError } from '../brokers/types.js';
import { getLlmProvider, listLlmProviders } from '../llm/registry.js';
import { PortfolioService } from '../services/portfolioService.js';
import { EncryptedStore, maskSecret } from '../storage/encryptedStore.js';
import type {
  ConnectableBrokerId,
  IndmoneyAccount,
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
    hasApiSecret: acct.broker === 'indmoney' ? false : Boolean(acct.apiSecret),
    hasAccessToken: Boolean(acct.accessToken),
    hasRefreshToken: acct.broker === 'indmoney' ? false : Boolean(acct.refreshToken),
    hasTotpSecret: Boolean(acct.totpSecret),
    hasPin: acct.broker === 'upstox' || acct.broker === 'indmoney' ? Boolean(acct.pin) : false,
    hasPassword: acct.broker === 'zerodha' ? Boolean(acct.password) : false,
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
    const label =
      broker === 'zerodha' ? 'Zerodha' : broker === 'upstox' ? 'Upstox' : 'INDmoney';
    throw new HttpValidationError(
      409,
      `Tag "${tag.trim()}" already exists for ${label}. Tags must be unique per broker.`
    );
  }
}

function resolveUpstoxCredentials(params: {
  apiKey?: string;
  apiSecret?: string;
  accessToken?: string;
  totpSecret?: string;
  pin?: string;
  removeTotpSecret?: boolean;
}): {
  apiKey?: string;
  apiSecret?: string;
  accessToken: string;
  totpSecret?: string;
  pin?: string;
} {
  const removeTotp = params.removeTotpSecret === true;
  const totpSecret = removeTotp
    ? undefined
    : params.totpSecret
      ? normalizeTotpSecret(params.totpSecret)
      : undefined;
  const pin = removeTotp ? undefined : params.pin;

  if (totpSecret && !pin) {
    throw new HttpValidationError(
      400,
      'Upstox 6-digit Login PIN is required when TOTP Secret is provided.'
    );
  }
  if (pin && !totpSecret) {
    throw new HttpValidationError(
      400,
      'Upstox TOTP Secret is required when Login PIN is provided.'
    );
  }
  if (pin && !/^\d{6}$/.test(pin)) {
    throw new HttpValidationError(400, 'Upstox Login PIN must be exactly 6 digits.');
  }
  if (totpSecret && !params.apiKey) {
    throw new HttpValidationError(400, 'Upstox API Key is required for TOTP login.');
  }

  const accessToken = params.accessToken ?? '';
  const hasOAuth = Boolean(params.apiKey && params.apiSecret);
  const hasTotp = Boolean(params.apiKey && totpSecret && pin);

  if (!accessToken && !hasOAuth && !hasTotp) {
    throw new HttpValidationError(
      400,
      'Provide your Upstox API Key & API Secret (OAuth), API Key + TOTP Secret + PIN (automated TOTP login), or a direct Access Token.'
    );
  }

  return {
    apiKey: params.apiKey,
    apiSecret: params.apiSecret,
    accessToken,
    totpSecret,
    pin,
  };
}

function resolveZerodhaCredentials(params: {
  apiKey?: string;
  apiSecret?: string;
  accessToken?: string;
  userId?: string;
  password?: string;
  totpSecret?: string;
  removeTotpSecret?: boolean;
}): {
  apiKey: string;
  apiSecret?: string;
  accessToken: string;
  userId?: string;
  password?: string;
  totpSecret?: string;
} {
  const apiKey = params.apiKey?.trim() ?? '';
  if (!apiKey) {
    throw new HttpValidationError(400, 'Zerodha API Key is required.');
  }

  const removeTotp = params.removeTotpSecret === true;
  const totpSecret = removeTotp
    ? undefined
    : params.totpSecret
      ? normalizeTotpSecret(params.totpSecret, 'zerodha')
      : undefined;
  const password = removeTotp ? undefined : params.password;
  const userId = params.userId?.trim() || undefined;

  if (totpSecret && !password) {
    throw new HttpValidationError(
      400,
      'Zerodha Password is required when TOTP Secret is provided.'
    );
  }
  if (password && !totpSecret) {
    throw new HttpValidationError(
      400,
      'Zerodha TOTP Secret is required when Password is provided.'
    );
  }
  if (totpSecret && !userId) {
    throw new HttpValidationError(
      400,
      'Zerodha User ID is required when TOTP Secret is provided.'
    );
  }
  if ((totpSecret || password) && !params.apiSecret) {
    throw new HttpValidationError(
      400,
      'Zerodha API Secret is required for TOTP login.'
    );
  }

  const accessToken = params.accessToken ?? '';
  if (!accessToken && !params.apiSecret) {
    throw new HttpValidationError(
      400,
      'Provide your Zerodha API Secret (to log in via Kite) or a direct Access Token.'
    );
  }

  return {
    apiKey,
    apiSecret: params.apiSecret,
    accessToken,
    userId,
    password,
    totpSecret,
  };
}

function resolveIndmoneyCredentials(params: {
  apiKey?: string;
  accessToken?: string;
  totpSecret?: string;
  pin?: string;
  removeTotpSecret?: boolean;
}): {
  apiKey?: string;
  accessToken: string;
  totpSecret?: string;
  pin?: string;
} {
  const removeTotp = params.removeTotpSecret === true;
  const apiKey = params.apiKey?.trim() || undefined;
  const totpSecret = removeTotp
    ? undefined
    : params.totpSecret
      ? normalizeTotpSecret(params.totpSecret, 'indmoney')
      : undefined;
  const pin = removeTotp ? undefined : params.pin?.trim() || undefined;

  if (totpSecret && !pin) {
    throw new HttpValidationError(
      400,
      'INDmoney MPIN is required when TOTP Secret is provided.'
    );
  }
  if (pin && !totpSecret) {
    throw new HttpValidationError(
      400,
      'INDmoney TOTP Secret is required when MPIN is provided.'
    );
  }
  if (totpSecret && !apiKey) {
    throw new HttpValidationError(
      400,
      'INDmoney Client ID (x-api-key) is required for TOTP login.'
    );
  }

  const accessToken = params.accessToken?.trim() ?? '';
  const hasTotp = Boolean(apiKey && totpSecret && pin);

  if (!accessToken && !hasTotp) {
    throw new HttpValidationError(
      400,
      'Provide your INDmoney Client ID + MPIN + TOTP Secret (automated TOTP login), or a direct Access Token.'
    );
  }

  return {
    apiKey: removeTotp ? undefined : apiKey,
    accessToken,
    totpSecret,
    pin,
  };
}

const createAccountSchema = z.object({
  broker: z.enum(['zerodha', 'upstox', 'indmoney']),
  tag: z.string().trim().min(1, 'Account tag is required').max(40, 'Tag must be 40 characters or fewer'),
  enabled: z.boolean().optional(),
  apiKey: z.string().trim().optional(),
  apiSecret: z.string().trim().optional(),
  accessToken: z.string().trim().optional(),
  refreshToken: z.string().trim().optional(),
  requestToken: z.string().trim().optional(),
  redirectUri: z.string().trim().optional(),
  authCode: z.string().trim().optional(),
  totpSecret: z.string().trim().optional(),
  pin: z.string().trim().optional(),
  userId: z.string().trim().optional(),
  password: z.string().optional(),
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
  totpSecret: z.string().trim().optional(),
  pin: z.string().trim().optional(),
  userId: z.string().trim().optional(),
  password: z.string().optional(),
  removeTotpSecret: z.boolean().optional(),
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

      if (body.broker === 'upstox') {
        const creds = resolveUpstoxCredentials({
          apiKey: body.apiKey || undefined,
          apiSecret: body.apiSecret || undefined,
          accessToken: body.accessToken ?? '',
          totpSecret: body.totpSecret || undefined,
          pin: body.pin || undefined,
        });

        const snapshot = await store.read();
        ensureUniqueTag(snapshot.brokerAccounts, 'upstox', body.tag);

        let account: UpstoxAccount = {
          id,
          broker: 'upstox',
          tag: body.tag,
          enabled: body.enabled ?? true,
          accessToken: creds.accessToken,
          apiKey: creds.apiKey,
          apiSecret: creds.apiSecret,
          redirectUri: body.redirectUri || undefined,
          totpSecret: creds.totpSecret,
          pin: creds.pin,
          refreshToken: body.refreshToken || undefined,
          authCode: body.authCode || undefined,
          updatedAt: now,
        };

        if (creds.totpSecret && creds.pin && creds.apiKey && !creds.accessToken) {
          account = await portfolioService.loginUpstoxWithTotp(account);
          account.enabled = body.enabled ?? true;
        }

        await store.update((current) => {
          ensureUniqueTag(current.brokerAccounts, 'upstox', body.tag);
          createdAccount = account;
          return {
            ...current,
            brokerAccounts: [...current.brokerAccounts, account],
            portfolioCache: undefined,
          };
        });

        if (body.authCode && !creds.totpSecret) {
          await portfolioService.completeAccountLogin(id, {
            code: body.authCode,
            redirectUri: body.redirectUri,
          });
        }
      } else if (body.broker === 'indmoney') {
        const creds = resolveIndmoneyCredentials({
          apiKey: body.apiKey || undefined,
          accessToken: body.accessToken ?? '',
          totpSecret: body.totpSecret || undefined,
          pin: body.pin || undefined,
        });

        const snapshot = await store.read();
        ensureUniqueTag(snapshot.brokerAccounts, 'indmoney', body.tag);

        let account: IndmoneyAccount = {
          id,
          broker: 'indmoney',
          tag: body.tag,
          enabled: body.enabled ?? true,
          accessToken: creds.accessToken,
          apiKey: creds.apiKey,
          totpSecret: creds.totpSecret,
          pin: creds.pin,
          updatedAt: now,
        };

        if (creds.totpSecret && creds.pin && creds.apiKey && !creds.accessToken) {
          account = await portfolioService.loginIndmoneyWithTotp(account);
          account.enabled = body.enabled ?? true;
        }

        await store.update((current) => {
          ensureUniqueTag(current.brokerAccounts, 'indmoney', body.tag);
          createdAccount = account;
          return {
            ...current,
            brokerAccounts: [...current.brokerAccounts, account],
            portfolioCache: undefined,
          };
        });
      } else {
        const creds = resolveZerodhaCredentials({
          apiKey: body.apiKey,
          apiSecret: body.apiSecret || undefined,
          accessToken: body.accessToken ?? '',
          userId: body.userId || undefined,
          password: body.password || undefined,
          totpSecret: body.totpSecret || undefined,
        });

        const snapshot = await store.read();
        ensureUniqueTag(snapshot.brokerAccounts, 'zerodha', body.tag);

        let account: ZerodhaAccount = {
          id,
          broker: 'zerodha',
          tag: body.tag,
          enabled: body.enabled ?? true,
          apiKey: creds.apiKey,
          apiSecret: creds.apiSecret,
          accessToken: creds.accessToken,
          userId: creds.userId,
          password: creds.password,
          totpSecret: creds.totpSecret,
          refreshToken: body.refreshToken || undefined,
          requestToken: body.requestToken || undefined,
          updatedAt: now,
        };

        if (
          creds.totpSecret &&
          creds.password &&
          creds.userId &&
          creds.apiSecret &&
          !creds.accessToken
        ) {
          account = await portfolioService.loginZerodhaWithTotp(account);
          account.enabled = body.enabled ?? true;
        }

        await store.update((current) => {
          ensureUniqueTag(current.brokerAccounts, 'zerodha', body.tag);
          createdAccount = account;

          return {
            ...current,
            brokerAccounts: [...current.brokerAccounts, account],
            portfolioCache: undefined,
          };
        });

        if (body.requestToken && !creds.totpSecret) {
          await portfolioService.completeAccountLogin(id, { requestToken: body.requestToken });
        }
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

      const snapshot = await store.read();
      const existing = snapshot.brokerAccounts.find((a) => a.id === accountId);
      if (!existing) {
        throw new HttpValidationError(404, 'Broker account not found.');
      }

      const nextTag = body.tag ?? existing.tag;
      ensureUniqueTag(snapshot.brokerAccounts, existing.broker, nextTag, accountId);

      if (existing.broker === 'zerodha') {
        const removeTotp = body.removeTotpSecret === true;
        const refreshToken = body.refreshToken || existing.refreshToken;
        const requestToken = body.requestToken || existing.requestToken;

        const creds = resolveZerodhaCredentials({
          apiKey: body.apiKey || existing.apiKey,
          apiSecret: body.apiSecret || existing.apiSecret,
          accessToken: body.accessToken || existing.accessToken,
          userId: body.userId || existing.userId,
          password: body.password || existing.password,
          totpSecret: body.totpSecret || existing.totpSecret,
          removeTotpSecret: removeTotp,
        });

        let candidate: ZerodhaAccount = {
          ...existing,
          tag: nextTag,
          enabled: body.enabled ?? existing.enabled,
          apiKey: creds.apiKey,
          apiSecret: creds.apiSecret,
          accessToken: creds.accessToken,
          userId: creds.userId,
          password: creds.password,
          totpSecret: creds.totpSecret,
          refreshToken,
          requestToken,
          updatedAt: now,
          ...(body.accessToken
            ? { lastLoginError: undefined, lastLoginErrorAt: undefined }
            : {}),
        };

        const userIdChanged = Boolean(body.userId && body.userId !== existing.userId);
        const totpInputsChanged =
          !removeTotp &&
          Boolean(
            body.totpSecret ||
              body.password ||
              (userIdChanged && creds.totpSecret && creds.password)
          );
        const shouldTotpLogin =
          !removeTotp &&
          !body.accessToken &&
          Boolean(
            creds.apiKey &&
              creds.apiSecret &&
              creds.userId &&
              creds.password &&
              creds.totpSecret
          ) &&
          (!creds.accessToken || totpInputsChanged);

        if (shouldTotpLogin) {
          try {
            candidate = await portfolioService.loginZerodhaWithTotp(candidate);
            candidate.enabled = body.enabled ?? existing.enabled;
            candidate.lastLoginError = undefined;
            candidate.lastLoginErrorAt = undefined;
          } catch (loginErr) {
            const msg =
              loginErr instanceof Error ? loginErr.message : 'Zerodha TOTP login failed.';
            await portfolioService.recordAccountLoginFailure(accountId, msg);
            throw loginErr;
          }
        }

        updatedAccount = candidate;
      } else if (existing.broker === 'indmoney') {
        const removeTotp = body.removeTotpSecret === true;
        const creds = resolveIndmoneyCredentials({
          apiKey: body.apiKey || existing.apiKey,
          accessToken: body.accessToken || existing.accessToken,
          totpSecret: body.totpSecret || existing.totpSecret,
          pin: body.pin || existing.pin,
          removeTotpSecret: removeTotp,
        });

        let candidate: IndmoneyAccount = {
          ...existing,
          tag: nextTag,
          enabled: body.enabled ?? existing.enabled,
          accessToken: creds.accessToken,
          apiKey: creds.apiKey,
          totpSecret: creds.totpSecret,
          pin: creds.pin,
          updatedAt: now,
          ...(body.accessToken
            ? { lastLoginError: undefined, lastLoginErrorAt: undefined }
            : {}),
        };

        const totpInputsChanged =
          !removeTotp &&
          Boolean(body.totpSecret || body.pin || (body.apiKey && creds.totpSecret && creds.pin));
        const shouldTotpLogin =
          !removeTotp &&
          !body.accessToken &&
          Boolean(creds.apiKey && creds.totpSecret && creds.pin) &&
          (!creds.accessToken || totpInputsChanged);

        if (shouldTotpLogin) {
          try {
            candidate = await portfolioService.loginIndmoneyWithTotp(candidate);
            candidate.enabled = body.enabled ?? existing.enabled;
            candidate.lastLoginError = undefined;
            candidate.lastLoginErrorAt = undefined;
          } catch (loginErr) {
            const msg =
              loginErr instanceof Error ? loginErr.message : 'INDmoney TOTP login failed.';
            await portfolioService.recordAccountLoginFailure(accountId, msg);
            throw loginErr;
          }
        }

        updatedAccount = candidate;
      } else {
        const removeTotp = body.removeTotpSecret === true;
        const refreshToken = body.refreshToken || existing.refreshToken;
        const authCode = body.authCode || existing.authCode;
        const redirectUri =
          body.redirectUri !== undefined
            ? body.redirectUri || existing.redirectUri
            : existing.redirectUri;

        const creds = resolveUpstoxCredentials({
          apiKey: body.apiKey || existing.apiKey,
          apiSecret: body.apiSecret || existing.apiSecret,
          accessToken: body.accessToken || existing.accessToken,
          totpSecret: body.totpSecret || existing.totpSecret,
          pin: body.pin || existing.pin,
          removeTotpSecret: removeTotp,
        });

        let candidate: UpstoxAccount = {
          ...existing,
          tag: nextTag,
          enabled: body.enabled ?? existing.enabled,
          accessToken: creds.accessToken,
          apiKey: creds.apiKey,
          apiSecret: creds.apiSecret,
          redirectUri,
          totpSecret: creds.totpSecret,
          pin: creds.pin,
          refreshToken,
          authCode,
          updatedAt: now,
          ...(body.accessToken
            ? { lastLoginError: undefined, lastLoginErrorAt: undefined }
            : {}),
        };

        const totpInputsChanged =
          !removeTotp &&
          Boolean(body.totpSecret || body.pin || (body.apiKey && creds.totpSecret && creds.pin));
        const shouldTotpLogin =
          !removeTotp &&
          !body.accessToken &&
          Boolean(creds.apiKey && creds.totpSecret && creds.pin) &&
          (!creds.accessToken || totpInputsChanged);

        if (shouldTotpLogin) {
          try {
            candidate = await portfolioService.loginUpstoxWithTotp(candidate);
            candidate.enabled = body.enabled ?? existing.enabled;
            candidate.lastLoginError = undefined;
            candidate.lastLoginErrorAt = undefined;
          } catch (loginErr) {
            const msg = loginErr instanceof Error ? loginErr.message : 'Upstox TOTP login failed.';
            await portfolioService.recordAccountLoginFailure(accountId, msg);
            throw loginErr;
          }
        }

        updatedAccount = candidate;
      }

      await store.update((current) => {
        ensureUniqueTag(current.brokerAccounts, existing.broker, nextTag, accountId);
        return {
          ...current,
          brokerAccounts: current.brokerAccounts.map((a) =>
            a.id === accountId ? updatedAccount! : a
          ),
          portfolioCache: undefined,
        };
      });

      if (
        updatedAccount.broker === 'zerodha' &&
        body.requestToken &&
        !(updatedAccount.totpSecret && updatedAccount.password && updatedAccount.userId)
      ) {
        try {
          await portfolioService.completeAccountLogin(accountId, {
            requestToken: body.requestToken,
          });
        } catch (loginErr) {
          const msg = loginErr instanceof Error ? loginErr.message : 'Zerodha login failed.';
          await portfolioService.recordAccountLoginFailure(
            accountId,
            msg,
            loginErr instanceof BrokerTokenExpiredError
          );
          throw loginErr;
        }
      } else if (
        updatedAccount.broker === 'upstox' &&
        body.authCode &&
        !(updatedAccount.totpSecret && updatedAccount.pin)
      ) {
        try {
          await portfolioService.completeAccountLogin(accountId, {
            code: body.authCode,
            redirectUri: body.redirectUri,
          });
        } catch (loginErr) {
          const msg = loginErr instanceof Error ? loginErr.message : 'Upstox login failed.';
          await portfolioService.recordAccountLoginFailure(
            accountId,
            msg,
            loginErr instanceof BrokerTokenExpiredError
          );
          throw loginErr;
        }
      }

      const fresh = await store.read();
      const freshAccount = fresh.brokerAccounts.find((a) => a.id === accountId) ?? updatedAccount;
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

      const updated = await store.update((current) => {
        const nextHoldingsCache = current.accountHoldingsCache
          ? { ...current.accountHoldingsCache }
          : undefined;
        if (nextHoldingsCache) {
          delete nextHoldingsCache[accountId];
        }
        return {
          ...current,
          brokerAccounts: current.brokerAccounts.filter((a) => a.id !== accountId),
          pendingOAuth:
            current.pendingOAuth?.accountId === accountId ? undefined : current.pendingOAuth,
          accountHoldingsCache: nextHoldingsCache,
          portfolioCache: undefined,
        };
      });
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

      try {
        await portfolioService.completeAccountLogin(req.params.id, body);
      } catch (loginErr) {
        const msg = loginErr instanceof Error ? loginErr.message : 'Broker login callback failed.';
        await portfolioService.recordAccountLoginFailure(
          req.params.id,
          msg,
          loginErr instanceof BrokerTokenExpiredError
        );
        throw loginErr;
      }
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
      const msg = err instanceof Error ? err.message : 'Broker token refresh failed.';
      await portfolioService
        .recordAccountLoginFailure(req.params.id, msg, err instanceof BrokerTokenExpiredError)
        .catch(() => {});
      next(err);
    }
  });

  router.get('/brokers/zerodha/callback', async (req, res) => {
    const clientBase = process.env.CLIENT_ORIGIN?.trim() || '';
    const redirectTarget = (query: string) =>
      clientBase ? `${clientBase}/settings?${query}` : `/settings?${query}`;
    const explicitAccountId =
      typeof req.query.accountId === 'string' ? req.query.accountId.trim() : undefined;
    let resolvedAccountId: string | undefined;

    try {
      const status = typeof req.query.status === 'string' ? req.query.status : 'success';
      const requestToken =
        typeof req.query.request_token === 'string' ? req.query.request_token.trim() : '';

      if (status !== 'success' || !requestToken) {
        const msg = 'Zerodha login was cancelled or did not return a request_token.';
        const targetId = await portfolioService
          .resolveOAuthAccountId('zerodha', explicitAccountId)
          .catch(() => undefined);
        if (targetId) {
          await portfolioService.recordAccountLoginFailure(targetId, msg).catch(() => {});
        }
        res.redirect(redirectTarget(`zerodha_error=${encodeURIComponent(msg)}`));
        return;
      }

      resolvedAccountId = await portfolioService.resolveOAuthAccountId(
        'zerodha',
        explicitAccountId
      );
      await portfolioService.completeAccountLogin(resolvedAccountId, { requestToken });
      res.redirect(redirectTarget('zerodha=connected'));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Zerodha login callback failed.';
      if (resolvedAccountId) {
        await portfolioService
          .recordAccountLoginFailure(
            resolvedAccountId,
            message,
            err instanceof BrokerTokenExpiredError
          )
          .catch(() => {});
      }
      res.redirect(redirectTarget(`zerodha_error=${encodeURIComponent(message)}`));
    }
  });

  router.get('/brokers/upstox/callback', async (req, res) => {
    const clientBase = process.env.CLIENT_ORIGIN?.trim() || '';
    const redirectTarget = (query: string) =>
      clientBase ? `${clientBase}/settings?${query}` : `/settings?${query}`;
    const stateParam = typeof req.query.state === 'string' ? req.query.state : undefined;
    let resolvedAccountId: string | undefined;

    try {
      const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
      const errorParam = typeof req.query.error === 'string' ? req.query.error : '';

      if (errorParam || !code) {
        const msg =
          errorParam || 'Upstox login was cancelled or did not return an authorization code.';
        const targetId = await portfolioService
          .resolveOAuthAccountId('upstox', undefined, stateParam)
          .catch(() => undefined);
        if (targetId) {
          await portfolioService.recordAccountLoginFailure(targetId, msg).catch(() => {});
        }
        res.redirect(redirectTarget(`upstox_error=${encodeURIComponent(msg)}`));
        return;
      }

      resolvedAccountId = await portfolioService.resolveOAuthAccountId(
        'upstox',
        undefined,
        stateParam
      );
      await portfolioService.completeAccountLogin(resolvedAccountId, { code });
      res.redirect(redirectTarget('upstox=connected'));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upstox login callback failed.';
      if (resolvedAccountId) {
        await portfolioService
          .recordAccountLoginFailure(
            resolvedAccountId,
            message,
            err instanceof BrokerTokenExpiredError
          )
          .catch(() => {});
      }
      res.redirect(redirectTarget(`upstox_error=${encodeURIComponent(message)}`));
    }
  });

  // Fallback OAuth completion when frontend receives ?request_token=... or ?code=...
  router.post('/oauth/complete', async (req, res, next) => {
    let targetId: string | undefined;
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

      targetId = await portfolioService.resolveOAuthAccountId(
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
      if (targetId) {
        const msg = err instanceof Error ? err.message : 'OAuth login failed.';
        await portfolioService
          .recordAccountLoginFailure(targetId, msg, err instanceof BrokerTokenExpiredError)
          .catch(() => {});
      }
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
