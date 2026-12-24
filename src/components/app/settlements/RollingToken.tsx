import { useEffect, useRef, type ReactNode } from 'react'
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import { EASE_GLIDE } from '../../../lib/motion'
import { cn } from '../../../lib/utils'
import { Coin } from '../../site/Rail'

/**
 * The token on a length of rail, standing at a real share of it: how much of today is spent,
 * how much of a budget is used, how far a job has come. When the share changes the token rolls
 * there, and it turns by exactly the way it has travelled.
 *
 * Put it in a relative box that stands on the rail. The box is the way it can go: at 0 the
 * token stands at the left edge, at 1 it touches the right one. It is only the picture; the
 * number is always written next to it.
 */
export function RollingToken({ at, size, beside, className }: { at: number; size: number; /** Words that travel with the token, on the side where there is room. */ beside?: ReactNode; className?: string }) {
  const way = useRef<HTMLSpanElement>(null)
  const width = useMotionValue(0)
  const share = useMotionValue(0)
  const reduced = useReducedMotion() ?? false
  const to = Math.min(1, Math.max(0, Number.isFinite(at) ? at : 0))
  const x = useTransform(share, (v) => `${v * 100}%`)
  const rotate = useTransform([share, width], ([s, w]: number[]) => ((s * w) / (size / 2)) * (180 / Math.PI))

  useEffect(() => {
    width.set(way.current?.offsetWidth ?? 0)
    if (reduced) {
      share.set(to)
      return
    }
    const run = animate(share, to, { duration: 0.7 + Math.abs(to - share.get()) * 0.7, ease: EASE_GLIDE })
    return () => run.stop()
  }, [to, reduced, share, width])

  const left = to > 0.5
  return (
    <span ref={way} className={cn('pointer-events-none absolute bottom-0 left-0 block', className)} style={{ right: size }}>
      <motion.span className="relative block w-full" style={{ x, opacity: 1, height: size }}>
        <motion.span aria-hidden="true" className="absolute left-0 top-0 block" style={{ width: size, height: size, rotate, opacity: 1 }}>
          <Coin size={size} eager className="h-full w-full" />
        </motion.span>
        {beside && (
          <span className="absolute top-1/2 block -translate-y-1/2 whitespace-nowrap" style={left ? { right: `calc(100% + 12px)` } : { left: size + 12 }}>
            {beside}
          </span>
        )}
      </motion.span>
    </span>
  )
}
