import { useEffect, useRef, useState } from 'react'
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import { Check, TriangleAlert, X } from 'lucide-react'
import { EASE_ENTER, EASE_GLIDE } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { Band, BandHead, nth } from '../site/Band'
import { Flood, type Answer } from '../site/Flood'
import { OwlOnDisc, OwlSwitch, type OwlPose } from '../site/Owl'
import { Coin, Rail } from '../site/Rail'
import { RingPictures } from '../site/Ring'
import { GATE, PILLARS } from './content'

/**
 * The four pillars as the way one action takes, drawn on the rail: three questions stand before
 * the gate with the owl on it, and the receipt stands after it. It is a floor of its own.
 *
 * Every question is a button: the token rolls to it, the owl changes, and the gate shows the part
 * of the product that answers it. The three answers under the rail are buttons too. Press one and
 * the token shows what it means: it goes on to the receipt, it waits at the gate for a person, or
 * it goes back, and the floor takes the colour of the answer. The sentences are all in the page
 * from the start, so nothing is told by movement or colour alone.
 *
 * Below 1280 px the same list runs down an upright rail and the gate stands at its foot.
 */
const ANSWERS: readonly { id: Answer; word: string; text: string; Icon: typeof Check; cls: string }[] = [
  { id: 'ok', word: 'OK to pay', text: GATE.allow, Icon: Check, cls: 'text-ok' },
  { id: 'careful', word: 'Be careful', text: GATE.warn, Icon: TriangleAlert, cls: 'text-warn' },
  { id: 'stop', word: "Don't pay", text: GATE.deny, Icon: X, cls: 'text-danger' },
]
/** The owl for each question. The answers have their own three poses and no question borrows one. */
const ASKING: readonly OwlPose[] = ['down', 'thinking', 'neutral', 'pointing']
const POSES: readonly OwlPose[] = ['neutral', 'down', 'thinking', 'pointing', 'ok', 'careful', 'stop']

const RADIUS = 42
type Press = { question: number } | { answer: Answer }

export function PillarsDiagram({ title, lede }: { title: string; lede: string }) {
  const [press, setPress] = useState<Press | null>(null)
  /** The answer on show. It turns when the token is at the gate and not before. */
  const [shown, setShown] = useState<Answer | null>(null)
  const reduced = useReducedMotion() ?? false
  const scene = useRef<HTMLDivElement>(null)
  const gate = useRef<HTMLDivElement>(null)
  const blocks = useRef<(HTMLButtonElement | null)[]>([])
  const x = useMotionValue(0)
  const rotate = useTransform(x, (v) => (v / RADIUS) * (180 / Math.PI))

  useEffect(() => {
    if (!press) return
    const box = scene.current?.getBoundingClientRect()
    const mid = (el: Element | null) => {
      const r = el?.getBoundingClientRect()
      return r && box ? r.left + r.width / 2 - box.left - RADIUS : 0
    }
    // The token is only on the rail on a wide screen. Elsewhere the gate answers at once.
    const flat = !scene.current || getComputedStyle(scene.current).getPropertyValue('--lies').trim() !== '1'
    const at = mid(gate.current)
    const last = 'question' in press ? mid(blocks.current[press.question]) : press.answer === 'ok' ? mid(blocks.current[3]) : press.answer === 'careful' ? at : 0
    if (reduced || flat) {
      x.set(last)
      setShown('answer' in press ? press.answer : null)
      return
    }
    let stopped = false
    let run: ReturnType<typeof animate> | undefined
    const go = async () => {
      setShown(null)
      if ('question' in press) {
        run = animate(x, last, { duration: 0.9, ease: EASE_GLIDE })
        return
      }
      if (x.get() > at + 4) x.set(0)
      run = animate(x, at, { duration: 1.1, ease: EASE_GLIDE })
      await run
      if (stopped) return
      setShown(press.answer)
      if (press.answer === 'careful') return
      run = animate(x, last, { duration: 0.95, delay: 0.6, ease: press.answer === 'ok' ? EASE_GLIDE : EASE_ENTER })
    }
    void go()
    return () => {
      stopped = true
      run?.stop()
    }
  }, [press, reduced, x])

  const asked = press && 'question' in press ? press.question : null
  const now = ANSWERS.find((a) => a.id === shown)
  const words = now?.word ?? (asked !== null ? PILLARS[asked].mechanism : 'Three answers')
  const pose: OwlPose = shown ?? (asked !== null ? ASKING[asked] : press ? 'down' : 'neutral')

  const question = (i: number) => {
    const p = PILLARS[i]
    const on = asked === i
    return (
      <li className="pillars-q">
        <button
          ref={(el) => {
            blocks.current[i] = el
          }}
          type="button"
          aria-pressed={on}
          onClick={() => setPress({ question: i })}
          style={nth(i)}
          className={cn(
            'rise block-hit flex w-full cursor-pointer flex-col items-start rounded-panel p-5 text-left focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring xl:h-[376px] xl:rounded-b-none',
            on ? 'tone tone-violet' : 'bg-card text-card-foreground hover:bg-row',
          )}
        >
          <span className="block text-sub font-semibold xl:min-h-[2.6em]">{p.question}</span>
          <span className="mt-3 block text-small font-medium">
            {p.title}: {p.mechanism.toLowerCase()}
          </span>
          <span className="mt-2 block text-small opacity-85">{p.line}</span>
        </button>
      </li>
    )
  }

  return (
    <Band id="pillars" tone="lilac" innerClassName="static">
      <Flood answer={shown} at={{ x: '62%', y: '58%' }} />
      <div className="relative z-[1]">
        <BandHead title={title} lede={lede} />
        <p id="press-a-question" className="mb-5 text-body text-foreground/80 xl:mb-[-68px] xl:max-w-[54ch]">
          <span className="font-medium text-foreground">An action is requested.</span> Press a question, or an answer under the rail.
        </p>
        <div ref={scene} className="pillars">
          <ol className="pillars-row" aria-labelledby="press-a-question">
            {question(0)}
            {question(1)}
            {question(2)}
            <li className="pillars-gate">
              <OwlOnDisc className="pillars-owl">
                <OwlSwitch pose={pose} poses={POSES} className="w-full" />
              </OwlOnDisc>
              <div ref={gate} className="pillars-block-gate tone tone-ink">
                <p className="px-5 pt-7 text-center">
                  <span className="block text-small text-foreground/80">{GATE.label}</span>
                  <span key={words} className={cn('gate-words mt-1 block text-section font-semibold', now?.cls)}>
                    {words}
                  </span>
                </p>
                <span aria-hidden="true" className="pillars-ring">
                  <span className="gate-window absolute inset-[11.5%] block overflow-hidden rounded-full" />
                  <span className="absolute inset-[20%] block xl:hidden">
                    <Coin className="h-full w-full" />
                  </span>
                  <RingPictures tone={shown ?? 'violet'} sizes="208px" />
                </span>
              </div>
            </li>
            {question(3)}
          </ol>
          <motion.span aria-hidden="true" className="pillars-token" style={{ x, opacity: 1 }}>
            <span className="absolute bottom-[-2%] left-[14%] h-[7%] w-[72%] rounded-[50%] bg-black/35 blur-[4px]" />
            <motion.span className="relative block h-full w-full" style={{ rotate, opacity: 1 }}>
              <Coin size={84} className="h-full w-full" />
            </motion.span>
          </motion.span>
          <Rail height={24} className="pillars-rail rail-bleed" />
        </div>

        <div role="group" aria-label="The three answers" className="mt-10 grid gap-[var(--gap)] lg:grid-cols-3">
          {ANSWERS.map((a) => {
            const on = press !== null && 'answer' in press && press.answer === a.id
            return (
              <button
                key={a.id}
                type="button"
                aria-pressed={on}
                onClick={() => setPress({ answer: a.id })}
                className={cn(
                  'flex min-h-[104px] cursor-pointer items-start gap-4 rounded-panel bg-card p-6 text-left text-card-foreground transition-[background-color,box-shadow] duration-200 hover:bg-row focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring',
                  on && 'ring-[3px] ring-current',
                )}
              >
                <a.Icon size={24} strokeWidth={2.6} aria-hidden="true" className={cn('mt-0.5 shrink-0', a.cls)} />
                <span>
                  <span className={cn('block text-sub font-semibold', a.cls)}>{a.word}</span>
                  <span className="mt-1 block text-body">{a.text}</span>
                </span>
              </button>
            )
          })}
        </div>
        <p className="mt-6 text-body text-foreground/85">{GATE.loop}</p>
        <p aria-live="polite" className="sr-only">
          {now ? `${now.word}. ${now.text}` : asked !== null ? `${PILLARS[asked].question} ${PILLARS[asked].mechanism}. ${PILLARS[asked].line}` : ''}
        </p>
      </div>
    </Band>
  )
}
