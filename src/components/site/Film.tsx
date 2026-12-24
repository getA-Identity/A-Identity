import { useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/utils'
import { driven, useReducedMotion } from '../../lib/motion'

/**
 * A short silent film that goes round by itself.
 *
 * Its first picture stands there until the film runs: nothing is fetched before it is near the
 * screen, and it plays only while it is on screen and the tab is in front. It loops without an end
 * and has no button (founder, 2026-12-24). A visitor whose device asks for less motion keeps the
 * still picture, and the film never starts. WebM first because it is the smaller file, MP4 for the
 * browsers that want it.
 *
 * The picture is one of its own and not the poster of the video: a poster is fetched with the page
 * however far down it stands, in one size for every screen, and in the first screen it waits
 * behind every other picture. `first` is for a film in the first screen: its picture comes before
 * everything else.
 */
export type FilmName = 'owl-idle' | 'gate' | 'track'

const FILMS: Record<FilmName, { w: number; h: number; small?: boolean }> = {
  'owl-idle': { w: 880, h: 880 },
  gate: { w: 1600, h: 900 },
  track: { w: 1920, h: 1080, small: true },
}

export function Film({
  name,
  label,
  className,
  videoClassName,
  first = false,
}: {
  name: FilmName
  /** What the film shows, for someone who cannot see it. */
  label: string
  className?: string
  videoClassName?: string
  /** The film stands in the first screen: fetch its poster at once. */
  first?: boolean
}) {
  const f = FILMS[name]
  const box = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const reduced = useReducedMotion() ?? false
  const [near, setNear] = useState(false)
  const [small, setSmall] = useState(false)
  /** The film itself is on, so the picture under it goes: two soft edges on top of each other would show. */
  const [on, setOn] = useState(false)

  useEffect(() => {
    const el = box.current
    if (!el || driven()) return
    setSmall(!!f.small && window.innerWidth < 900)
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && (setNear(true), io.disconnect()), { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [f.small])

  useEffect(() => {
    const el = box.current
    const v = video.current
    if (!el || !v || !near || reduced || driven()) return
    let seen = false
    const settle = () => {
      if (seen && document.visibilityState === 'visible') void v.play().catch(() => {})
      else v.pause()
    }
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; settle() }, { threshold: 0.1 })
    io.observe(el)
    document.addEventListener('visibilitychange', settle)
    return () => {
      io.disconnect()
      document.removeEventListener('visibilitychange', settle)
      v.pause()
    }
  }, [near, reduced, small])

  const stem = `/film/${name}${small ? '-960' : ''}`
  return (
    <div ref={box} className={cn('relative', className)}>
      <picture className="contents">
        {f.small && <source media="(max-width: 899px)" srcSet={`/film/${name}-960.webp`} />}
        <img
          src={`/film/${name}.webp`}
          alt=""
          aria-hidden="true"
          width={f.w}
          height={f.h}
          loading={first ? 'eager' : 'lazy'}
          fetchPriority={first ? 'high' : undefined}
          decoding={first ? 'sync' : 'async'}
          draggable={false}
          className={cn('absolute inset-0 block h-full w-full', videoClassName, on && 'invisible')}
        />
      </picture>
      <video ref={video} key={stem} muted loop playsInline preload="none" onPlaying={() => setOn(true)} width={f.w} height={f.h} aria-label={label} className={cn('relative block h-full w-full', videoClassName)}>
        {near && (
          <>
            <source src={`${stem}.webm`} type="video/webm" />
            <source src={`${stem}.mp4`} type="video/mp4" />
          </>
        )}
      </video>
    </div>
  )
}
