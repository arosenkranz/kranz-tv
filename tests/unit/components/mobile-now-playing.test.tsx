import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MobileNowPlaying } from '~/components/mobile/mobile-now-playing'
import { getSchedulePosition } from '~/lib/scheduling/algorithm'
import type { Channel } from '~/lib/scheduling/types'

const NOW = new Date('2026-01-01T12:00:00Z')

const renderChannel = (channel: Channel) =>
  render(
    <MobileNowPlaying
      channel={channel}
      position={getSchedulePosition(channel, NOW)}
    />,
  )

describe('MobileNowPlaying source links', () => {
  it('links a video channel to its YouTube video and playlist', () => {
    renderChannel({
      kind: 'video',
      id: 'skate',
      number: 1,
      name: 'Skate Vids',
      playlistId: 'PL1',
      videos: [
        { id: 'yt123', title: 'Clip', durationSeconds: 600, thumbnailUrl: '' },
      ],
      totalDurationSeconds: 600,
    })

    expect(
      screen.getByRole('link', { name: 'YOUTUBE' }).getAttribute('href'),
    ).toBe('https://www.youtube.com/watch?v=yt123')
    expect(
      screen.getByRole('link', { name: 'PLAYLIST' }).getAttribute('href'),
    ).toBe('https://www.youtube.com/playlist?list=PL1')
  })

  it('links a music channel to the track on SoundCloud, never YouTube', () => {
    renderChannel({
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
          durationSeconds: 600,
          embedUrl: 'https://soundcloud.com/x/deep-cut',
        },
      ],
      totalDurationSeconds: 600,
    })

    const links = screen.getAllByRole('link')
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      'https://soundcloud.com/x/deep-cut',
    ])
    expect(links[0].textContent).toBe('OPEN ON SOUNDCLOUD')
  })
})
