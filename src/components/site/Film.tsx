import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { Pause, Play } from 'lucide-react'
import { cn } from '../../lib/utils'
import { driven } from '../../lib/motion'

/**
 * A short silent film that behaves.
 *
 * The poster is the page's own picture until the film is worth loading: nothing is fetched
 * before it is near the screen, it plays only while it is on screen and the tab is in front,
 * it never starts by itself for a visitor who asked for less motion, and there is always a
 * button that stops it. WebM first because it is the smaller file, MP4 for the browsers that
 * want it.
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
  control = 'right-4 bottom-4',
  onPage = false,
}: {
  name: FilmName
  /** What the film shows, for someone who cannot see it. */
  label: string
  className?: string
  videoClassName?: string
  /** Where the pause button sits. */
  control?: string
  /** The button stands on the page itself and not on the film, so it follows the theme. */
  onPage?: boolean
}) {
  const f = FILMS[name]
  const box = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const reduced = useReducedMotion() ?? false
  const [near, setNear] = useState(false)
  const [small, setSmall] = useState(false)
  /** What the visitor asked for. null: nothing yet, so the film decides by the rules above. */
  const [wish, setWish] = useState<'play' | 'pause' | null>(null)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    const el = box.current
    if (!el) return
    setSmall(!!f.small && window.innerWidth < 900)
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && (setNear(true), io.disconnect()), { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [f.small])

  useEffect(() => {
    const el = box.current
    const v = video.current
    if (!el || !v || !near) return
    let seen = false
    const settle = () => {
      const wanted = wish === 'play' || (wish === null && !reduced && !driven())
      if (wanted && seen && document.visibilityState === 'visible') void v.play().catch(() => setPlaying(false))
      else v.pause()
    }
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; settle() }, { threshold: 0.25 })
    io.observe(el)
    document.addEventListener('visibilitychange', settle)
    return () => {
      io.disconnect()
      document.removeEventListener('visibilitychange', settle)
    }
  }, [near, reduced, wish])

  const stem = `/film/${name}${small ? '-960' : ''}`
  return (
    <div ref={box} className={cn('relative', className)}>
      <video
        ref={video}
        key={stem}
        muted
        loop
        playsInline
        preload="none"
        poster={`/film/${name}.webp`}
        width={f.w}
        height={f.h}
        aria-label={label}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        className={cn('block h-full w-full', videoClassName)}
      >
        {near && (
          <>
            <source src={`${stem}.webm`} type="video/webm" />
            <source src={`${stem}.mp4`} type="video/mp4" />
          </>
        )}
      </video>
      <button
        type="button"
        onClick={() => setWish(playing ? 'pause' : 'play')}
        aria-label={playing ? 'Pause the film' : 'Play the film'}
        className={cn(
          'absolute z-10 grid h-11 w-11 place-items-center rounded-full backdrop-blur-md transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          onPage ? 'bg-foreground/[0.08] text-foreground hover:bg-foreground/[0.15]' : 'bg-ink/[0.07] text-ink hover:bg-ink/[0.14]',
          control,
        )}
      >
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" className="translate-x-px" />}
      </button>
    </div>
  )
}
