import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { cn } from '../../lib/utils'
import Eyes from './Eyes'

/**
 * The A-Identity owl: one character, one pose per state.
 *
 * Every pose is cut to the same canvas with the feet on the same line and the body on the same
 * middle, so changing the answer changes the owl and never moves it. "pointing" is the one
 * exception, because a stretched wing needs a wider canvas.
 *
 *   neutral   at rest                     thinking  waiting, or not enough history
 *   ok        OK to pay, green eyes       down      looking at the token below it
 *   careful   be careful, amber eyes      pointing  here is the button
 *   stop      don't pay, red eyes         resting   nothing here, or something went wrong
 *
 * The answer is always written next to it as well: the owl never carries it alone.
 */
export type OwlPose = 'neutral' | 'ok' | 'careful' | 'stop' | 'thinking' | 'down' | 'pointing' | 'resting'

const CANVAS = { w: 1040, h: 940 }
const WIDE = { w: 1120, h: 940 }
const canvasOf = (pose: OwlPose) => (pose === 'pointing' ? WIDE : CANVAS)

const srcSet = (name: string, wide = false) => {
  const [a, b, c] = wide ? [280, 560, 1120] : [260, 520, 1040]
  return `/owl/${name}-${a}.webp ${a}w, /owl/${name}-${b}.webp ${b}w, /owl/${name}-${c}.webp ${c}w`
}

const LABEL: Record<OwlPose, string> = {
  neutral: 'The A-Identity owl',
  ok: 'The A-Identity owl with green eyes and a raised wing',
  careful: 'The A-Identity owl with amber eyes, its head tilted',
  stop: 'The A-Identity owl with red eyes, a wing held out to stop',
  thinking: 'The A-Identity owl looking up, thinking',
  down: 'The A-Identity owl looking down',
  pointing: 'The A-Identity owl pointing to the side',
  resting: 'The A-Identity owl resting',
}

function Picture({ pose, sizes, eager, alt }: { pose: OwlPose; sizes: string; eager?: boolean; alt: string }) {
  const c = canvasOf(pose)
  const wide = pose === 'pointing'
  return (
    <img
      src={`/owl/${pose}-${wide ? 560 : 520}.webp`}
      srcSet={srcSet(pose, wide)}
      sizes={sizes}
      width={c.w}
      height={c.h}
      alt={alt}
      draggable={false}
      decoding="async"
      loading={eager ? 'eager' : 'lazy'}
      className="block h-full w-full select-none"
    />
  )
}

/** Lids for the two poses that have closed-eye pictures. Everyone else keeps their eyes open. */
function Lids({ pose, sizes }: { pose: OwlPose; sizes: string }) {
  if (pose === 'neutral') return <span aria-hidden="true" className="owl-lids" />
  if (pose !== 'down') return null
  return (
    <img
      src="/owl/down-blink-520.webp"
      srcSet={srcSet('down-blink')}
      sizes={sizes}
      alt=""
      aria-hidden="true"
      draggable={false}
      loading="lazy"
      decoding="async"
      className="owl-curtain absolute inset-0 block h-full w-full select-none [clip-path:inset(0_0_100%_0)]"
    />
  )
}

export function Owl({
  pose = 'neutral',
  width,
  blink = true,
  decorative = false,
  eager = false,
  className,
  style,
}: {
  pose?: OwlPose
  /** Width of the canvas in px. The bird itself is about two thirds of it. */
  width?: number
  blink?: boolean
  /** True when the words beside it already say everything. */
  decorative?: boolean
  eager?: boolean
  className?: string
  style?: CSSProperties
}) {
  const c = canvasOf(pose)
  const sizes = width ? `${width}px` : '(min-width: 1024px) 420px, 60vw'
  return (
    <span
      className={cn('relative block', className)}
      style={{ ...(width ? { width } : {}), aspectRatio: `${c.w} / ${c.h}`, ...style }}
      {...(decorative ? { 'aria-hidden': true } : {})}
    >
      <Picture pose={pose} sizes={sizes} eager={eager} alt={decorative ? '' : LABEL[pose]} />
      {pose === 'neutral' && blink && <Eyes />}
      {blink && <Lids pose={pose} sizes={sizes} />}
    </span>
  )
}

/**
 * An owl that changes its answer. All the poses it can take sit on top of each other and only
 * the current one shows. A change is a small hop: the new owl is there at once and the old one
 * goes out behind it, so there is never a gap and never two half owls. The poses that are not
 * on show load after the page has settled.
 */
export function OwlSwitch({
  pose,
  poses,
  width,
  className,
  style,
  eager = false,
  blink = true,
}: {
  pose: OwlPose
  poses: readonly OwlPose[]
  width?: number
  className?: string
  style?: CSSProperties
  eager?: boolean
  blink?: boolean
}) {
  const [rest, setRest] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => setRest(true), 600)
    return () => window.clearTimeout(id)
  }, [])
  // The owl does not hop because the page opened, only because the answer changed.
  const first = useRef(pose)
  const [moved, setMoved] = useState(false)
  useEffect(() => {
    if (pose !== first.current) setMoved(true)
  }, [pose])
  const sizes = width ? `${width}px` : '(min-width: 1024px) 420px, 60vw'
  return (
    <span
      aria-hidden="true"
      className={cn('relative block', className)}
      style={{ ...(width ? { width } : {}), aspectRatio: `${CANVAS.w} / ${CANVAS.h}`, ...style }}
    >
      {poses.map((p) =>
        p === pose || rest ? (
          <span
            key={p}
            className={cn(
              'absolute inset-0',
              p === pose ? cn('z-[1]', moved && 'owl-hop') : 'opacity-0 transition-opacity duration-150 motion-reduce:transition-none',
            )}
          >
            {/* "pointing" has a wider canvas; shifted so its body stands where the others do. */}
            <span className={cn('absolute inset-y-0', p === 'pointing' ? 'left-[9.615%] w-[107.692%]' : 'inset-x-0')}>
              <Picture pose={p} sizes={sizes} eager={eager && p === pose} alt="" />
            </span>
            {blink && p === pose && p === 'neutral' && <Eyes />}
            {blink && p === pose && <Lids pose={p} sizes={sizes} />}
          </span>
        ) : null,
      )}
    </span>
  )
}

/**
 * An owl standing in front of its pale disc, like a moon coming up over the rail. The disc is
 * what lets the owl stand on a dark page: its brow and wings are the same dark blue as the
 * night theme. Put it directly above a Rail; the disc is cut off at the owl's feet.
 */
export function OwlOnDisc({ children, className, disc = 'w-[86%]' }: { children: React.ReactNode; className?: string; disc?: string }) {
  return (
    <span className={cn('relative block', className)}>
      <span aria-hidden="true" className="absolute inset-x-0 bottom-0 top-[-12%] overflow-hidden">
        <span className={cn('absolute left-1/2 top-[8%] aspect-square -translate-x-1/2 rounded-full bg-disc', disc)} />
      </span>
      {children}
    </span>
  )
}
