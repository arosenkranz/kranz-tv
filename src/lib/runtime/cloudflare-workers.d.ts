/**
 * Ambient types for the `cloudflare:workers` service module. Only the
 * surface this app uses is declared (mirroring waitUntil and env from the
 * installed @cloudflare/workers-types), so the Node/DOM type environment
 * stays untouched.
 */
declare module 'cloudflare:workers' {
  import type { KvBinding } from '~/lib/runtime/kv-token-store'

  export function waitUntil(promise: Promise<unknown>): void

  /** Bindings from wrangler.jsonc; undefined when a deploy lacks them. */
  export const env: { SOUNDCLOUD_TOKEN_KV?: KvBinding }
}
