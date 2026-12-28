import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { Channel, MusicChannel } from '~/lib/scheduling/types'
import { CHANNEL_PRESETS } from '~/lib/channels/presets'
import { buildChannelLineup } from '~/lib/import/schema'
import {
  mergeCustomChannels,
  loadCustomChannels,
  saveCustomChannels,
} from '~/lib/storage/local-channels'

const PRESET_IDS = new Set([
  'skate',
  'music',
  'party',
  'favorites',
  'entertainment',
])

const makeChannel = (overrides: Partial<Channel> = {}): Channel =>
  ({
    kind: 'video',
    id: 'my-channel',
    number: 6,
    name: 'My Channel',
    playlistId: 'PLxyz123',
    videos: [],
    totalDurationSeconds: 0,
    ...overrides,
  }) as Channel

describe('mergeCustomChannels', () => {
  describe('happy path — no conflicts', () => {
    it('imports a new channel with no existing channels', () => {
      const result = mergeCustomChannels([], [makeChannel()], PRESET_IDS)
      expect(result.merged).toHaveLength(1)
      expect(result.importedCount).toBe(1)
      expect(result.skippedCount).toBe(0)
    })

    it('appends incoming to existing when no conflicts', () => {
      const existing = [makeChannel({ id: 'existing', playlistId: 'PLexist' })]
      const incoming = [makeChannel({ id: 'new-one', playlistId: 'PLnew' })]
      const result = mergeCustomChannels(existing, incoming, PRESET_IDS)
      expect(result.merged).toHaveLength(2)
      expect(result.importedCount).toBe(1)
      expect(result.skippedCount).toBe(0)
    })
  })

  describe('deduplication by playlistId', () => {
    it('skips a channel whose playlistId already exists in existing channels', () => {
      const existing = [makeChannel({ playlistId: 'PLxyz123' })]
      const incoming = [
        makeChannel({ id: 'dupe', name: 'Dupe Name', playlistId: 'PLxyz123' }),
      ]
      const result = mergeCustomChannels(existing, incoming, PRESET_IDS)
      expect(result.merged).toHaveLength(1)
      expect(result.importedCount).toBe(0)
      expect(result.skippedCount).toBe(1)
    })

    it('skips duplicate even when incoming has a different name', () => {
      const existing = [makeChannel({ playlistId: 'PLabc' })]
      const incoming = [
        makeChannel({ name: 'Totally Different Name', playlistId: 'PLabc' }),
      ]
      const result = mergeCustomChannels(existing, incoming, PRESET_IDS)
      expect(result.skippedCount).toBe(1)
    })

    it('dedupes within the incoming batch itself', () => {
      const ch1 = makeChannel({ id: 'a', playlistId: 'PLsame' })
      const ch2 = makeChannel({ id: 'b', playlistId: 'PLsame' })
      const result = mergeCustomChannels([], [ch1, ch2], PRESET_IDS)
      expect(result.merged).toHaveLength(1)
      expect(result.importedCount).toBe(1)
      expect(result.skippedCount).toBe(1)
    })
  })

  describe('preset ID collision', () => {
    it('re-slugs an incoming channel whose id matches a preset id', () => {
      const incoming = [makeChannel({ id: 'skate', playlistId: 'PLnew' })]
      const result = mergeCustomChannels([], incoming, PRESET_IDS)
      expect(result.merged[0].id).toBe('skate-imported')
      expect(result.importedCount).toBe(1)
    })

    it('does not re-slug when incoming id does not conflict', () => {
      const incoming = [
        makeChannel({ id: 'my-custom', playlistId: 'PLcustom' }),
      ]
      const result = mergeCustomChannels([], incoming, PRESET_IDS)
      expect(result.merged[0].id).toBe('my-custom')
    })

    it('does not re-slug an id that already ends with -imported', () => {
      const incoming = [
        makeChannel({ id: 'skate-imported', playlistId: 'PLnew' }),
      ]
      const result = mergeCustomChannels([], incoming, PRESET_IDS)
      expect(result.merged[0].id).toBe('skate-imported')
    })
  })

  describe('immutability', () => {
    it('does not mutate the existing array', () => {
      const existing = [makeChannel({ playlistId: 'PLold' })]
      const originalLength = existing.length
      mergeCustomChannels(
        existing,
        [makeChannel({ id: 'new', playlistId: 'PLnew' })],
        PRESET_IDS,
      )
      expect(existing).toHaveLength(originalLength)
    })

    it('returns a new array reference', () => {
      const existing = [makeChannel({ playlistId: 'PLold' })]
      const result = mergeCustomChannels(existing, [], PRESET_IDS)
      expect(result.merged).not.toBe(existing)
    })
  })

  describe('empty inputs', () => {
    it('returns empty merged when both existing and incoming are empty', () => {
      const result = mergeCustomChannels([], [], PRESET_IDS)
      expect(result.merged).toHaveLength(0)
      expect(result.importedCount).toBe(0)
      expect(result.skippedCount).toBe(0)
    })
  })
})

const makeMusicChannel = (
  embedUrl = 'https://soundcloud.com/artist/track',
): MusicChannel => ({
  kind: 'music',
  id: 'music-ch',
  number: 10,
  name: 'Music Channel',
  source: 'soundcloud',
  sourceUrl: 'https://soundcloud.com/artist',
  totalDurationSeconds: 200,
  trackCount: 1,
  tracks: [
    {
      id: 'track-1',
      title: 'Track One',
      artist: 'Artist',
      durationSeconds: 200,
      embedUrl,
    },
  ],
})

describe('revalidateChannel — embedUrl allow-list', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    })
  })

  it('loads a music channel with valid SoundCloud embedUrl', () => {
    const channel = makeMusicChannel('https://soundcloud.com/artist/track')
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify([channel]))
    const result = loadCustomChannels()
    expect(result).toHaveLength(1)
  })

  it('filters out a music channel with an attacker-controlled embedUrl', () => {
    const channel = makeMusicChannel('https://evil.com/track')
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify([channel]))
    const result = loadCustomChannels()
    expect(result).toHaveLength(0)
  })

  it('filters out a music channel with http:// embedUrl', () => {
    const channel = makeMusicChannel('http://soundcloud.com/artist/track')
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify([channel]))
    const result = loadCustomChannels()
    expect(result).toHaveLength(0)
  })

  it('loads a channel with multiple valid tracks', () => {
    const channel: MusicChannel = {
      ...makeMusicChannel(),
      trackCount: 2,
      tracks: [
        {
          id: '1',
          title: 'A',
          artist: '',
          durationSeconds: 100,
          embedUrl: 'https://soundcloud.com/a/1',
        },
        {
          id: '2',
          title: 'B',
          artist: '',
          durationSeconds: 100,
          embedUrl: 'https://soundcloud.com/a/2',
        },
      ],
    }
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify([channel]))
    const result = loadCustomChannels()
    expect(result).toHaveLength(1)
  })

  it('filters out a channel where one track has an invalid embedUrl', () => {
    const channel: MusicChannel = {
      ...makeMusicChannel(),
      trackCount: 2,
      tracks: [
        {
          id: '1',
          title: 'A',
          artist: '',
          durationSeconds: 100,
          embedUrl: 'https://soundcloud.com/a/1',
        },
        {
          id: '2',
          title: 'B',
          artist: '',
          durationSeconds: 100,
          embedUrl: 'https://evil.com/track',
        },
      ],
    }
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify([channel]))
    const result = loadCustomChannels()
    expect(result).toHaveLength(0)
  })
})

describe('channel number conflicts', () => {
  const MAX_PRESET = Math.max(...CHANNEL_PRESETS.map((p) => p.number))
  const custom = (id: string, number: number) =>
    makeChannel({ id, number, playlistId: `PL${id}` })
  const numbers = (channels: readonly Channel[]) =>
    channels.map((c) => [c.id, c.number])

  function loadStored(channels: readonly Channel[]) {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => JSON.stringify(channels)),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    })
    return loadCustomChannels()
  }

  it('renumbers stored channels whose number a preset has claimed', () => {
    const loaded = loadStored([
      custom('a', MAX_PRESET),
      custom('b', MAX_PRESET + 1),
      custom('c', 1),
    ])
    // b is untouched; replacements go after it rather than displacing it.
    expect(numbers(loaded)).toEqual([
      ['a', MAX_PRESET + 2],
      ['b', MAX_PRESET + 1],
      ['c', MAX_PRESET + 3],
    ])
  })

  it('keeps free numbers, including gaps above the presets', () => {
    const stored = [custom('a', 900), custom('b', MAX_PRESET + 1)]
    expect(loadStored(stored)).toEqual(stored)
  })

  it('separates stored channels that share a number, first one keeping it', () => {
    const loaded = loadStored([custom('a', 900), custom('b', 900)])
    expect(numbers(loaded)).toEqual([
      ['a', 900],
      ['b', 901],
    ])
  })

  it('lists channels in number order after renumbering', () => {
    const lineup = buildChannelLineup(
      loadStored([custom('a', 1), custom('b', MAX_PRESET + 1)]),
    )
    expect(lineup.slice(-2).map((c) => c.id)).toEqual(['b', 'a'])
    expect(new Set(lineup.map((c) => c.number)).size).toBe(lineup.length)
  })

  it('gives the same answer on every load', () => {
    const stored = [custom('a', 1), custom('b', 2)]
    expect(loadStored(stored)).toEqual(loadStored(stored))
  })

  it('renumbers imported channels, never the existing ones', () => {
    const existing = [custom('mine', 900)]
    const { merged } = mergeCustomChannels(
      existing,
      [custom('clash', 900), custom('preset-clash', 1), custom('fine', 950)],
      PRESET_IDS,
    )
    expect(numbers(merged)).toEqual([
      ['mine', 900],
      ['clash', 951],
      ['preset-clash', 952],
      ['fine', 950],
    ])
  })
})

describe('saveCustomChannels', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    })
  })

  it('persists channels as JSON under the custom-channels key', () => {
    const channel = makeChannel()
    saveCustomChannels([channel])

    expect(localStorage.setItem).toHaveBeenCalledOnce()
    const [key, value] = vi.mocked(localStorage.setItem).mock.calls[0]
    expect(key).toBe('kranz-tv:custom-channels')
    expect(JSON.parse(value)).toEqual([channel])
  })

  it('throws a friendly error when the quota is exceeded', () => {
    vi.mocked(localStorage.setItem).mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })

    expect(() => saveCustomChannels([makeChannel()])).toThrow(
      /Storage full — delete a channel to free space/,
    )
  })

  it('throws the same friendly error for the Firefox quota error name', () => {
    vi.mocked(localStorage.setItem).mockImplementation(() => {
      throw new DOMException('full', 'NS_ERROR_DOM_QUOTA_REACHED')
    })

    expect(() => saveCustomChannels([makeChannel()])).toThrow(
      /Storage full — delete a channel to free space/,
    )
  })

  it('throws a generic error for other DOMExceptions', () => {
    vi.mocked(localStorage.setItem).mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })

    expect(() => saveCustomChannels([makeChannel()])).toThrow(
      /Failed to save custom channels: localStorage may be unavailable/,
    )
  })

  it('throws a generic error for non-DOMException failures', () => {
    vi.mocked(localStorage.setItem).mockImplementation(() => {
      throw new Error('synchronously broken polyfill')
    })

    expect(() => saveCustomChannels([makeChannel()])).toThrow(
      /Failed to save custom channels: localStorage may be unavailable/,
    )
  })
})
