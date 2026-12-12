import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  loadCachedSelectedTags,
  resolveSelectedTags,
  saveCachedSelectedTags,
  SELECTED_TAGS_STORAGE_KEY,
  type StorageLike,
} from '../src/utils/tagSelection.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('tagSelection caching', () => {
  it('returns null when nothing is cached or JSON is invalid', () => {
    assert.equal(loadCachedSelectedTags(createMemoryStorage()), null);
    assert.equal(
      loadCachedSelectedTags(createMemoryStorage({ [SELECTED_TAGS_STORAGE_KEY]: 'not-json' })),
      null
    );
    assert.equal(
      loadCachedSelectedTags(createMemoryStorage({ [SELECTED_TAGS_STORAGE_KEY]: '{"a":1}' })),
      null
    );
  });

  it('saves and loads cached string tags while filtering invalid entries', () => {
    const storage = createMemoryStorage();
    saveCachedSelectedTags(['Personal'], storage);
    assert.deepEqual(loadCachedSelectedTags(storage), ['Personal']);

    const mixed = createMemoryStorage({
      [SELECTED_TAGS_STORAGE_KEY]: JSON.stringify(['Personal', 42, null, 'Dad']),
    });
    assert.deepEqual(loadCachedSelectedTags(mixed), ['Personal', 'Dad']);
  });

  it('handles storage read/write exceptions gracefully', () => {
    const throwingStorage: StorageLike = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('quota exceeded');
      },
    };
    assert.equal(loadCachedSelectedTags(throwingStorage), null);
    assert.doesNotThrow(() => saveCachedSelectedTags(['Personal'], throwingStorage));
  });
});

describe('resolveSelectedTags', () => {
  it('preserves a single cached tag when returning from another page', () => {
    const result = resolveSelectedTags(['Personal', 'Dad', 'Mom'], ['Personal']);
    assert.deepEqual(result, ['Personal']);
  });

  it('keeps cached selection even when a new tag is added in settings', () => {
    const result = resolveSelectedTags(['Personal', 'Dad', 'Mom'], ['Dad']);
    assert.deepEqual(result, ['Dad']);
  });

  it('falls back to all available tags when cached tags no longer exist', () => {
    const result = resolveSelectedTags(['Dad', 'Mom'], ['Personal']);
    assert.deepEqual(result, ['Dad', 'Mom']);
  });

  it('selects all available tags on initial empty state or explicit reset', () => {
    assert.deepEqual(resolveSelectedTags(['Personal', 'Dad'], []), ['Personal', 'Dad']);
    assert.deepEqual(resolveSelectedTags(['Personal', 'Dad'], ['Personal'], true), [
      'Personal',
      'Dad',
    ]);
  });
});
