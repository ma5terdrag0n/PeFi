import type { ChatSession } from '../types';
import type { StorageLike } from './tagSelection';

export const CHAT_STATE_STORAGE_KEY = 'pefi-ai-chat-state';
export const CHAT_STALE_THRESHOLD_MS = 24 * 60 * 60 * 1000;

export interface CachedChatState {
  mode: 'new' | 'session';
  sessionId: string | null;
  updatedAt: number;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Loads the persisted AI agent chat state from browser storage.
 */
export function loadCachedChatState(
  storage: StorageLike | null = getDefaultStorage()
): CachedChatState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CHAT_STATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const candidate = parsed as Partial<CachedChatState>;
    if (candidate.mode !== 'new' && candidate.mode !== 'session') return null;
    if (candidate.sessionId !== null && typeof candidate.sessionId !== 'string') return null;
    if (typeof candidate.updatedAt !== 'number' || !Number.isFinite(candidate.updatedAt)) {
      return null;
    }
    return {
      mode: candidate.mode,
      sessionId: candidate.sessionId,
      updatedAt: candidate.updatedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Persists the AI agent chat state to browser storage.
 */
export function saveCachedChatState(
  state: CachedChatState,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(CHAT_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage failures
  }
}

/**
 * Returns true once the given activity timestamp is at least 24 hours old.
 */
export function isChatActivityStale(updatedAtMs: number, now: number = Date.now()): boolean {
  if (!Number.isFinite(updatedAtMs)) return true;
  return now - updatedAtMs >= CHAT_STALE_THRESHOLD_MS;
}

/**
 * Picks which saved session (if any) to display when the AI agent loads.
 * Returns null when the user selected New chat or when activity is 24+ hours old.
 */
export function resolveInitialChatSession(
  sessions: ChatSession[],
  cachedState: CachedChatState | null,
  now: number = Date.now()
): ChatSession | null {
  if (sessions.length === 0) return null;

  if (cachedState?.mode === 'new') {
    return null;
  }

  if (cachedState?.mode === 'session') {
    if (isChatActivityStale(cachedState.updatedAt, now) || !cachedState.sessionId) {
      return null;
    }
    return sessions.find((s) => s.id === cachedState.sessionId) ?? null;
  }

  const latest = sessions[0];
  const latestUpdatedAt = Date.parse(latest.updatedAt);
  return isChatActivityStale(latestUpdatedAt, now) ? null : latest;
}
