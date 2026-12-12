import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getLlmProvider } from '../llm/registry.js';
import { buildPortfolioSystemPrompt } from '../llm/types.js';
import { PortfolioService, filterPortfolioByTags } from '../services/portfolioService.js';
import { EncryptedStore } from '../storage/encryptedStore.js';
import type { ChatMessage, ChatSession } from '../types/index.js';

const MAX_STORED_SESSIONS = 50;
const MAX_MESSAGES_PER_SESSION = 200;

const chatRequestSchema = z.object({
  sessionId: z.string().trim().min(1).max(128).optional(),
  message: z.string().trim().min(1, 'Message cannot be empty'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string(),
        createdAt: z.string().optional(),
      })
    )
    .max(30)
    .default([]),
  selectedTags: z.array(z.string().trim()).optional(),
  privacyMode: z.boolean().optional().default(false),
  model: z.string().trim().min(1).optional(),
});

function buildSessionTitle(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return 'Portfolio chat';
  return normalized.length <= 60 ? normalized : `${normalized.slice(0, 57).trimEnd()}...`;
}

function sortSessionsByUpdatedAt(sessions: ChatSession[]): ChatSession[] {
  return [...sessions].sort(
    (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
  );
}

function upsertChatSession(
  existingSessions: ChatSession[],
  params: {
    sessionId?: string;
    message: string;
    reply: string;
    history: ChatMessage[];
    model: string;
    privacyMode: boolean;
    selectedTags?: string[];
  }
): { session: ChatSession; sessions: ChatSession[] } {
  const now = new Date().toISOString();
  const userMsg: ChatMessage = { role: 'user', content: params.message, createdAt: now };
  const assistantMsg: ChatMessage = { role: 'assistant', content: params.reply, createdAt: now };

  const existingIndex = params.sessionId
    ? existingSessions.findIndex((s) => s.id === params.sessionId)
    : -1;

  let savedSession: ChatSession;
  let nextSessions: ChatSession[];

  if (existingIndex >= 0) {
    const current = existingSessions[existingIndex];
    savedSession = {
      ...current,
      updatedAt: now,
      model: params.model,
      privacyMode: params.privacyMode,
      selectedTags: params.selectedTags,
      messages: [...current.messages, userMsg, assistantMsg].slice(-MAX_MESSAGES_PER_SESSION),
    };
    nextSessions = [savedSession, ...existingSessions.filter((_, idx) => idx !== existingIndex)];
  } else {
    const firstUserMessage = params.history.find((m) => m.role === 'user')?.content || params.message;
    savedSession = {
      id: params.sessionId || crypto.randomUUID(),
      title: buildSessionTitle(firstUserMessage),
      createdAt: now,
      updatedAt: now,
      model: params.model,
      privacyMode: params.privacyMode,
      selectedTags: params.selectedTags,
      messages: [...params.history, userMsg, assistantMsg].slice(-MAX_MESSAGES_PER_SESSION),
    };
    nextSessions = [savedSession, ...existingSessions];
  }

  return {
    session: savedSession,
    sessions: sortSessionsByUpdatedAt(nextSessions).slice(0, MAX_STORED_SESSIONS),
  };
}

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

  router.get('/sessions', async (_req, res, next) => {
    try {
      const data = await store.read();
      res.json({
        sessions: sortSessionsByUpdatedAt(data.chatSessions ?? []),
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/sessions/:sessionId', async (req, res, next) => {
    try {
      const { sessionId } = req.params;
      const updated = await store.update((current) => ({
        ...current,
        chatSessions: sortSessionsByUpdatedAt(
          (current.chatSessions ?? []).filter((s) => s.id !== sessionId)
        ),
      }));
      res.json({ sessions: updated.chatSessions ?? [] });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/sessions', async (_req, res, next) => {
    try {
      await store.update((current) => ({
        ...current,
        chatSessions: [],
      }));
      res.json({ sessions: [] });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const { sessionId, message, history, selectedTags, privacyMode, model } =
        chatRequestSchema.parse(req.body);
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

      let savedSession: ChatSession | undefined;
      await store.update((current) => {
        const upserted = upsertChatSession(current.chatSessions ?? [], {
          sessionId,
          message,
          reply: result.reply,
          history,
          model: result.model,
          privacyMode,
          selectedTags,
        });
        savedSession = upserted.session;
        return {
          ...current,
          chatSessions: upserted.sessions,
        };
      });

      res.json({
        ...result,
        sessionId: savedSession?.id,
        session: savedSession,
      });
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
