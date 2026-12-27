/**
 * Default token store resolution: the Node adapter. tsc and Vitest resolve
 * this file; vite.config.ts swaps in the Cloudflare adapter for Workers
 * builds. Always import it as '~/lib/runtime/token-store' — a relative import
 * would bypass that alias and silently disable sharing in production.
 */
export { getTokenStore } from './token-store.node'
