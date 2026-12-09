import { Router } from 'express';
import { PortfolioService } from '../services/portfolioService.js';

export function createPortfolioRouter(portfolioService: PortfolioService): Router {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      const snapshot = await portfolioService.getPortfolio();
      res.json(snapshot);
    } catch (err) {
      next(err);
    }
  });

  router.post('/sync', async (_req, res, next) => {
    try {
      const snapshot = await portfolioService.syncPortfolio();
      res.json(snapshot);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
