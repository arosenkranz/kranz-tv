import { formatChannelNumber } from '~/lib/format'
import { MONO_FONT } from '~/lib/theme'

interface NoSignalProps {
  fallbackChannelNumber: number
  fallbackChannelName: string
  onTuneFallback: () => void
}

/**
 * Shown when the URL names a channel this browser doesn't know: a removed
 * preset, a typo, or someone else's custom channel (those live only in the
 * localStorage of the browser that imported them). Unlike SignalLost there is
 * nothing to retry, so the action tunes to a channel that exists. That button
 * is also the only way out on mobile, where MobileView's controls never mount.
 */
export function NoSignal({
  fallbackChannelNumber,
  fallbackChannelName,
  onTuneFallback,
}: NoSignalProps) {
  return (
    <div
      className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden px-6 text-center"
      style={{ backgroundColor: '#050505', fontFamily: MONO_FONT }}
    >
      <h1
        className="text-6xl tracking-widest"
        style={{ color: 'rgba(255,77,77,0.95)' }}
      >
        NO SIGNAL
      </h1>
      <p
        className="mt-4 text-2xl tracking-wider"
        style={{ color: 'rgba(255,255,255,0.9)' }}
      >
        THIS CHANNEL ISN&apos;T AVAILABLE HERE
      </p>
      <p
        className="mt-2 max-w-lg text-xl"
        style={{ color: 'rgba(255,255,255,0.65)' }}
      >
        Custom channels only play in the browser that added them.
      </p>
      <button
        type="button"
        onClick={onTuneFallback}
        className="mt-8 cursor-pointer rounded border-2 px-6 py-3 text-2xl tracking-widest"
        style={{ color: '#39ff14', borderColor: '#39ff14' }}
      >
        WATCH {formatChannelNumber(fallbackChannelNumber)} —{' '}
        {fallbackChannelName.toUpperCase()}
      </button>
    </div>
  )
}
