import type { TokenStore } from './token-store.types'

/** The part of a Workers KV binding the token store uses. */
export interface KvBinding {
  get: (key: string, options?: { cacheTtl?: number }) => Promise<string | null>
  put: (
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ) => Promise<void>
}

// KV caches reads, including misses, per location. 30s is the minimum.
const KV_CACHE_TTL_SECONDS = 30

export function createKvTokenStore(kv: KvBinding): TokenStore {
  return {
    get: (key) => kv.get(key, { cacheTtl: KV_CACHE_TTL_SECONDS }),
    put: (key, value, ttlSeconds) =>
      kv.put(key, value, { expirationTtl: ttlSeconds }),
  }
}
