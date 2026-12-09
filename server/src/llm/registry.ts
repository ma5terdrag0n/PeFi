import type { LlmProviderId } from '../types/index.js';
import { GeminiLlmProvider } from './gemini.js';
import type { LlmProvider } from './types.js';

const providers = new Map<LlmProviderId, LlmProvider>([
  ['gemini', new GeminiLlmProvider()],
]);

export function getLlmProvider(id: LlmProviderId): LlmProvider {
  const provider = providers.get(id);
  if (!provider) {
    throw new Error(`Unsupported LLM provider: ${id}`);
  }
  return provider;
}

export function listLlmProviders() {
  return Array.from(providers.values()).map((p) => ({
    id: p.id,
    name: p.displayName,
    defaultModel: p.defaultModel,
    suggestedModels: p.suggestedModels,
  }));
}
