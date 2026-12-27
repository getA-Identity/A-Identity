import { useCallback, useEffect, useRef, useState } from 'react'
import { animate, motion, useInView, useMotionValue, useTransform } from 'framer-motion'
import { EASE_ENTER, EASE_GLIDE, driven, useReducedMotion } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { type Answer } from './Flood'
import { OwlSwitch, type OwlPose } from './Owl'
import { Coin, Rail } from './Rail'
import { RingPictures, type RingTone } from './Ring'

/*
 * The product, as one picture.
 *
 * One token is a payment an agent is about to make. It rolls along the rail into the gate, the
 * owl looks down at it, and the ring, the owl and the words on the gate give one of our three
 * answers. A good payee's token rolls on through. A doubtful one waits in the window and comes
 * back. A bad one is sent back where it came from. Then the next payment comes.
 *
 * It shows what the product does and nothing else: no receiver, no number and no reason is named
 * in it, so there is nothing here that could be taken for a read of real data, and nothing that
 * needs a note under it.
 *
 * It goes round by itself while it is on screen, with a rest after the third answer. For a
 * visitor who asked for less motion nothing moves: the gate names its three answers, and from
 * 1024 px the token stands on the rail beside it.
 *
 * Everything is placed in "plate units", the pixels of the picture the parts were cut from, and
 * scaled by one CSS length, --u, which the page around it sets.
 */
type Phase = 'rest' | 'roll' | 'look' | 'answer'

const ANSWERS: readonly { answer: Answer; title: string; lit: string }[] = [
  { answer: 'ok', title: 'OK to pay', lit: 'text-[#4ade9f]' },
  { answer: 'careful', title: 'Be careful', lit: 'text-[#fbbf24]' },
  { answer: 'stop', title: "Don't pay", lit: 'text-[#ff8f8f]' },
]

const POSES: readonly OwlPose[] = ['neutral', 'down', 'ok', 'careful', 'stop']
const u = (n: number) => `calc(${n} * var(--u))`

/** Seconds each step holds. The answer is the longest because it is the one to read. */
const LOOK = 0.8
const READ = 2.3
const LEAD_IN_MS = 400
/** The quiet between two rounds. */
const REST = 5

export default function GateScene({ className, onAnswer }: { className?: string; /** Told which answer the gate is giving, and null when it gives none. */ onAnswer?: (answer: Answer | null) => void }) {
  const stage = useRef<HTMLDivElement>(null)
  const origin = useRef<HTMLSpanElement>(null)
  const spot = useRef<HTMLSpanElement>(null)
  const gateWords = useRef<HTMLSpanElement>(null)
  const reduced = useReducedMotion() ?? false
  // The round starts when the words on the gate are on screen, because they carry the answer. A
  // third of the scene was not enough: on a short phone window that is the owl alone, and the
  // answer played under the edge of the screen. The token's window may still be under that edge.
  const seen = useInView(gateWords, { amount: 0.75 })
  const near = useInView(stage, { amount: 0.15 })

  const [phase, setPhase] = useState<Phase>('rest')
  const [active, setActive] = useState<number | null>(null)
  /** The token has left its place on the rail and is on its way. */
  const [away, setAway] = useState(false)
  const [going, setGoing] = useState(false)

  const x = useMotionValue(-4000)
  const radius = useRef(60)
  const rotate = useTransform(x, (v) => (v / radius.current) * (180 / Math.PI))
  const clock = useMotionValue(0)
  const run = useRef(0)
  const moving = useRef<ReturnType<typeof animate> | null>(null)

  /** Where the token starts: its place on the rail, or beyond the left edge where it has none. */
  const start = useCallback(() => {
    const o = origin.current?.getBoundingClientRect()
    const s = spot.current?.getBoundingClientRect()
    if (!o) return -600
    radius.current = Math.max(20, o.width / 2)
    return s && s.width > 0 ? s.left + s.width / 2 - (o.left + o.width / 2) : -(o.left + o.width * 1.2)
  }, [])

  const wait = useCallback(
    (seconds: number) => {
      clock.set(0)
      moving.current = animate(clock, 1, { duration: seconds, ease: 'linear' })
      return moving.current
    },
    [clock],
  )
  const roll = useCallback(
    (to: number, seconds: number, ease = EASE_GLIDE) => {
      moving.current = animate(x, to, { duration: seconds, ease })
      return moving.current
    },
    [x],
  )

  /** One payment, from its place on the rail to its answer. Resolves false when the scene was taken down. */
  const check = useCallback(
    async (i: number): Promise<boolean> => {
      const id = ++run.current
      moving.current?.stop()
      const mine = () => id === run.current
      const a = ANSWERS[i].answer
      setActive(i)
      setPhase('roll')
      setAway(true)
      const from = start()
      x.set(from)
      await roll(0, Math.min(1.5, 0.75 + Math.abs(from) / 1500))
      if (!mine()) return false
      setPhase('look')
      await wait(LOOK)
      if (!mine()) return false
      setPhase('answer')
      await wait(a === 'careful' ? READ : 1.7)
      if (!mine()) return false
      if (a === 'ok') {
        const o = origin.current?.getBoundingClientRect()
        await roll(o ? window.innerWidth - o.left + 40 : 900, 1.25, [0.5, 0, 0.75, 0.4] as unknown as typeof EASE_GLIDE)
      } else {
        await roll(from, a === 'stop' ? 1 : 1.3, a === 'stop' ? EASE_ENTER : EASE_GLIDE)
      }
      if (!mine()) return false
      setPhase('rest')
      setActive(null)
      setAway(false)
      x.set(-4000)
      await wait(1.1)
      return mine()
    },
    [roll, start, wait, x],
  )

  const goRound = useCallback(async () => {
    setGoing(true)
    for (;;) {
      for (let i = 0; i < ANSWERS.length; i++) if (!(await check(i))) return
      const id = run.current
      await wait(REST)
      if (id !== run.current) return
    }
  }, [check, wait])

  // By itself, a moment after it is well on screen.
  useEffect(() => {
    if (going || !seen || reduced || driven()) return
    const id = window.setTimeout(() => void goRound(), LEAD_IN_MS)
    return () => window.clearTimeout(id)
  }, [going, seen, reduced, goRound])

  // It holds while nobody can see it: scrolled away, or the tab is behind another.
  useEffect(() => {
    const settle = () => {
      const m = moving.current
      if (!m) return
      if (!near || document.visibilityState !== 'visible') m.pause()
      else m.play()
    }
    settle()
    document.addEventListener('visibilitychange', settle)
    return () => document.removeEventListener('visibilitychange', settle)
  }, [near, going, phase])

  useEffect(
    () => () => {
      run.current++
      moving.current?.stop()
    },
    [],
  )

  const now = active === null ? null : ANSWERS[active]
  const answered = phase === 'answer' && now
  const given = answered ? now.answer : null
  useEffect(() => onAnswer?.(given), [given, onAnswer])
  const pose: OwlPose = answered ? now.answer : phase === 'rest' ? 'neutral' : 'down'
  const tone: RingTone = answered ? now.answer : 'violet'
  const words = answered ? now.title : phase === 'look' ? 'Checking' : reduced ? "OK to pay, Be careful or Don't pay" : 'Who gets it?'

  return (
    <div
      ref={stage}
      role="img"
      aria-label="A payment rolls to the gate and gets one of three answers: OK to pay, Be careful or Don't pay."
      className={cn('gate-scene', className)}
    >
      <Rail height={u(38)} className="gate-scene-rail absolute inset-x-0" />

      {/* Everything that belongs to the gate hangs from this point: the middle of the gate, on the rail. */}
      <div aria-hidden="true" className="gate-scene-origin pointer-events-none absolute">
        <span className="absolute rounded-full bg-disc" style={{ left: u(-240), width: u(480), top: u(-706), height: u(480) }} />

        {/* The token on its way: behind the gate, on the rail. */}
        <motion.span className="absolute z-[1] block" style={{ left: u(-80), top: u(-154), width: u(160), height: u(160), x, opacity: away ? 1 : 0 }}>
          <span className="absolute bottom-[-3%] left-[14%] h-[7%] w-[72%] rounded-[50%] bg-black/35 blur-[5px]" />
          <motion.span className="absolute inset-0 block" style={{ rotate, opacity: 1 }}>
            <Coin eager className="h-full w-full" />
          </motion.span>
        </motion.span>

        <img
          src="/scene/gate-792.webp"
          srcSet="/scene/gate-792.webp 792w, /scene/gate-1584.webp 1584w"
          sizes="(min-width: 1024px) 760px, 100vw"
          alt=""
          width={1980}
          height={1150}
          fetchPriority="high"
          draggable={false}
          className="absolute z-[2] block max-w-none select-none"
          style={{ left: u(-395.6), top: u(-368), width: u(792), height: 'auto' }}
        />

        {/* The same token seen through the window. */}
        <span className="absolute z-[3] block overflow-hidden rounded-full" style={{ left: u(-99), top: u(-172.5), width: u(198), height: u(198) }}>
          <motion.span className="absolute block" style={{ left: u(19), top: u(18.5), width: u(160), height: u(160), x, opacity: away ? 1 : 0 }}>
            <motion.span className="absolute inset-0 block" style={{ rotate, opacity: 1 }}>
              <Coin eager className="h-full w-full" />
            </motion.span>
            <span className="absolute inset-0 rounded-full bg-[linear-gradient(to_bottom,rgba(15,26,38,0.42),transparent_42%)]" />
          </motion.span>
        </span>
        <span ref={origin} data-window className="pointer-events-none absolute" style={{ left: u(-80), top: u(-154), width: u(160), height: u(160) }} />

        <span className="absolute z-[4] block" style={{ left: u(-131.2), top: u(-204.8), width: u(262.8), height: u(262.8) }}>
          {phase === 'look' && <span key={`look-${active}`} className="gate-look absolute inset-[1%] rounded-full" />}
          <RingPictures tone={tone} sizes="260px" eager />
        </span>

        <span className="absolute z-[5] block" style={{ left: u(-201.4), top: u(-689), width: u(402.9) }}>
          <OwlSwitch pose={pose} poses={POSES} eager className="w-full" />
        </span>

        {/* The words on the gate. */}
        <span ref={gateWords} className="absolute z-[5] grid place-items-center text-center" style={{ left: u(-190), top: u(-320), width: u(380), height: u(108) }}>
          <span
            key={words}
            className={cn('gate-words font-semibold leading-none tracking-[-0.03em]', answered ? now.lit : 'text-cream/85')}
            style={{ fontSize: answered ? u(50) : u(34) }}
          >
            {words}
          </span>
        </span>
      </div>

      {/* The payment, waiting on the rail. A phone has no room for it beside the gate: there it comes in from the edge. */}
      <span ref={spot} aria-hidden="true" className="gate-scene-spot">
        <span className="absolute bottom-[-3%] left-[14%] h-[7%] w-[72%] rounded-[50%] bg-black/30 blur-[5px] transition-opacity duration-200" style={{ opacity: away ? 0 : 1 }} />
        <span className="absolute inset-0 transition-opacity duration-200" style={{ opacity: away ? 0 : 1 }}>
          <Coin eager className="h-full w-full" />
        </span>
      </span>
    </div>
  )
}
