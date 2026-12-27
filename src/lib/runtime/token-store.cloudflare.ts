/**
 * Cloudflare Workers adapter: Workers KV, shared by all isolates. Only linked
 * into the Workers build (see the alias in vite.config.ts).
 */
import { env } from 'cloudflare:workers'
import { createKvTokenStore } from './kv-token-store'
import type { TokenStore } from './token-store.types'

let warnedMissing = false

export function getTokenStore(): TokenStore | null {
  const kv = env.SOUNDCLOUD_TOKEN_KV
  if (kv !== undefined) return createKvTokenStore(kv)
  if (!warnedMissing) {
    warnedMissing = true
    console.warn(
      '[token-store] SOUNDCLOUD_TOKEN_KV is not bound; every isolate will issue its own token',
    )
  }
  return null
}
