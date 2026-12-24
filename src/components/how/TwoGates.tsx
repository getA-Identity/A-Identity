import { useEffect, useRef, useState } from 'react'
import { animate, AnimatePresence, motion, useInView, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import { DUR, EASE_ENTER, EASE_GLIDE, driven } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { type Answer } from '../site/Flood'
import { type OwlPose } from '../site/Owl'
import { Coin } from '../site/Rail'
import { type RingTone } from '../site/Ring'
import { GateBlock, u } from './GateBlock'

/**
 * The whole product in one picture: two gates in a row on one rail.
 *
 * The light gate is the limit a company already has, and every payment here gets through it. The
 * dark one is ours and asks the other question. That is the point of the picture: all three
 * payments are inside the limit, and only one of them should go out by itself.
 *
 * A payment comes up out of the light gate as a slip of paper, its token rolls through the first
 * window and stops in the second. OK goes on to the right; the other two go back, because the
 * money has not left. It goes round while it is on screen. The saved page, a program and a
 * visitor who asked for less motion get one payment, complete and still.
 */
type Pay = { id: string; sum: string; what: string; answer: Answer; why: string }

const PAYS: readonly Pay[] = [
  { id: 'research', sum: '$12.00', what: 'for research data', answer: 'careful', why: 'First seen 3 days ago' },
  { id: 'weather', sum: '$0.40', what: 'for a weather report', answer: 'ok', why: 'Paid by many for a year' },
  { id: 'ads', sum: '$48.00', what: 'for ad credits', answer: 'stop', why: 'This address is flagged' },
]
const SAID: Record<Answer, { words: string; lit: string }> = {
  ok: { words: 'OK to pay', lit: 'text-[#4ade9f]' },
  careful: { words: 'Be careful', lit: 'text-[#fbbf24]' },
  stop: { words: "Don't pay", lit: 'text-[#ff8f8f]' },
}
const POSES: readonly OwlPose[] = ['neutral', 'down', 'ok', 'careful', 'stop']
const RINGS: readonly RingTone[] = ['violet', 'ok', 'careful', 'stop']
/** From the middle of the first gate to the middle of the second, and the frame around both. */
const FIRST = 202
const SECOND = 628

type Show = { i: number; within: boolean; who: 'idle' | 'looking' | Answer; slip: boolean }
const still = (i: number): Show => ({ i, within: true, who: PAYS[i].answer, slip: true })

function Token({ x, rotate, at }: { x: ReturnType<typeof useMotionValue<number>>; rotate: ReturnType<typeof useTransform<number, number>>; at: 'rail' | 'window' }) {
  return (
    <motion.span className="absolute block" style={{ ...(at === 'rail' ? { left: u(-80), top: u(-154) } : { left: u(19), top: u(18.5) }), width: u(160), height: u(160), x, opacity: 1 }}>
      {at === 'rail' && <span className="absolute bottom-[-3%] left-[14%] h-[7%] w-[72%] rounded-[50%] bg-black/35 blur-[4px]" />}
      <motion.span className="absolute inset-0 block" style={{ rotate, opacity: 1 }}>
        <Coin eager className="h-full w-full" />
      </motion.span>
      {at === 'window' && <span className="absolute inset-0 rounded-full bg-[linear-gradient(to_bottom,rgba(15,26,38,0.42),transparent_42%)]" />}
    </motion.span>
  )
}

export default function TwoGates() {
  const room = useRef<HTMLDivElement>(null)
  const first = useRef<HTMLSpanElement>(null)
  const second = useRef<HTMLSpanElement>(null)
  const seen = useInView(room, { amount: 0.5 })
  const reduced = useReducedMotion() ?? false
  const [awake, setAwake] = useState(true)
  const [show, setShow] = useState<Show>(() => still(0))
  const at = useRef(0)
  const radius = useRef(46)
  const apart = useRef(245)
  /** The token, in pixels from the middle of our window. */
  const x = useMotionValue(0)
  const rotate = useTransform(x, (v) => (v / radius.current) * (180 / Math.PI))
  const inFirst = useTransform(x, (v) => v + apart.current)

  useEffect(() => {
    const look = () => setAwake(document.visibilityState === 'visible')
    look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])

  useEffect(() => {
    if (!seen || !awake || reduced || driven()) return
    let off = false
    let timer = 0
    let run: ReturnType<typeof animate> | undefined
    const wait = (ms: number) => new Promise<void>((done) => (timer = window.setTimeout(done, ms)))
    const roll = async (to: number, seconds: number, ease = EASE_GLIDE) => {
      run = animate(x, to, { duration: seconds, ease })
      await run
    }
    const round = async () => {
      setShow(still(at.current))
      x.set(0)
      await wait(2600)
      while (!off) {
        const a = first.current?.getBoundingClientRect()
        const b = second.current?.getBoundingClientRect()
        if (!a || !b) return
        radius.current = Math.max(12, b.width / 2)
        apart.current = b.left - a.left
        const left = -(b.right + 8)
        const right = window.innerWidth - b.left + 8
        setShow((s) => ({ ...s, slip: false }))
        if (PAYS[at.current].answer === 'ok') await roll(right, 1, [0.5, 0, 0.75, 0.4])
        else await roll(left, 1.25, EASE_ENTER)
        if (off) return
        at.current = (at.current + 1) % PAYS.length
        x.set(left)
        setShow({ i: at.current, within: false, who: 'idle', slip: true })
        await wait(420)
        if (off) return
        await roll(-apart.current, 1.15)
        if (off) return
        setShow((s) => ({ ...s, within: true }))
        await wait(720)
        if (off) return
        setShow((s) => ({ ...s, who: 'looking' }))
        await roll(0, 0.85)
        if (off) return
        await wait(620)
        if (off) return
        setShow((s) => ({ ...s, who: PAYS[at.current].answer }))
        await wait(3600)
      }
    }
    void round()
    return () => {
      off = true
      run?.stop()
      window.clearTimeout(timer)
    }
  }, [seen, awake, reduced, x])

  const p = PAYS[show.i]
  const answered = show.who !== 'idle' && show.who !== 'looking'
  const said = answered ? SAID[p.answer] : { words: show.who === 'looking' ? 'Checking' : 'Who?', lit: 'text-cream/85' }

  return (
    <div ref={room} className="two-gates stage-rise">
      <p className="sr-only">
        A picture of two gates. Three payments come along, and all three are inside the spending limit, so the first gate lets them through. The second gate looks at who gets the money. The first receiver was first seen 3 days ago: be careful. The second has been paid by many for a year: OK
        to pay. The third is a flagged address: don&apos;t pay. Example, made-up data.
      </p>
      <div aria-hidden="true" className="two-gates-in">
        {/* The slip stands in the light gate like paper in a printer: it comes up and goes down behind it. */}
        <span className="slip-room" style={{ left: u(FIRST - 150) }}>
          <AnimatePresence initial={false}>
            {show.slip && (
              <motion.span
                key={p.id}
                className="slip"
                initial={{ y: '104%' }}
                animate={{ y: 0, transition: { duration: DUR.block, ease: EASE_ENTER } }}
                exit={{ y: '104%', transition: { duration: 0.4, ease: [0.5, 0, 0.9, 0.6] } }}
              >
                <span className="slip-small">An agent pays</span>
                <span className="slip-sum">{p.sum}</span>
                <span className="slip-small">{p.what}</span>
              </motion.span>
            )}
          </AnimatePresence>
        </span>

        <span className="gate-foot z-[1]" style={{ left: u(SECOND) }}>
          <Token x={x} rotate={rotate} at="rail" />
          <span ref={second} className="absolute" style={{ left: u(-80), top: u(-154), width: u(160), height: u(160) }} />
        </span>
        <span className="gate-foot" style={{ left: u(FIRST) }}>
          <span ref={first} className="absolute" style={{ left: u(-80), top: u(-154), width: u(160), height: u(160) }} />
          <GateBlock
            light
            eager
            ring={show.within ? 'ok' : 'ink'}
            rings={['ink', 'ok']}
            words={
              <span key={String(show.within)} className={cn('gate-words gate-say', show.within ? 'text-[#046b4c]' : 'text-ink')}>
                {show.within ? 'Within limits' : 'How much?'}
              </span>
            }
          >
            <Token x={inFirst} rotate={rotate} at="window" />
          </GateBlock>
        </span>
        <span className="gate-foot" style={{ left: u(SECOND) }}>
          <GateBlock
            eager
            ring={answered ? p.answer : 'violet'}
            rings={RINGS}
            pose={answered ? p.answer : show.who === 'looking' ? 'down' : 'neutral'}
            poses={POSES}
            words={
              <>
                <span key={said.words} className={cn('gate-words gate-say', said.lit)}>
                  {said.words}
                </span>
                {answered && <span className="gate-words gate-why">{p.why}</span>}
              </>
            }
          >
            <Token x={x} rotate={rotate} at="window" />
          </GateBlock>
        </span>
      </div>
    </div>
  )
}
