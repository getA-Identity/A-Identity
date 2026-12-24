import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { animate, motion, useMotionValue, useTransform } from 'framer-motion'
import { EASE_ENTER, EASE_GLIDE, useReducedMotion } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { OwlSwitch, type OwlPose } from './Owl'
import { Coin } from './Rail'
import { RingPictures, type RingTone } from './Ring'

/**
 * The gate with its owl, for a page that has a real answer to give.
 *
 * It is the scene from the home page with the script taken out: the page says what state it is
 * in and the gate shows it. While a check runs, the token has rolled in along the rail and the
 * owl looks down at it. A good answer lets the token through, a bad one sends it back, and
 * anything in between keeps it in the window. The words on the gate are the page's own, so the
 * picture can never say more than the result does.
 *
 * `seen` is for a payment that is only a record: somebody has paid already and nobody is asked
 * for an answer. The ring stays violet and the owl neutral, and the token rolls through.
 *
 * Stand it on a Rail: it hangs 48 units below the rail's top edge, like the real block does
 * (PageStage does this for you with prop={{ node: <Gate ... /> }}). One unit is --u.
 */
export type GateState = 'idle' | 'looking' | 'ok' | 'careful' | 'stop' | 'unknown' | 'error' | 'seen'

const SHOW: Record<GateState, { pose: OwlPose; tone: RingTone; words: string; lit: string }> = {
  idle: { pose: 'neutral', tone: 'violet', words: 'Who gets it?', lit: 'text-cream/85' },
  looking: { pose: 'down', tone: 'violet', words: 'Checking', lit: 'text-cream/85' },
  ok: { pose: 'ok', tone: 'ok', words: 'OK to pay', lit: 'text-[#4ade9f]' },
  careful: { pose: 'careful', tone: 'careful', words: 'Be careful', lit: 'text-[#fbbf24]' },
  stop: { pose: 'stop', tone: 'stop', words: "Don't pay", lit: 'text-[#ff8f8f]' },
  unknown: { pose: 'thinking', tone: 'violet', words: 'Not enough history yet', lit: 'text-cream' },
  error: { pose: 'resting', tone: 'violet', words: 'Could not check', lit: 'text-cream/85' },
  seen: { pose: 'neutral', tone: 'violet', words: 'In the public record', lit: 'text-cream' },
}
const POSES: readonly OwlPose[] = ['neutral', 'down', 'ok', 'careful', 'stop', 'thinking', 'resting']
const u = (n: number) => `calc(${n} * var(--u))`
/** Where the token is when it is nowhere. */
const GONE = -4000

export function Gate({
  state = 'idle',
  words,
  className,
  style,
  eager = true,
}: {
  state?: GateState
  /** What the gate says. Leave it out for the plain words of the state. */
  words?: string
  className?: string
  /** Set --u here to size it, for example { '--u': '0.6px' }. The class gate-size does it for a page header. */
  style?: CSSProperties
  eager?: boolean
}) {
  const said = words ?? SHOW[state].words
  // What the gate shows. It turns when the token is in its window and not before: a read can come
  // back in a fifth of a second, and a gate that has judged a token still on its way looks
  // broken. The page's own words do not wait for this.
  const [face, setFace] = useState({ state, said })
  const s = SHOW[face.state]
  const latest = useRef(said)
  const origin = useRef<HTMLSpanElement>(null)
  const reduced = useReducedMotion() ?? false
  const x = useMotionValue(GONE)
  const radius = useRef(50)
  const rotate = useTransform(x, (v) => (v / radius.current) * (180 / Math.PI))
  const inside = useRef(false)

  // The same state with other words: only the words change, nothing rolls.
  useEffect(() => {
    latest.current = said
    setFace((f) => (f.state === state && f.said !== said ? { state, said } : f))
  }, [state, said])

  useEffect(() => {
    const o = origin.current?.getBoundingClientRect()
    if (!o) return
    radius.current = Math.max(12, o.width / 2)
    const left = -(o.right + 8)
    const right = window.innerWidth - o.left + 8
    const turn = () => setFace({ state, said: latest.current })
    const leaves = state === 'ok' || state === 'seen' || state === 'stop'
    if (state === 'idle' || state === 'error') {
      inside.current = false
      x.set(GONE)
      turn()
      return
    }
    if (reduced) {
      // No rolling: the token is in the window while there is something to look at.
      x.set(leaves ? GONE : 0)
      turn()
      return
    }
    if (state === 'looking') turn()
    let run: ReturnType<typeof animate> | undefined
    let stopped = false
    const go = async () => {
      if (!inside.current) {
        // It rolls on from wherever it is. One that is gone, or already past, starts again.
        if (x.get() === GONE || x.get() > 0) x.set(left)
        run = animate(x, 0, { duration: Math.min(1.3, 0.6 + Math.abs(x.get()) / 1600), ease: EASE_GLIDE })
        await run
        if (stopped) return
        inside.current = true
      }
      turn()
      if (leaves) {
        inside.current = false
        run = animate(x, state === 'stop' ? left : right, { duration: 1.1, delay: 0.7, ease: state === 'stop' ? EASE_ENTER : [0.5, 0, 0.75, 0.4] })
        await run
        if (!stopped) x.set(GONE)
      }
    }
    void go()
    return () => {
      stopped = true
      run?.stop()
    }
  }, [state, reduced, x])

  return (
    <div className={cn('gate relative', className)} style={style}>
      <div className="pointer-events-none absolute left-1/2" style={{ bottom: u(48) }}>
        <span aria-hidden="true" className="absolute rounded-full bg-disc" style={{ left: u(-236), width: u(472), top: u(-706), height: u(472) }} />
        <motion.span aria-hidden="true" className="absolute z-[1] block" style={{ left: u(-80), top: u(-154), width: u(160), height: u(160), x, opacity: 1 }}>
          <span className="absolute bottom-[-3%] left-[14%] h-[7%] w-[72%] rounded-[50%] bg-black/35 blur-[4px]" />
          <motion.span className="absolute inset-0 block" style={{ rotate, opacity: 1 }}>
            <Coin className="h-full w-full" />
          </motion.span>
        </motion.span>
        <img
          src="/scene/gate-792.webp"
          srcSet="/scene/gate-792.webp 792w, /scene/gate-1584.webp 1584w"
          sizes="540px"
          alt=""
          aria-hidden="true"
          width={1980}
          height={1150}
          draggable={false}
          loading={eager ? 'eager' : 'lazy'}
          className="absolute z-[2] block max-w-none select-none"
          style={{ left: u(-395.6), top: u(-368), width: u(792), height: 'auto' }}
        />
        <span aria-hidden="true" className="absolute z-[3] block overflow-hidden rounded-full" style={{ left: u(-99), top: u(-172.5), width: u(198), height: u(198) }}>
          <motion.span className="absolute block" style={{ left: u(19), top: u(18.5), width: u(160), height: u(160), x, opacity: 1 }}>
            <motion.span className="absolute inset-0 block" style={{ rotate, opacity: 1 }}>
              <Coin className="h-full w-full" />
            </motion.span>
            <span className="absolute inset-0 rounded-full bg-[linear-gradient(to_bottom,rgba(15,26,38,0.42),transparent_42%)]" />
          </motion.span>
        </span>
        <span ref={origin} data-window aria-hidden="true" className="pointer-events-none absolute" style={{ left: u(-80), top: u(-154), width: u(160), height: u(160) }} />
        <span aria-hidden="true" className="absolute z-[4] block" style={{ left: u(-131.2), top: u(-204.8), width: u(262.8), height: u(262.8) }}>
          {face.state === 'looking' && <span className="gate-look gate-look-on absolute inset-[1%] rounded-full" />}
          <RingPictures tone={s.tone} sizes="180px" eager={eager} />
        </span>
        <span className="absolute z-[5] block" style={{ left: u(-201.4), top: u(-689), width: u(402.9) }}>
          <OwlSwitch pose={s.pose} poses={POSES} eager={eager} className="w-full" />
        </span>
        <span className="absolute z-[5] grid place-items-center text-center" style={{ left: u(-190), top: u(-326), width: u(380), height: u(118) }}>
          <span key={face.said} className={cn('gate-words font-semibold leading-[1.02] tracking-[-0.03em] [text-wrap:balance]', s.lit)} style={{ fontSize: face.said.length > 12 ? u(42) : u(50), maxWidth: u(330) }}>
            {face.said}
          </span>
        </span>
      </div>
    </div>
  )
}
