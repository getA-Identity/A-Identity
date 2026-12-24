import { type CSSProperties, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { OwlSwitch, type OwlPose } from '../site/Owl'
import { RingPictures, type RingTone } from '../site/Ring'

/**
 * A gate as a building block: the dark one is ours, the light one is whatever stands before it.
 *
 * It is the gate of the first screen without a script. It hangs on one point, the middle of its
 * foot where the rail's upper edge is, and everything is measured from there in --u, so two of
 * them can stand on one rail and share one token (TwoGates), and a small one can stand in a
 * block. What is seen in the window comes in as children.
 */
export const u = (n: number) => `calc(${n} * var(--u))`

export function GateBlock({
  light = false,
  ring = 'violet',
  rings,
  words,
  pose,
  poses,
  eager = false,
  children,
  className,
  style,
}: {
  light?: boolean
  ring?: RingTone
  rings?: readonly RingTone[]
  words?: ReactNode
  /** The owl on top. Without one the gate stands alone. */
  pose?: OwlPose
  poses?: readonly OwlPose[]
  eager?: boolean
  children?: ReactNode
  className?: string
  style?: CSSProperties
}) {
  const name = light ? 'gate-light' : 'gate'
  return (
    <span className={cn('pointer-events-none absolute block h-0 w-0', className)} style={style}>
      <img
        src={`/scene/${name}-792.webp`}
        srcSet={`/scene/${name}-792.webp 792w, /scene/${name}-1584.webp 1584w`}
        sizes="460px"
        alt=""
        aria-hidden="true"
        width={1980}
        height={1150}
        draggable={false}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className="absolute z-[2] block max-w-none select-none"
        style={{ left: u(-395.6), top: u(-368), width: u(792), height: 'auto' }}
      />
      <span aria-hidden="true" className="absolute z-[3] block overflow-hidden rounded-full" style={{ left: u(-99), top: u(-172.5), width: u(198), height: u(198) }}>
        {children}
      </span>
      <span aria-hidden="true" className="absolute z-[4] block" style={{ left: u(-131.2), top: u(-204.8), width: u(262.8), height: u(262.8) }}>
        <RingPictures tone={ring} tones={rings ?? [ring]} sizes="160px" eager={eager} />
      </span>
      {pose && (
        <span className="absolute z-[5] block" style={{ left: u(-201.4), top: u(-689), width: u(402.9) }}>
          <OwlSwitch pose={pose} poses={poses ?? [pose]} eager={eager} className="w-full" />
        </span>
      )}
      {words && (
        <span className="absolute z-[5] flex flex-col items-center justify-center text-center" style={{ left: u(-190), top: u(-334), width: u(380), height: u(122) }}>
          {words}
        </span>
      )}
    </span>
  )
}
