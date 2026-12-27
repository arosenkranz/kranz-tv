import { describe, it, expect, vi } from 'vitest'
import { createKvTokenStore } from '~/lib/runtime/kv-token-store'
import { getTokenStore } from '~/lib/runtime/token-store'

describe('token store adapters', () => {
  it('has no shared store on Node', () => {
    expect(getTokenStore()).toBeNull()
  })

  it('maps reads and writes onto a KV binding', async () => {
    const kv = {
      get: vi.fn().mockResolvedValue('value'),
      put: vi.fn().mockResolvedValue(undefined),
    }
    const store = createKvTokenStore(kv)

    expect(await store.get('k')).toBe('value')
    await store.put('k', 'v', 120)
    expect(kv.get).toHaveBeenCalledWith('k', { cacheTtl: 30 })
    expect(kv.put).toHaveBeenCalledWith('k', 'v', { expirationTtl: 120 })
  })
})
