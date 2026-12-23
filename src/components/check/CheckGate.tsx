import { useEffect, useRef } from 'react'
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import { EASE_ENTER, EASE_GLIDE } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { type GateState } from '../site/Gate'
import { OwlSwitch, type OwlPose } from '../site/Owl'
import { Coin } from '../site/Rail'
import { RingPictures, type RingTone } from '../site/Ring'

/**
 * The gate of the check pages. The same picture and the same states as components/site/Gate, with
 * one thing more: the token does not come from nowhere. It starts at the example that was pressed,
 * or drops onto the rail where a typed address lands, and a refused one goes back there.
 *
 * It only shows the state the page hands it, so the picture can never say more than the answer.
 */
const SHOW: Record<GateState, { pose: OwlPose; tone: RingTone; lit: string }> = {
  idle: { pose: 'neutral', tone: 'violet', lit: 'text-cream/85' },
  looking: { pose: 'down', tone: 'violet', lit: 'text-cream/85' },
  ok: { pose: 'ok', tone: 'ok', lit: 'text-[#4ade9f]' },
  careful: { pose: 'careful', tone: 'careful', lit: 'text-[#fbbf24]' },
  stop: { pose: 'stop', tone: 'stop', lit: 'text-[#ff8f8f]' },
  unknown: { pose: 'thinking', tone: 'violet', lit: 'text-cream' },
  error: { pose: 'resting', tone: 'violet', lit: 'text-cream/85' },
}
const POSES: readonly OwlPose[] = ['neutral', 'down', 'ok', 'careful', 'stop', 'thinking', 'resting']
const u = (n: number) => `calc(${n} * var(--u))`
const GONE = -4000

export function CheckGate({
  state,
  words,
  run,
  spot,
  onAway,
}: {
  state: GateState
  words: string
  /** Changes with every new check, so a second one starts a second token. */
  run: number
  /** Where this token starts: an element on the rail, or null for the left edge of the window. */
  spot: () => { el: HTMLElement; dropped: boolean } | null
  /** True while the token is away from its place. */
  onAway: (away: boolean) => void
}) {
  const s = SHOW[state]
  const origin = useRef<HTMLSpanElement>(null)
  const reduced = useReducedMotion() ?? false
  const x = useMotionValue(GONE)
  const y = useMotionValue(0)
  const shown = useMotionValue(1)
  const radius = useRef(60)
  const rotate = useTransform(x, (v) => (v / radius.current) * (180 / Math.PI))
  const from = useRef({ x: GONE, dropped: false })
  const parts = useRef({ spot, onAway })
  useEffect(() => {
    parts.current = { spot, onAway }
  })

  useEffect(() => {
    const o = origin.current?.getBoundingClientRect()
    if (!o) return
    radius.current = Math.max(12, o.width / 2)
    const moves: { stop: () => void }[] = []
    let over = false
    const play = (move: ReturnType<typeof animate>) => {
      moves.push(move)
      return move
    }
    const home = () => {
      x.set(GONE)
      parts.current.onAway(false)
    }
    const go = async () => {
      if (state === 'idle') return home()
      if (state === 'looking') {
        parts.current.onAway(true)
        if (reduced) return x.set(0)
        const start = parts.current.spot()
        const r = start?.el.getBoundingClientRect()
        // On a phone the examples are pills above the gate, not tokens on the rail.
        const onRail = !!r && r.width > 0 && Math.abs(r.bottom - o.bottom) < 40
        from.current = { x: onRail ? r.left + r.width / 2 - (o.left + o.width / 2) : -(o.right + 8), dropped: onRail && !!start?.dropped }
        x.set(from.current.x)
        if (from.current.dropped) {
          y.set(-44)
          shown.set(0)
          play(animate(shown, 1, { duration: 0.15 }))
          await play(animate(y, 0, { duration: 0.24, ease: EASE_ENTER }))
          if (over) return
        }
        await play(animate(x, 0, { duration: 0.85, ease: EASE_GLIDE }))
        return
      }
      if (state === 'careful' || state === 'unknown') {
        parts.current.onAway(true)
        if (reduced || x.get() === GONE) x.set(0)
        else if (x.get() !== 0) await play(animate(x, 0, { duration: 0.3, ease: EASE_ENTER }))
        return
      }
      if (reduced || x.get() === GONE) return home()
      if (x.get() !== 0 && state === 'ok') await play(animate(x, 0, { duration: 0.3, ease: EASE_ENTER }))
      if (over) return
      if (state === 'ok') await play(animate(x, window.innerWidth - o.left + 8, { duration: 1.1, delay: 0.7, ease: [0.5, 0, 0.75, 0.4] }))
      else await play(animate(x, from.current.x, { duration: 1.1, delay: 0.55, ease: EASE_ENTER }))
      // A refused token that was typed stays where it landed: it has no other place.
      if (!over && !(state !== 'ok' && from.current.dropped)) home()
    }
    void go()
    return () => {
      over = true
      for (const m of moves) m.stop()
      y.set(0)
      shown.set(1)
    }
  }, [state, run, reduced, x, y, shown])

  const token = (
    <motion.span className="absolute inset-0 block" style={{ rotate, opacity: 1 }}>
      <Coin eager className="h-full w-full" />
    </motion.span>
  )

  return (
    <div className="gate relative">
      <div className="absolute left-1/2" style={{ bottom: u(48) }}>
        <span aria-hidden="true" className="absolute rounded-full bg-disc" style={{ left: u(-236), width: u(472), top: u(-706), height: u(472) }} />
        <motion.span aria-hidden="true" className="absolute z-[1] block" style={{ left: u(-80), top: u(-154), width: u(160), height: u(160), x, y, opacity: shown }}>
          <span className="absolute bottom-[-3%] left-[14%] h-[7%] w-[72%] rounded-[50%] bg-black/35 blur-[4px]" />
          {token}
        </motion.span>
        <img
          src="/scene/gate-792.webp"
          srcSet="/scene/gate-792.webp 792w, /scene/gate-1584.webp 1584w"
          sizes="640px"
          alt=""
          aria-hidden="true"
          width={1980}
          height={1150}
          draggable={false}
          className="absolute z-[2] block max-w-none select-none"
          style={{ left: u(-395.6), top: u(-368), width: u(792), height: 'auto' }}
        />
        <span aria-hidden="true" className="absolute z-[3] block overflow-hidden rounded-full" style={{ left: u(-99), top: u(-172.5), width: u(198), height: u(198) }}>
          <motion.span className="absolute block" style={{ left: u(19), top: u(18.5), width: u(160), height: u(160), x, opacity: 1 }}>
            {token}
            <span className="absolute inset-0 rounded-full bg-[linear-gradient(to_bottom,rgba(15,26,38,0.42),transparent_42%)]" />
          </motion.span>
        </span>
        <span ref={origin} aria-hidden="true" className="pointer-events-none absolute" style={{ left: u(-80), top: u(-154), width: u(160), height: u(160) }} />
        <span aria-hidden="true" className="absolute z-[4] block" style={{ left: u(-131.2), top: u(-204.8), width: u(262.8), height: u(262.8) }}>
          {state === 'looking' && <span className="gate-look gate-look-on absolute inset-[1%] rounded-full" />}
          <RingPictures tone={s.tone} sizes="210px" eager />
        </span>
        <span className="absolute z-[5] block" style={{ left: u(-201.4), top: u(-689), width: u(402.9) }}>
          <OwlSwitch pose={s.pose} poses={POSES} eager className="w-full" />
        </span>
        {/* The page says the same in words, where a screen reader hears it. */}
        <span aria-hidden="true" className="absolute z-[5] grid place-items-center text-center" style={{ left: u(-190), top: u(-326), width: u(380), height: u(118) }}>
          <span key={words} className={cn('gate-words font-semibold leading-[1.02] tracking-[-0.03em] [text-wrap:balance]', s.lit)} style={{ fontSize: words.length > 12 ? u(42) : u(50), maxWidth: u(320) }}>
            {words}
          </span>
        </span>
      </div>
    </div>
  )
}
