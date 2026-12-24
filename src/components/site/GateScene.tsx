import { useCallback, useEffect, useRef, useState } from 'react'
import { animate, motion, useInView, useMotionValue, useTransform } from 'framer-motion'
import { EASE_ENTER, EASE_GLIDE, driven, useReducedMotion } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { type Answer } from './Flood'
import { OwlSwitch, type OwlPose } from './Owl'
import { Coin, Rail } from './Rail'
import { RingPictures, type RingTone } from './Ring'

/*
 * The product, as one thing you can press.
 *
 * Three tokens stand on the rail: three payments an agent could make. Press one and it rolls
 * into the gate, the owl looks down at it, and the ring, the owl and the words on the gate all
 * give the same one of three answers. A good payee's token rolls on through. A doubtful one
 * waits in the window. A bad one rolls back where it came from.
 *
 * It is an illustration, not a live read, and it says so ("made-up data"). The three answers
 * and their reasons are printed under the tokens from the first paint, so nobody has to press
 * or wait to read them, and the saved page, a crawler and a screen reader get all of it.
 *
 * It goes round by itself while it is on screen, with a rest after the third answer. Pressing a
 * token takes over at any moment, and some seconds later the round goes on. For a visitor who
 * asked for less motion nothing moves by itself: the answer simply changes when a token is pressed.
 *
 * Everything is placed in "plate units", the pixels of the picture the parts were cut from, and
 * scaled by one CSS length, --u, which the page around it sets.
 */
type Phase = 'rest' | 'roll' | 'look' | 'answer'

const EXAMPLES: readonly { answer: Answer; title: string; reason: string; text: string; lit: string }[] = [
  { answer: 'ok', title: 'OK to pay', reason: 'Paid by many wallets for over a year.', text: 'text-ok', lit: 'text-[#4ade9f]' },
  { answer: 'careful', title: 'Be careful', reason: 'Only 3 days old. A person should look.', text: 'text-warn', lit: 'text-[#fbbf24]' },
  { answer: 'stop', title: "Don't pay", reason: 'This address is flagged.', text: 'text-danger', lit: 'text-[#ff8f8f]' },
]

const POSES: readonly OwlPose[] = ['neutral', 'down', 'ok', 'careful', 'stop']
const u = (n: number) => `calc(${n} * var(--u))`

/** Seconds each step holds. The answer is the longest because it is the one to read. */
const LOOK = 1
const READ = 2.3
const LEAD_IN_MS = 1000
/** The quiet between two rounds, and after an answer the visitor asked for. */
const REST = 5

export default function GateScene({ className, onAnswer }: { className?: string; /** Told which answer the gate is giving, and null when it gives none. */ onAnswer?: (answer: Answer | null) => void }) {
  const stage = useRef<HTMLDivElement>(null)
  const origin = useRef<HTMLSpanElement>(null)
  const spots = useRef<(HTMLSpanElement | null)[]>([])
  const reduced = useReducedMotion() ?? false
  // A third is enough: on a phone held sideways more of it is never in the window at once.
  const seen = useInView(stage, { amount: 0.35 })
  const near = useInView(stage, { amount: 0.15 })

  const [phase, setPhase] = useState<Phase>('rest')
  const [active, setActive] = useState<number | null>(null)
  const [away, setAway] = useState<number | null>(null)
  /** round: it goes by itself. hand: the visitor pressed a token. */
  const [mode, setMode] = useState<'idle' | 'round' | 'hand'>('idle')

  const x = useMotionValue(-4000)
  const radius = useRef(60)
  const rotate = useTransform(x, (v) => (v / radius.current) * (180 / Math.PI))
  const clock = useMotionValue(0)
  const run = useRef(0)
  const moving = useRef<ReturnType<typeof animate> | null>(null)

  /** Where a token starts: its own place on the rail, or the left edge where they stand elsewhere. */
  const startOf = useCallback((i: number) => {
    const o = origin.current?.getBoundingClientRect()
    const s = spots.current[i]?.getBoundingClientRect()
    if (!o) return -600
    radius.current = Math.max(20, (stage.current ? parseFloat(getComputedStyle(origin.current!).width) : 160) / 2)
    const onRail = s && Math.abs(s.bottom - o.bottom) < 40
    return onRail ? s.left + s.width / 2 - (o.left + o.width / 2) : -(o.left + o.width * 1.2)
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

  /** One payment, from its place on the rail to its answer. Resolves false when another took over. */
  const check = useCallback(
    async (i: number, still: boolean): Promise<boolean> => {
      const id = ++run.current
      moving.current?.stop()
      const mine = () => id === run.current
      const e = EXAMPLES[i]
      setActive(i)
      if (still) {
        // Nothing rolls: the token is in the window and the answer is there.
        x.set(0)
        setAway(i)
        setPhase('answer')
        await wait(READ)
        return mine()
      }
      setPhase('roll')
      setAway(i)
      const from = startOf(i)
      x.set(from)
      await roll(0, Math.min(1.5, 0.75 + Math.abs(from) / 1500))
      if (!mine()) return false
      setPhase('look')
      await wait(LOOK)
      if (!mine()) return false
      setPhase('answer')
      await wait(e.answer === 'ok' ? 0.9 : e.answer === 'stop' ? 1.1 : READ)
      if (!mine()) return false
      if (e.answer === 'ok') {
        const o = origin.current?.getBoundingClientRect()
        await roll(o ? window.innerWidth - o.left + 40 : 900, 1.25, [0.5, 0, 0.75, 0.4] as unknown as typeof EASE_GLIDE)
      } else {
        await roll(from, e.answer === 'stop' ? 1 : 1.3, e.answer === 'stop' ? EASE_ENTER : EASE_GLIDE)
      }
      if (!mine()) return false
      setAway(null)
      x.set(-4000)
      await wait(e.answer === 'careful' ? 0.3 : 0.9)
      return mine()
    },
    [roll, startOf, wait, x],
  )

  const rest = useCallback(() => {
    setPhase('rest')
    setActive(null)
    setAway(null)
    x.set(-4000)
  }, [x])

  const goRound = useCallback(async () => {
    setMode('round')
    for (;;) {
      for (let i = 0; i < EXAMPLES.length; i++) if (!(await check(i, false))) return
      rest()
      const id = run.current
      await wait(REST)
      if (id !== run.current) return
    }
  }, [check, rest, wait])

  // By itself, a moment after it is well on screen.
  useEffect(() => {
    if (mode !== 'idle' || !seen || reduced || driven()) return
    const id = window.setTimeout(() => void goRound(), LEAD_IN_MS)
    return () => window.clearTimeout(id)
  }, [mode, seen, reduced, goRound])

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
  }, [near, mode, phase])

  useEffect(
    () => () => {
      run.current++
      moving.current?.stop()
    },
    [],
  )

  const press = async (i: number) => {
    setMode('hand')
    if (!(await check(i, reduced)) || reduced) return
    rest()
    const id = run.current
    await wait(REST)
    if (id === run.current) void goRound()
  }

  const now = active === null ? null : EXAMPLES[active]
  const answered = phase === 'answer' && now
  const given = answered ? now.answer : null
  useEffect(() => onAnswer?.(given), [given, onAnswer])
  const pose: OwlPose = answered ? now.answer : phase === 'rest' ? 'neutral' : 'down'
  const tone: RingTone = answered ? now.answer : 'violet'
  const words = answered ? now.title : phase === 'look' ? 'Checking' : phase === 'roll' ? 'Who gets it?' : 'Press a token'

  return (
    <div ref={stage} role="group" aria-label="Example: three payments, each checked before it is sent" className={cn('gate-scene', className)}>
      <Rail height={u(38)} className="gate-scene-rail absolute inset-x-0" />

      {/* Everything that belongs to the gate hangs from this point: the middle of the gate, on the rail. */}
      <div className="gate-scene-origin pointer-events-none absolute">
        <span aria-hidden="true" className="absolute rounded-full bg-disc" style={{ left: u(-240), width: u(480), top: u(-706), height: u(480) }} />

        {/* The token on its way: behind the gate, on the rail. */}
        <motion.span aria-hidden="true" className="absolute z-[1] block" style={{ left: u(-80), top: u(-154), width: u(160), height: u(160), x, opacity: away === null ? 0 : 1 }}>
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
          aria-hidden="true"
          width={1980}
          height={1150}
          fetchPriority="high"
          draggable={false}
          className="absolute z-[2] block max-w-none select-none"
          style={{ left: u(-395.6), top: u(-368), width: u(792), height: 'auto' }}
        />

        {/* The same token seen through the window. */}
        <span aria-hidden="true" className="absolute z-[3] block overflow-hidden rounded-full" style={{ left: u(-99), top: u(-172.5), width: u(198), height: u(198) }}>
          <motion.span className="absolute block" style={{ left: u(19), top: u(18.5), width: u(160), height: u(160), x, opacity: away === null ? 0 : 1 }}>
            <motion.span className="absolute inset-0 block" style={{ rotate, opacity: 1 }}>
              <Coin eager className="h-full w-full" />
            </motion.span>
            <span className="absolute inset-0 rounded-full bg-[linear-gradient(to_bottom,rgba(15,26,38,0.42),transparent_42%)]" />
          </motion.span>
        </span>
        <span ref={origin} data-window aria-hidden="true" className="pointer-events-none absolute" style={{ left: u(-80), top: u(-154), width: u(160), height: u(160) }} />

        <span aria-hidden="true" className="absolute z-[4] block" style={{ left: u(-131.2), top: u(-204.8), width: u(262.8), height: u(262.8) }}>
          {phase === 'look' && <span key={`look-${active}`} className="gate-look absolute inset-[1%] rounded-full" />}
          <RingPictures tone={tone} sizes="260px" eager />
        </span>

        <span className="absolute z-[5] block" style={{ left: u(-201.4), top: u(-689), width: u(402.9) }}>
          <OwlSwitch pose={pose} poses={POSES} eager className="w-full" />
        </span>

        {/* The words on the gate. */}
        <span className="absolute z-[5] grid place-items-center text-center" style={{ left: u(-190), top: u(-320), width: u(380), height: u(108) }}>
          <span
            key={words}
            className={cn('gate-words font-semibold leading-none tracking-[-0.03em]', answered ? now.lit : 'text-cream/85')}
            style={{ fontSize: answered ? u(50) : u(34) }}
          >
            {words}
          </span>
        </span>
        <span className="sr-only" role="status">
          {answered && mode === 'hand' ? `${now.title}. ${now.reason}` : ''}
        </span>
      </div>

      {/* The three payments. On a wide screen they stand on the rail; on a phone, in a row under it. */}
      <ol className="gate-scene-tokens">
        {EXAMPLES.map((e, i) => (
          <li key={e.answer}>
            <button type="button" onClick={() => void press(i)} aria-pressed={active === i} className="group block w-full rounded-[20px] text-left focus-visible:outline-hidden">
              <span className="gate-scene-token relative block">
                <span ref={(el) => { spots.current[i] = el }} className="gate-scene-coin relative block rounded-full group-focus-visible:ring-4 group-focus-visible:ring-ring">
                  <span className="absolute bottom-[-3%] left-[14%] h-[7%] w-[72%] rounded-[50%] bg-black/30 blur-[5px] transition-opacity duration-200" style={{ opacity: away === i ? 0 : 1 }} />
                  <span
                    className={cn(
                      'absolute inset-0 rounded-full border-2 border-dashed border-foreground/25 transition-opacity duration-200',
                      away === i ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  <span
                    className="absolute inset-0 rounded-full transition-[opacity,rotate,translate] duration-300 ease-[var(--ease-enter)] group-hover:[rotate:14deg] group-hover:[translate:5%_0] motion-reduce:transition-none"
                    style={{ opacity: away === i ? 0 : 1 }}
                  >
                    <Coin eager className="h-full w-full" />
                  </span>
                </span>
              </span>
              <span className="gate-scene-label block">
                <span className={cn('block text-sub font-semibold leading-tight', e.text)}>{e.title}</span>
                <span className="mt-1.5 block max-w-[30ch] text-small leading-snug text-foreground/80">{e.reason}</span>
                <span className="sr-only">Play this example.</span>
              </span>
            </button>
          </li>
        ))}
      </ol>

      <p className="gate-scene-control flex items-center text-small text-foreground/90">Example, made-up data</p>
    </div>
  )
}
