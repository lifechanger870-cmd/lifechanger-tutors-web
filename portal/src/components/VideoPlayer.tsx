import { youtubeId } from '@/lib/utils'
import { useEffect, useRef, useState } from 'react'
import type { LessonMedia } from '@/lib/types'

interface Props {
  media: LessonMedia
  startAt: number
  /** called about every 15 s while playing, on pause and when leaving: position + seconds actually watched since last call */
  onProgress: (position: number, watchedDelta: number) => void
  onEnded: () => void
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2]

/**
 * Plays lesson video.
 * - provider "url": an MP4 or HLS URL in an HTML5 player — resume, speed and watch-time tracking work.
 * - "youtube" / "bunny" / "mux": the provider's embed. Use their player SDK in a later phase
 *   if you need resume and watch-time for those; students mark those lessons complete manually.
 */
export function VideoPlayer({ media, startAt, onProgress, onEnded }: Props) {
  const ref = useRef<HTMLVideoElement>(null)
  const watched = useRef(0)
  const lastTick = useRef<number | null>(null)
  const [speed, setSpeed] = useState(1)
  const cb = useRef({ onProgress, onEnded })
  cb.current = { onProgress, onEnded }

  useEffect(() => {
    const v = ref.current
    if (!v) return
    watched.current = 0
    lastTick.current = null
    const flush = () => {
      if (watched.current >= 1) { cb.current.onProgress(v.currentTime, watched.current); watched.current = 0 }
    }
    const onLoaded = () => { if (startAt > 5 && startAt < v.duration - 5) v.currentTime = startAt }
    const onTime = () => {
      if (v.paused || v.seeking) { lastTick.current = null; return }
      const now = performance.now()
      if (lastTick.current !== null) watched.current += Math.min((now - lastTick.current) / 1000, 2)
      lastTick.current = now
      if (watched.current >= 15) flush()
    }
    const onPause = () => { lastTick.current = null; flush() }
    const onEnd = () => { flush(); cb.current.onEnded() }
    v.addEventListener('loadedmetadata', onLoaded)
    v.addEventListener('timeupdate', onTime)
    v.addEventListener('pause', onPause)
    v.addEventListener('ended', onEnd)
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      flush()
      v.removeEventListener('loadedmetadata', onLoaded)
      v.removeEventListener('timeupdate', onTime)
      v.removeEventListener('pause', onPause)
      v.removeEventListener('ended', onEnd)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [media.video_ref, startAt])

  useEffect(() => { if (ref.current) ref.current.playbackRate = speed }, [speed])

  if (media.provider !== 'url') {
    const src = media.provider === 'youtube'
      ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtubeId(media.video_ref))}?rel=0&modestbranding=1`
      : media.provider === 'bunny'
        ? `https://iframe.mediadelivery.net/embed/${media.video_ref}?autoplay=false`
        : `https://player.mux.com/${encodeURIComponent(media.video_ref)}`
    return (
      <div className="aspect-video w-full overflow-hidden rounded-2xl bg-black">
        <iframe src={src} title="Lesson video" className="h-full w-full" allow="accelerometer; encrypted-media; fullscreen; picture-in-picture" allowFullScreen />
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <video ref={ref} src={media.video_ref} controls playsInline preload="metadata" controlsList="nodownload"
        className="aspect-video w-full rounded-2xl bg-black" onContextMenu={(e) => e.preventDefault()} />
      <div className="flex items-center justify-end gap-2 text-sm">
        <span className="text-ink-muted">Speed</span>
        {SPEEDS.map((s) => (
          <button key={s} type="button" onClick={() => setSpeed(s)} aria-pressed={speed === s}
            className={`h-8 rounded-lg px-2.5 font-semibold ${speed === s ? 'bg-navy text-white' : 'bg-white text-navy ring-1 ring-line hover:ring-navy'}`}>{s}×</button>
        ))}
      </div>
    </div>
  )
}
