import { type ReactNode } from 'react'
import { cn } from '../../lib/utils'

/**
 * The gate's round window. The one frame the brand has: whatever is inside it is what we are
 * looking at. Violet while it looks, and the colour of the answer once there is one.
 *
 * The four rings are the same picture in four colours, stacked. The new colour runs round the
 * ring from the top like a light being switched on, and the old one goes once it is covered, so
 * there is never a gap and no other colour shines through the edge. A plain fade would pass
 * through a fifth colour (violet and green meet in blue), and a colour here always means
 * something. The gate picture has no ring of its own for the same reason.
 *
 * The ring of the gate stands a little way inside the rail, so its lowest edge is cut off level.
 * `whole` is the same ring as a full circle, for the places where it hangs free.
 */
/** `ink` is a gate that is not ours: the limits a company already has (how/TwoGates). */
export type RingTone = 'violet' | 'ok' | 'careful' | 'stop' | 'ink'
const TONES: readonly RingTone[] = ['violet', 'ok', 'careful', 'stop']

export function RingPictures({ tone, tones = TONES, sizes = '320px', eager = false, whole = false }: { tone: RingTone; tones?: readonly RingTone[]; sizes?: string; eager?: boolean; whole?: boolean }) {
  const cut = whole ? '-whole' : ''
  return (
    <>
      {tones.map((t) => (
        <img
          key={t}
          src={`/scene/ring-${t}${cut}-263.webp`}
          srcSet={`/scene/ring-${t}${cut}-263.webp 263w, /scene/ring-${t}${cut}-526.webp 526w`}
          sizes={sizes}
          alt=""
          aria-hidden="true"
          draggable={false}
          decoding="async"
          loading={eager && t === 'violet' ? 'eager' : 'lazy'}
          data-on={t === tone || undefined}
          className="ring-tone pointer-events-none absolute inset-0 h-full w-full select-none"
        />
      ))}
    </>
  )
}

export function Ring({
  tone = 'violet',
  tones,
  children,
  className,
  windowClassName,
  sizes,
  whole,
}: {
  tone?: RingTone
  tones?: readonly RingTone[]
  children?: ReactNode
  className?: string
  windowClassName?: string
  sizes?: string
  whole?: boolean
}) {
  return (
    <span className={cn('relative isolate block aspect-square', className)}>
      <span className={cn('absolute inset-[11.5%] block overflow-hidden rounded-full bg-[#0f1a26] shadow-[inset_0_10px_24px_rgba(0,0,0,0.55)]', windowClassName)}>{children}</span>
      <RingPictures tone={tone} tones={tones ?? [tone]} sizes={sizes} whole={whole} />
    </span>
  )
}
