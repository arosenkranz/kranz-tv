import type { TokenStore } from './token-store.types'

/**
 * Node adapter (Docker server): no shared store. It is one long-lived
 * process, so the in-memory token cache already covers every request.
 */
export function getTokenStore(): TokenStore | null {
  return null
}
