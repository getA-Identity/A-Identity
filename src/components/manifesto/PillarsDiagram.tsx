import { useEffect, useRef, useState } from 'react'
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import { Check, TriangleAlert, X } from 'lucide-react'
import { EASE_ENTER, EASE_GLIDE } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { Coin, Rail } from '../site/Rail'
import { RingPictures, type RingTone } from '../site/Ring'
import { GATE, PILLARS } from './content'

/**
 * The four pillars as the way one action takes, drawn on the rail: three questions stand
 * before the gate, the gate answers, and the receipt stands after it.
 *
 * The three answers under the rail are buttons. Press one and the token shows what it means: it
 * goes on to the receipt, it waits at the gate for a person, or it goes back. The sentences are
 * all in the page from the start, so nothing is only told by the movement.
 *
 * On a phone the same list runs down an upright rail and the gate shows the answer in its ring.
 */
type Answer = 'allow' | 'warn' | 'deny'

const ANSWERS: readonly { id: Answer; word: string; text: string; tone: RingTone; Icon: typeof Check; cls: string; lit: string }[] = [
  { id: 'allow', word: 'OK to pay', text: GATE.allow, tone: 'ok', Icon: Check, cls: 'text-ok', lit: 'text-[#4ade9f]' },
  { id: 'warn', word: 'Be careful', text: GATE.warn, tone: 'careful', Icon: TriangleAlert, cls: 'text-warn', lit: 'text-[#fbbf24]' },
  { id: 'deny', word: "Don't pay", text: GATE.deny, tone: 'stop', Icon: X, cls: 'text-danger', lit: 'text-[#ff8f8f]' },
]

const RADIUS = 42

export function PillarsDiagram() {
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [shown, setShown] = useState<Answer | null>(null)
  const reduced = useReducedMotion() ?? false
  const stage = useRef<HTMLDivElement>(null)
  const gate = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const x = useMotionValue(0)
  const rotate = useTransform(x, (v) => (v / RADIUS) * (180 / Math.PI))
  const [turn, setTurn] = useState(0)

  useEffect(() => {
    if (!answer) return
    const box = stage.current?.getBoundingClientRect()
    const g = gate.current?.getBoundingClientRect()
    const e = end.current?.getBoundingClientRect()
    if (!box || !g || !e) return
    const mid = (r: DOMRect) => r.left + r.width / 2 - box.left - RADIUS
    const last = answer === 'allow' ? mid(e) : answer === 'warn' ? mid(g) : 0
    // The token is only on the rail on a wide screen. Elsewhere the ring answers at once.
    const flat = getComputedStyle(stage.current as HTMLDivElement).getPropertyValue('--lies').trim() !== '1'
    if (reduced || flat) {
      x.set(last)
      setShown(answer)
      return
    }
    let stopped = false
    let run: ReturnType<typeof animate> | undefined
    const go = async () => {
      setShown(null)
      if (x.get() > mid(g) + 4) x.set(0)
      run = animate(x, mid(g), { duration: 1.25, ease: EASE_GLIDE })
      await run
      if (stopped) return
      setShown(answer)
      if (answer === 'warn') return
      run = animate(x, last, { duration: 0.95, delay: 0.55, ease: answer === 'allow' ? EASE_GLIDE : EASE_ENTER })
    }
    void go()
    return () => {
      stopped = true
      run?.stop()
    }
  }, [answer, turn, reduced, x])

  const now = ANSWERS.find((a) => a.id === shown)

  return (
    <div>
      <div ref={stage} className="pillars">
        <ol className="pillars-row">
          <li className="pillars-action">
            <span className="block text-[17px] font-medium leading-tight">An action is requested.</span>
          </li>
          {PILLARS.slice(0, 3).map((p, i) => (
            <Pillar key={p.title} p={p} rise={i} />
          ))}
          <li className="pillars-stop">
            <div ref={gate} className="pillars-gate">
              <p className="px-5 pt-7 text-center">
                <span className="block text-[15px] text-cream/75">{GATE.label}</span>
                <span key={now?.word ?? 'idle'} className={cn('gate-words mt-1.5 block text-[2rem] font-semibold leading-[1.05] tracking-[-0.03em]', now ? now.lit : 'text-cream')}>
                  {now?.word ?? 'Three answers'}
                </span>
              </p>
              <span aria-hidden="true" className="pillars-ring">
                <span className="absolute inset-[11.5%] block overflow-hidden rounded-full bg-[#0f1a26] shadow-[inset_0_10px_24px_rgba(0,0,0,0.55)]" />
                <span className="absolute inset-[20%] block lg:hidden">
                  <Coin className="h-full w-full" />
                </span>
                <RingPictures tone={now?.tone ?? 'violet'} sizes="180px" />
              </span>
            </div>
          </li>
          <Pillar p={PILLARS[3]} rise={1} boxRef={end} />
        </ol>
        <motion.span aria-hidden="true" className="pillars-token" style={{ x, opacity: 1 }}>
          <span className="absolute bottom-[-2%] left-[14%] h-[7%] w-[72%] rounded-[50%] bg-black/35 blur-[4px]" />
          <motion.span className="relative block h-full w-full" style={{ rotate, opacity: 1 }}>
            <Coin size={84} className="h-full w-full" />
          </motion.span>
        </motion.span>
        <Rail height={20} className="pillars-rail ml-[calc(50%-50vw)] w-screen" />
      </div>

      <p id="press-an-answer" className="mt-10 text-[17px] text-foreground/75 lg:mt-12">
        Press an answer to see what happens to the action.
      </p>
      <div role="group" aria-labelledby="press-an-answer" className="mt-4 grid gap-3 lg:grid-cols-3 lg:gap-5">
        {ANSWERS.map((a) => (
          <button
            key={a.id}
            type="button"
            aria-pressed={answer === a.id}
            onClick={() => {
              setAnswer(a.id)
              setTurn((n) => n + 1)
            }}
            className={cn(
              'flex min-h-11 items-start gap-4 rounded-[24px] px-5 py-5 text-left transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:px-6',
              answer === a.id ? 'bg-foreground/[0.1]' : 'bg-foreground/[0.045] hover:bg-foreground/[0.08]',
            )}
          >
            <a.Icon size={22} strokeWidth={2.6} aria-hidden="true" className={cn('mt-0.5 shrink-0', a.cls)} />
            <span>
              <span className={cn('block text-xl font-semibold leading-tight tracking-[-0.02em]', a.cls)}>{a.word}</span>
              <span className="mt-1.5 block text-base leading-snug text-foreground/80">{a.text}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="mt-6 max-w-[56ch] text-[17px] leading-relaxed text-foreground/75">{GATE.loop}</p>
      <p aria-live="polite" className="sr-only">
        {now ? `${now.word}. ${now.text}` : ''}
      </p>
    </div>
  )
}

function Pillar({ p, rise, boxRef }: { p: (typeof PILLARS)[number]; rise: number; boxRef?: React.Ref<HTMLDivElement> }) {
  return (
    <li className="pillars-stop">
      <div ref={boxRef} className="pillars-block" style={{ ['--rise' as string]: `${rise * 34}px` }}>
        <h3 className="text-[1.375rem] font-semibold leading-[1.12] tracking-[-0.024em] [text-wrap:balance]">{p.question}</h3>
        <p className="mt-3 text-[15px] font-medium leading-snug">
          {p.title}: {p.mechanism.toLowerCase()}
        </p>
        <p className="mt-1.5 text-[15px] leading-snug text-foreground/75">{p.line}</p>
      </div>
    </li>
  )
}
