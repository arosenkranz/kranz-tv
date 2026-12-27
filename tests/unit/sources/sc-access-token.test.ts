import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createTokenProvider } from '~/lib/sources/soundcloud/access-token'
import type { TokenEvent } from '~/lib/sources/soundcloud/access-token'
import type { TokenStore } from '~/lib/runtime/token-store.types'

const MINUTE = 60_000
const START = new Date('2026-01-01T00:00:00Z')
const CREDS = { clientId: 'client', clientSecret: 'secret' }
const KEY = 'soundcloud-token:client'

/** Stands in for Workers KV: one instance shared by several "isolates". */
function makeStore(): TokenStore & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    get: vi.fn((key: string) => Promise.resolve(data.get(key) ?? null)),
    put: vi.fn((key: string, value: string) => {
      data.set(key, value)
      return Promise.resolve()
    }),
  }
}

function makeIsolate(store: TokenStore | null) {
  const events: TokenEvent[] = []
  const background: Promise<unknown>[] = []
  const provider = createTokenProvider({
    getStore: () => store,
    runInBackground: (p) => void background.push(p),
    recordEvent: (e) => void events.push(e),
  })
  return {
    ...provider,
    events,
    background,
    settle: async () => {
      // Work can register more background work, so drain until empty.
      while (background.length > 0) await Promise.all(background.splice(0))
    },
  }
}

const mockFetch = vi.fn()
let issuedCount = 0

function respondWithTokens(): void {
  mockFetch.mockImplementation(() => {
    issuedCount += 1
    return Promise.resolve(
      Response.json({ access_token: `token-${issuedCount}`, expires_in: 3600 }),
    )
  })
}

describe('SoundCloud token provider', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START })
    vi.stubGlobal('fetch', mockFetch)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // Refresh point: 6 minutes before our expiry (59 min), i.e. at minute 53.
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    issuedCount = 0
    respondWithTokens()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    mockFetch.mockReset()
  })

  describe('sharing', () => {
    it('a cold isolate reuses the token another isolate issued', async () => {
      const store = makeStore()
      const first = makeIsolate(store)
      const second = makeIsolate(store)

      expect(await first.getToken(CREDS)).toBe('token-1')
      await first.settle()
      expect(await second.getToken(CREDS)).toBe('token-1')

      expect(mockFetch).toHaveBeenCalledOnce()
      expect(first.events).toEqual(['issued'])
      expect(second.events).toEqual(['kv'])
    })

    it('stores the token under the client id, expiring with it', async () => {
      const store = makeStore()
      const isolate = makeIsolate(store)
      await isolate.getToken(CREDS)
      await isolate.settle()

      expect(store.put).toHaveBeenCalledWith(KEY, expect.any(String), 59 * 60)
    })

    it('coalesces concurrent requests into one issuance', async () => {
      const isolate = makeIsolate(makeStore())
      const tokens = await Promise.all([
        isolate.getToken(CREDS),
        isolate.getToken(CREDS),
        isolate.getToken(CREDS),
      ])
      expect(tokens).toEqual(['token-1', 'token-1', 'token-1'])
      expect(mockFetch).toHaveBeenCalledOnce()
    })

    it('works from memory alone when there is no shared store', async () => {
      const isolate = makeIsolate(null)
      await isolate.getToken(CREDS)
      expect(await isolate.getToken(CREDS)).toBe('token-1')
      expect(mockFetch).toHaveBeenCalledOnce()
    })

    it('registers the in-flight refresh as background work', async () => {
      const isolate = makeIsolate(makeStore())
      const pending = isolate.getToken(CREDS)
      expect(isolate.background).toHaveLength(1)
      await pending
    })
  })

  describe('store problems never fail a request', () => {
    it.each<[string, Partial<TokenStore>]>([
      ['read rejects', { get: () => Promise.reject(new Error('down')) }],
      ['value is malformed', { get: () => Promise.resolve('{"accessToken') }],
      ['write rejects', { put: () => Promise.reject(new Error('429')) }],
    ])('issues directly when a %s', async (_name, broken) => {
      const isolate = makeIsolate({ ...makeStore(), ...broken })
      expect(await isolate.getToken(CREDS)).toBe('token-1')
      await isolate.settle()
      expect([...isolate.events].sort()).toEqual(['issued', 'store_error'])
    })

    it('gives up on a hung read after a second', async () => {
      const isolate = makeIsolate({
        ...makeStore(),
        get: () => new Promise(() => {}),
      })
      const pending = isolate.getToken(CREDS)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(await pending).toBe('token-1')
    })

    it('does not log the contents of a malformed value', async () => {
      const isolate = makeIsolate({
        ...makeStore(),
        get: () => Promise.resolve('s3cret-token'),
      })
      await isolate.getToken(CREDS)
      const logged = vi.mocked(console.error).mock.calls.flat().map(String)
      expect(logged.join(' ')).not.toContain('s3cret')
    })
  })

  describe('expiry', () => {
    it('refreshes early in the background while serving the valid token', async () => {
      const isolate = makeIsolate(makeStore())
      await isolate.getToken(CREDS)

      vi.setSystemTime(START.getTime() + 52 * MINUTE)
      await isolate.getToken(CREDS)
      expect(mockFetch).toHaveBeenCalledTimes(1)

      vi.setSystemTime(START.getTime() + 54 * MINUTE)
      expect(await isolate.getToken(CREDS)).toBe('token-1')
      await isolate.settle()
      expect(await isolate.getToken(CREDS)).toBe('token-2')
    })

    it('takes a newer shared token at refresh instead of issuing', async () => {
      const store = makeStore()
      const [a, b] = [makeIsolate(store), makeIsolate(store)]
      await a.getToken(CREDS)
      await a.settle()
      await b.getToken(CREDS)

      vi.setSystemTime(START.getTime() + 54 * MINUTE)
      await a.getToken(CREDS)
      await a.settle()
      await b.getToken(CREDS)
      await b.settle()

      expect(await b.getToken(CREDS)).toBe('token-2')
      expect(mockFetch).toHaveBeenCalledTimes(2)
    })

    it('keeps serving the valid token when an early refresh fails', async () => {
      const isolate = makeIsolate(makeStore())
      await isolate.getToken(CREDS)
      mockFetch.mockResolvedValue(new Response(null, { status: 429 }))

      vi.setSystemTime(START.getTime() + 54 * MINUTE)
      expect(await isolate.getToken(CREDS)).toBe('token-1')
      await isolate.settle()
      expect(await isolate.getToken(CREDS)).toBe('token-1')
      expect(mockFetch).toHaveBeenCalledTimes(2) // backed off, not retried
    })

    it('never serves an expired token', async () => {
      const isolate = makeIsolate(makeStore())
      await isolate.getToken(CREDS)
      vi.setSystemTime(START.getTime() + 59 * MINUTE)
      expect(await isolate.getToken(CREDS)).toBe('token-2')
    })
  })

  describe('rejected tokens (401)', () => {
    it('replaces an older rejected token and ignores its shared copy', async () => {
      const store = makeStore()
      const isolate = makeIsolate(store)
      await isolate.getToken(CREDS)
      await isolate.settle()

      vi.setSystemTime(START.getTime() + 20 * MINUTE)
      isolate.rejectToken('token-1')
      expect(await isolate.getToken(CREDS)).toBe('token-2')
      await isolate.settle()
      expect(store.data.get(KEY)).toContain('token-2')
    })

    it('stays under the 12h cap when every request is rejected', async () => {
      const isolate = makeIsolate(makeStore())
      for (let minute = 0; minute < 12 * 60; minute += 1) {
        vi.setSystemTime(START.getTime() + minute * MINUTE)
        isolate.rejectToken(await isolate.getToken(CREDS))
        await isolate.settle()
      }
      expect(mockFetch.mock.calls.length).toBeLessThan(50)
    })

    it('ignores a late 401 for a token already replaced', async () => {
      const isolate = makeIsolate(makeStore())
      await isolate.getToken(CREDS)
      vi.setSystemTime(START.getTime() + 59 * MINUTE)
      await isolate.getToken(CREDS)
      vi.setSystemTime(START.getTime() + 80 * MINUTE)

      isolate.rejectToken('token-1')
      expect(await isolate.getToken(CREDS)).toBe('token-2')
    })
  })

  describe('failed issuance', () => {
    it('backs off for a minute, then tries again', async () => {
      const isolate = makeIsolate(makeStore())
      mockFetch.mockResolvedValue(new Response(null, { status: 429 }))

      await expect(isolate.getToken(CREDS)).rejects.toThrow('HTTP 429')
      await expect(isolate.getToken(CREDS)).rejects.toThrow('paused')
      expect(mockFetch).toHaveBeenCalledOnce()
      expect(isolate.events).toEqual(['issue_error'])

      respondWithTokens()
      vi.setSystemTime(START.getTime() + MINUTE)
      expect(await isolate.getToken(CREDS)).toBe('token-1')
    })

    it('still picks up another isolate\'s token while backing off', async () => {
      const store = makeStore()
      const [failing, healthy] = [makeIsolate(store), makeIsolate(store)]
      mockFetch.mockResolvedValueOnce(new Response(null, { status: 503 }))
      await expect(failing.getToken(CREDS)).rejects.toThrow('HTTP 503')

      await healthy.getToken(CREDS)
      await healthy.settle()
      expect(await failing.getToken(CREDS)).toBe('token-1')
    })

    it('rejects a token response with the wrong shape', async () => {
      mockFetch.mockResolvedValue(Response.json({ nope: true }))
      await expect(makeIsolate(null).getToken(CREDS)).rejects.toThrow(
        'schema mismatch',
      )
    })
  })
})
