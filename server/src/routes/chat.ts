import { Router } from 'express';
import { z } from 'zod';
import { getLlmProvider } from '../llm/registry.js';
import { buildPortfolioSystemPrompt } from '../llm/types.js';
import { PortfolioService, filterPortfolioByTags } from '../services/portfolioService.js';
import { EncryptedStore } from '../storage/encryptedStore.js';

const chatRequestSchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string(),
      })
    )
    .max(30)
    .default([]),
  selectedTags: z.array(z.string().trim()).optional(),
  privacyMode: z.boolean().optional().default(false),
  model: z.string().trim().min(1).optional(),
});

export function createChatRouter(
  store: EncryptedStore,
  portfolioService: PortfolioService
): Router {
  const router = Router();

  router.get('/status', async (_req, res, next) => {
    try {
      const data = await store.read();
      res.json({
        configured: Boolean(data.llm?.apiKey && data.llm?.model),
        provider: data.llm?.provider ?? 'gemini',
        model: data.llm?.model ?? 'gemini-2.5-flash',
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const { message, history, selectedTags, privacyMode, model } = chatRequestSchema.parse(
        req.body
      );
      const data = await store.read();

      if (!data.llm?.apiKey) {
        res.status(400).json({
          error: 'LLM API token is not configured. Please add your Gemini API token in Settings.',
        });
        return;
      }

      const fullPortfolio = await portfolioService.getPortfolio();
      const portfolio = filterPortfolioByTags(fullPortfolio, selectedTags);
      const systemPrompt = buildPortfolioSystemPrompt(portfolio, { privacyMode });
      const provider = getLlmProvider(data.llm.provider);
      const targetModel = model || data.llm.model;

      const result = await provider.generateReply({
        apiKey: data.llm.apiKey,
        model: targetModel,
        systemPrompt,
        history,
        userMessage: message,
      });

      res.json(result);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0]?.message ?? 'Invalid chat payload' });
        return;
      }
      next(err);
    }
  });

  return router;
}
