/**
 * SoundCloud access tokens (server only — never re-export from sources/index).
 *
 * SoundCloud allows 50 token issuances per 12h per app; past that every music
 * channel fails for hours. Module memory alone is not enough on Workers, where
 * each cold isolate starts empty, so tokens are shared through a TokenStore:
 * memory → shared store → issue. The store is an optimisation only: if it is
 * missing, failing or slow, we issue a token directly.
 *
 * Issuing does not revoke earlier tokens (verified 2026-12-27), so isolates
 * may briefly hold different valid ones.
 */
import { z } from 'zod'
import { createMetricsBatch } from '~/lib/datadog/worker-metrics'
import { getTokenStore } from '~/lib/runtime/token-store'
import type { TokenStore } from '~/lib/runtime/token-store.types'
import { waitUntil } from '~/lib/runtime/wait-until'

const SC_TOKEN_URL = 'https://secure.soundcloud.com/oauth/token'
const SECOND_MS = 1_000
const MINUTE_MS = 60 * SECOND_MS

// Treat a token as expired a minute early so an in-flight request can't race
// the real expiry.
const EXPIRY_GRACE_MS = MINUTE_MS
// Refresh at a random point in this window before expiry. Isolates share one
// expiry, so without the spread they would all re-issue at the same instant.
const EARLY_REFRESH_MIN_MS = 2 * MINUTE_MS
const EARLY_REFRESH_MAX_MS = 10 * MINUTE_MS
// A rejected token younger than this is kept: if a brand-new token gets a 401
// the token isn't the problem. 12h / 15min = 48, under the 50 issuance cap.
const MIN_REPLACE_AGE_MS = 15 * MINUTE_MS
const ISSUE_FAILURE_BACKOFF_MS = MINUTE_MS
const ISSUE_TIMEOUT_MS = 10 * SECOND_MS
const STORE_READ_TIMEOUT_MS = SECOND_MS
// Workers KV rejects shorter expirations.
const MIN_STORE_TTL_SECONDS = 60

export interface SoundCloudCredentials {
  clientId: string
  clientSecret: string
}

const StoredTokenSchema = z.object({
  accessToken: z.string().min(1),
  issuedAtMs: z.number(),
  expiresAtMs: z.number(),
})
type StoredToken = z.infer<typeof StoredTokenSchema>

const TokenResponseSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number(),
})

export type TokenEvent = 'kv' | 'issued' | 'issue_error' | 'store_error'

interface TokenProviderDeps {
  getStore: () => TokenStore | null
  runInBackground: (promise: Promise<unknown>) => void
  recordEvent: (event: TokenEvent) => void
}

export interface TokenProvider {
  getToken: (credentials: SoundCloudCredentials) => Promise<string>
  /** Report a 401 for `accessToken` so the next request can replace it. */
  rejectToken: (accessToken: string) => void
}

export async function issueToken({
  clientId,
  clientSecret,
}: SoundCloudCredentials): Promise<StoredToken> {
  const res = await fetch(SC_TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json; charset=utf-8',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(ISSUE_TIMEOUT_MS),
  })
  if (!res.ok) {
    throw new Error(`SoundCloud token endpoint HTTP ${res.status}`)
  }
  const parsed = TokenResponseSchema.safeParse(await res.json())
  if (!parsed.success) {
    throw new Error('SoundCloud token response schema mismatch')
  }
  const issuedAtMs = Date.now()
  return {
    accessToken: parsed.data.access_token,
    issuedAtMs,
    expiresAtMs:
      issuedAtMs + parsed.data.expires_in * SECOND_MS - EXPIRY_GRACE_MS,
  }
}

async function readWithTimeout(
  store: TokenStore,
  key: string,
): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error('token store read timed out')),
      STORE_READ_TIMEOUT_MS,
    )
  })
  try {
    return await Promise.race([store.get(key), timeout])
  } finally {
    clearTimeout(timer)
  }
}

/** Throws a fixed message: parser errors can quote the input, i.e. the token. */
function parseStoredToken(raw: string): StoredToken {
  try {
    return StoredTokenSchema.parse(JSON.parse(raw))
  } catch {
    throw new Error('stored token is malformed')
  }
}

function pickRefreshTime(token: StoredToken): number {
  const spread =
    EARLY_REFRESH_MIN_MS +
    Math.random() * (EARLY_REFRESH_MAX_MS - EARLY_REFRESH_MIN_MS)
  // Never spend more than a quarter of the lifetime refreshing early, or a
  // short-lived token would be replaced on every request.
  const lifetime = token.expiresAtMs - token.issuedAtMs
  return token.expiresAtMs - Math.min(spread, lifetime / 4)
}

export function createTokenProvider({
  getStore,
  runInBackground,
  recordEvent,
}: TokenProviderDeps): TokenProvider {
  let current: StoredToken | null = null
  let refreshAtMs = 0
  let issueBlockedUntilMs = 0
  let rejectedToken: string | null = null
  let inFlight: Promise<string> | null = null

  function adopt(token: StoredToken): string {
    current = token
    refreshAtMs = pickRefreshTime(token)
    return token.accessToken
  }

  async function readShared(
    store: TokenStore,
    key: string,
  ): Promise<StoredToken | null> {
    try {
      const raw = await readWithTimeout(store, key)
      if (raw === null) return null
      const token = parseStoredToken(raw)
      const usable =
        token.expiresAtMs > Date.now() &&
        token.accessToken !== rejectedToken &&
        // On an early refresh, only a newer token than ours is worth taking.
        (current === null || token.expiresAtMs > current.expiresAtMs)
      return usable ? token : null
    } catch (error) {
      console.error('[sc-token] shared store read failed:', error)
      recordEvent('store_error')
      return null
    }
  }

  async function writeShared(
    store: TokenStore,
    key: string,
    token: StoredToken,
  ): Promise<void> {
    const ttlSeconds = Math.floor((token.expiresAtMs - Date.now()) / SECOND_MS)
    if (ttlSeconds < MIN_STORE_TTL_SECONDS) return
    try {
      await store.put(key, JSON.stringify(token), ttlSeconds)
    } catch (error) {
      console.error('[sc-token] shared store write failed:', error)
      recordEvent('store_error')
    }
  }

  async function refresh(credentials: SoundCloudCredentials): Promise<string> {
    const store = getStore()
    const key = `soundcloud-token:${credentials.clientId}`

    const shared = store === null ? null : await readShared(store, key)
    if (shared !== null) {
      recordEvent('kv')
      return adopt(shared)
    }

    if (Date.now() < issueBlockedUntilMs) {
      throw new Error('SoundCloud token issuance paused after a recent failure')
    }
    try {
      const token = await issueToken(credentials)
      recordEvent('issued')
      if (store !== null) runInBackground(writeShared(store, key, token))
      return adopt(token)
    } catch (error) {
      issueBlockedUntilMs = Date.now() + ISSUE_FAILURE_BACKOFF_MS
      recordEvent('issue_error')
      throw error
    }
  }

  function startRefresh(credentials: SoundCloudCredentials): Promise<string> {
    if (inFlight !== null) return inFlight
    const started = refresh(credentials).finally(() => {
      inFlight = null
    })
    inFlight = started
    // Keep the shared refresh alive if the request that started it goes away;
    // other requests are waiting on it and the issuance is already spent.
    // Failures reach callers through the returned promise.
    runInBackground(started.catch(() => undefined))
    return started
  }

  return {
    async getToken(credentials) {
      const now = Date.now()
      if (current === null || current.expiresAtMs <= now) {
        return startRefresh(credentials)
      }
      const { accessToken } = current
      if (now >= refreshAtMs && now >= issueBlockedUntilMs) {
        // Still valid: answer with it and refresh behind the response.
        void startRefresh(credentials).catch(() => undefined)
      }
      return accessToken
    },

    rejectToken(accessToken) {
      // A slow 401 for an older token must not discard its replacement.
      if (current?.accessToken !== accessToken) return
      if (Date.now() - current.issuedAtMs < MIN_REPLACE_AGE_MS) return
      rejectedToken = accessToken
      current = null
    },
  }
}

function emitTokenEvent(event: TokenEvent): void {
  try {
    const batch = createMetricsBatch()
    batch.increment('kranz_tv.server.sc_token', { event })
    waitUntil(batch.flush())
  } catch (error) {
    console.error('[sc-token] metric emission failed:', error)
  }
}

export const soundCloudTokens = createTokenProvider({
  getStore: getTokenStore,
  runInBackground: waitUntil,
  recordEvent: emitTokenEvent,
})
