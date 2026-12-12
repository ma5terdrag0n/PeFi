export const SELECTED_TAGS_STORAGE_KEY = 'pefi-selected-tags';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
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
 * Loads previously selected account tags from browser storage.
 * Returns null if no valid selection has been cached yet.
 */
export function loadCachedSelectedTags(
  storage: StorageLike | null = getDefaultStorage()
): string[] | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SELECTED_TAGS_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return null;
  }
}

/**
 * Persists selected account tags to browser storage.
 */
export function saveCachedSelectedTags(
  tags: string[],
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(SELECTED_TAGS_STORAGE_KEY, JSON.stringify(tags));
  } catch {
    // Ignore storage failures
  }
}

/**
 * Reconciles a candidate tag selection against the currently available tags.
 * Falls back to all available tags when resetting or when none of the cached tags remain.
 */
export function resolveSelectedTags(
  availableTags: string[],
  currentSelection: string[],
  resetAll = false
): string[] {
  if (resetAll || currentSelection.length === 0) {
    return availableTags;
  }
  const selectedSet = new Set(currentSelection);
  const kept = availableTags.filter((tag) => selectedSet.has(tag));
  return kept.length > 0 ? kept : availableTags;
}
