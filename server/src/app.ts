import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { BrokerApiError, BrokerTokenExpiredError } from './brokers/types.js';
import { createChatRouter } from './routes/chat.js';
import { createPortfolioRouter } from './routes/portfolio.js';
import { createSettingsRouter } from './routes/settings.js';
import { PortfolioService } from './services/portfolioService.js';
import { EncryptedStore } from './storage/encryptedStore.js';

export interface AppDependencies {
  store?: EncryptedStore;
  portfolioService?: PortfolioService;
}

export function createApp(deps: AppDependencies = {}) {
  const app = express();
  const store = deps.store ?? new EncryptedStore();
  const portfolioService = deps.portfolioService ?? new PortfolioService(store);

  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'pefi-api', timestamp: new Date().toISOString() });
  });

  app.use('/api/settings', createSettingsRouter(store, portfolioService));
  app.use('/api/portfolio', createPortfolioRouter(portfolioService));
  app.use('/api/chat', createChatRouter(store, portfolioService));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof BrokerTokenExpiredError) {
      res.status(401).json({ error: err.message, code: 'TOKEN_EXPIRED', broker: err.broker });
      return;
    }
    if (err instanceof BrokerApiError) {
      res.status(err.statusCode ?? 400).json({ error: err.message, broker: err.broker });
      return;
    }
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  return { app, store, portfolioService };
}
