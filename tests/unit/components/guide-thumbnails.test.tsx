import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MobileGuideRow } from '~/components/mobile/mobile-guide-row'
import { EpgOverlayRow } from '~/components/epg-overlay/epg-overlay-row'
import { buildEpgEntries } from '~/lib/scheduling/epg-builder'
import type { ChannelPreset } from '~/lib/channels/types'
import type { Channel } from '~/lib/scheduling/types'

const NOW = new Date('2026-01-01T12:00:00Z')
const WINDOW_END = new Date('2026-01-01T12:30:00Z')

const video: Channel = {
  kind: 'video',
  id: 'skate',
  number: 1,
  name: 'Skate Vids',
  playlistId: 'PL1',
  videos: [
    { id: 'yt123', title: 'Skate clip', durationSeconds: 86_400, thumbnailUrl: '' },
  ],
  totalDurationSeconds: 86_400,
}
const videoPreset: ChannelPreset = {
  kind: 'video',
  id: 'skate',
  number: 1,
  name: 'Skate Vids',
  description: '',
  playlistId: 'PL1',
}

const music: Channel = {
  kind: 'music',
  id: 'sc-test',
  number: 23,
  name: 'Calming',
  source: 'soundcloud',
  sourceUrl: 'https://soundcloud.com/x/sets/y',
  trackCount: 1,
  tracks: [
    {
      id: '101296182',
      title: 'Deep cut',
      artist: 'Someone',
      durationSeconds: 86_400,
      embedUrl: 'https://soundcloud.com/x/deep-cut',
    },
  ],
  totalDurationSeconds: 86_400,
}
const musicPreset: ChannelPreset = {
  kind: 'music',
  id: 'sc-test',
  number: 23,
  name: 'Calming',
  description: '',
  source: 'soundcloud',
  sourceUrl: 'https://soundcloud.com/x/sets/y',
}
const YT_STILL = 'https://img.youtube.com/vi/yt123/hqdefault.jpg'

describe('mobile guide row thumbnails', () => {
  const renderRow = (preset: ChannelPreset, channel: Channel) =>
    render(
      <MobileGuideRow
        preset={preset}
        loadedChannel={channel}
        isActive={false}
        onSelect={vi.fn()}
      />,
    )

  it('shows the YouTube still for a video channel', () => {
    const { container } = renderRow(videoPreset, video)
    expect(container.querySelector('img')?.getAttribute('src')).toBe(YT_STILL)
  })

  it.each([
    ['loaded', music],
    ['still loading', { ...music, tracks: [], totalDurationSeconds: 0 }],
  ])('requests no image for a %s music channel', (_name, channel) => {
    const { container } = renderRow(musicPreset, channel)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByTestId('music-thumbnail')).toBeDefined()
  })
})

describe('desktop guide expanded slot thumbnails', () => {
  const renderExpanded = (preset: ChannelPreset, channel: Channel) => {
    const entries = [...buildEpgEntries(channel, NOW, WINDOW_END, NOW)]
    return render(
      <EpgOverlayRow
        channel={preset}
        entries={entries}
        isCursorRow={false}
        isCurrentChannel={false}
        windowStart={NOW}
        windowEnd={WINDOW_END}
        onSelect={vi.fn()}
        expandedCellId={`${channel.id}-${entries[0].startTime.getTime()}`}
        onExpandCell={vi.fn()}
        onCellNavigate={vi.fn()}
      />,
    )
  }

  it('shows the YouTube still for a video channel', () => {
    const { container } = renderExpanded(videoPreset, video)
    expect(container.querySelector('img')?.getAttribute('src')).toBe(YT_STILL)
  })

  it('requests no image for a music channel', () => {
    const { container } = renderExpanded(musicPreset, music)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByTestId('music-thumbnail')).toBeDefined()
  })
})
