import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ChatSession } from '../src/types';
import {
  CHAT_STALE_THRESHOLD_MS,
  CHAT_STATE_STORAGE_KEY,
  isChatActivityStale,
  loadCachedChatState,
  resolveInitialChatSession,
  saveCachedChatState,
} from '../src/utils/chatSessionState';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function makeSession(id: string, updatedAtIso: string): ChatSession {
  return {
    id,
    title: `Chat ${id}`,
    createdAt: updatedAtIso,
    updatedAt: updatedAtIso,
    messages: [{ role: 'user', content: `Hello ${id}`, createdAt: updatedAtIso }],
  };
}

describe('chatSessionState', () => {
  it('round-trips cached state and rejects invalid payloads', () => {
    const storage = createMemoryStorage();
    assert.equal(loadCachedChatState(storage), null);

    saveCachedChatState({ mode: 'new', sessionId: null, updatedAt: 12345 }, storage);
    assert.deepEqual(loadCachedChatState(storage), {
      mode: 'new',
      sessionId: null,
      updatedAt: 12345,
    });

    storage.setItem(CHAT_STATE_STORAGE_KEY, '{"mode":"invalid"}');
    assert.equal(loadCachedChatState(storage), null);
  });

  it('stays on new chat when user explicitly selected new chat', () => {
    const now = Date.parse('2026-12-16T12:00:00.000Z');
    const recent = makeSession('s1', new Date(now - 5 * 60 * 1000).toISOString());

    const resolved = resolveInitialChatSession(
      [recent],
      { mode: 'new', sessionId: null, updatedAt: now - 60 * 1000 },
      now
    );

    assert.equal(resolved, null);
  });

  it('resumes recent session within 24 hours', () => {
    const now = Date.parse('2026-12-16T12:00:00.000Z');
    const s1 = makeSession('s1', new Date(now - 2 * 60 * 60 * 1000).toISOString());
    const s2 = makeSession('s2', new Date(now - 6 * 60 * 60 * 1000).toISOString());

    assert.equal(
      resolveInitialChatSession([s1, s2], null, now)?.id,
      's1'
    );
    assert.equal(
      resolveInitialChatSession(
        [s1, s2],
        { mode: 'session', sessionId: 's2', updatedAt: now - 10 * 60 * 1000 },
        now
      )?.id,
      's2'
    );
  });

  it('automatically switches to new chat once 24 hours have elapsed', () => {
    const now = Date.parse('2026-12-16T12:00:00.000Z');
    const oldSession = makeSession(
      'old',
      new Date(now - CHAT_STALE_THRESHOLD_MS).toISOString()
    );

    assert.equal(isChatActivityStale(now - CHAT_STALE_THRESHOLD_MS, now), true);
    assert.equal(isChatActivityStale(now - CHAT_STALE_THRESHOLD_MS + 1, now), false);

    assert.equal(resolveInitialChatSession([oldSession], null, now), null);
    assert.equal(
      resolveInitialChatSession(
        [oldSession],
        { mode: 'session', sessionId: 'old', updatedAt: now - CHAT_STALE_THRESHOLD_MS },
        now
      ),
      null
    );
  });
});
