import { Music } from 'lucide-react'
import type { Video } from '~/lib/scheduling/types'
import { getThumbnailUrl } from '~/lib/video-utils'

interface MediaThumbnailProps {
  /** Null for music: tracks carry no artwork, and their ids aren't YouTube ids. */
  video: Video | null
  width: number
  height: number
}

/** Guide thumbnail: the YouTube still for videos, a music note for tracks. */
export function MediaThumbnail({ video, width, height }: MediaThumbnailProps) {
  if (video === null) {
    return (
      <span
        data-testid="music-thumbnail"
        aria-hidden="true"
        className="flex shrink-0 items-center justify-center rounded"
        style={{
          width,
          height,
          backgroundColor: 'rgba(57,255,20,0.1)',
          color: '#39ff14',
        }}
      >
        <Music size={Math.round(height * 0.55)} />
      </span>
    )
  }

  return (
    <img
      src={getThumbnailUrl(video)}
      alt=""
      referrerPolicy="no-referrer"
      className="shrink-0 rounded object-cover"
      style={{ width, height }}
    />
  )
}
