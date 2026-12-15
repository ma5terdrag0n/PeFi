import type { EncryptedStore } from '../storage/encryptedStore.js';
import type { FxRateInfo } from '../types/index.js';

const DEFAULT_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const FX_TIMEOUT_MS = 5_000;

export type FxFetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

interface FxProvider {
  name: string;
  url: string;
  parseRate: (payload: unknown) => number | undefined;
}

const FX_PROVIDERS: FxProvider[] = [
  {
    name: 'open.er-api.com',
    url: 'https://open.er-api.com/v6/latest/USD',
    parseRate: (payload) => {
      const rate = (payload as { rates?: { INR?: unknown } })?.rates?.INR;
      return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : undefined;
    },
  },
  {
    name: 'frankfurter.app',
    url: 'https://api.frankfurter.app/latest?from=USD&to=INR',
    parseRate: (payload) => {
      const rate = (payload as { rates?: { INR?: unknown } })?.rates?.INR;
      return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : undefined;
    },
  },
  {
    name: 'fawazahmed0-currency-api',
    url: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
    parseRate: (payload) => {
      const rate = (payload as { usd?: { inr?: unknown } })?.usd?.inr;
      return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : undefined;
    },
  },
];

export class FxRateService {
  constructor(
    private readonly store: EncryptedStore,
    private readonly fetchImpl: FxFetchLike = (...args) => globalThis.fetch(...args)
  ) {}

  private isFresh(cache: FxRateInfo | undefined, maxAgeMs: number): cache is FxRateInfo {
    if (!cache || !Number.isFinite(cache.usdToInr) || cache.usdToInr <= 0) {
      return false;
    }
    const fetchedMs = Date.parse(cache.fetchedAt);
    if (Number.isNaN(fetchedMs)) return false;
    return Date.now() - fetchedMs <= maxAgeMs;
  }

  private async fetchLiveRate(): Promise<FxRateInfo | undefined> {
    for (const provider of FX_PROVIDERS) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FX_TIMEOUT_MS);
      try {
        const res = await this.fetchImpl(provider.url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!res.ok) continue;
        const json = (await res.json()) as unknown;
        const rate = provider.parseRate(json);
        if (rate !== undefined) {
          return {
            usdToInr: rate,
            fetchedAt: new Date().toISOString(),
            source: provider.name,
            isStale: false,
          };
        }
      } catch {
        // Try next open FX provider
      } finally {
        clearTimeout(timer);
      }
    }
    return undefined;
  }

  async getUsdToInrRate(
    forceRefresh = false,
    maxAgeMs = DEFAULT_CACHE_TTL_MS
  ): Promise<FxRateInfo | undefined> {
    const data = await this.store.read();
    const cached = data.fxCache;

    if (!forceRefresh && this.isFresh(cached, maxAgeMs)) {
      return { ...cached, isStale: false };
    }

    const live = await this.fetchLiveRate();
    if (live) {
      await this.store.update((current) => ({
        ...current,
        fxCache: {
          usdToInr: live.usdToInr,
          fetchedAt: live.fetchedAt,
          source: live.source,
        },
      }));
      return live;
    }

    if (cached && Number.isFinite(cached.usdToInr) && cached.usdToInr > 0) {
      return { ...cached, isStale: true };
    }

    return undefined;
  }
}
