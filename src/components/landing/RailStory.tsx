import { useCallback, useEffect, useRef, useState } from 'react'
import { useMotionValueEvent, useScroll, useSpring } from 'framer-motion'
import { Coin, Rail } from '../site/Rail'
import { StandingObject } from '../site/ObjectPicture'
import { type ObjectName } from '../site/objects'
import { Words } from '../ui/display'
import { cn } from '../../lib/utils'

/*
 * One payment, in six stops.
 *
 * One dark room with one rail through it. Six objects stand on the rail, each with a heading and
 * a sentence over it. On a wide screen the room holds still while the visitor scrolls: the rail
 * moves past, the token rolls along it and brings the light with it, so the stop it has reached
 * is the one that is lit. It is moved by the visitor's own scrolling and by nothing else, and
 * the six names under the rail jump straight to a stop.
 *
 * On a phone, on a short window and in the saved page it is a row to swipe, with the same token
 * rolling under it and everything lit. For someone who asked for less motion the six stand in
 * two plain rows. All three layouts are CSS (styles/home.css); this file only moves things.
 */
type Stop = { object: ObjectName; name: string; title: string; text: string }

const STOPS: readonly Stop[] = [
  { object: 'agent', name: 'The payment', title: 'An agent wants to pay.', text: 'It has an address and a price. It does not know who is behind them.' },
  { object: 'reason', name: 'The answer', title: 'The answer comes first.', text: "OK to pay, Be careful or Don't pay, with the reason, before the money moves." },
  { object: 'switch', name: 'The decision', title: 'Your rule decides.', text: 'Go on, ask a person or stop. You choose what each answer does in your product.' },
  { object: 'safe', name: 'The money', title: 'We never touch the payment.', text: "The money goes from the agent's own wallet to the receiver. It does not pass through the check." },
  { object: 'record', name: 'The record', title: 'Every paid check leaves a receipt.', text: 'Which check it was, when, what it cost, and the payment behind it. Keep the answer you got next to it.' },
  { object: 'plug', name: 'The setup', title: 'It fits into what you have.', text: 'One question before each payment. Your developers add our package or ask our service directly.' },
]

const PINNED = '(min-width: 1024px) and (min-height: 600px) and (prefers-reduced-motion: no-preference)'
const clamp = (v: number) => Math.min(1, Math.max(0, v))

export default function RailStory() {
  const root = useRef<HTMLElement>(null)
  const view = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLOListElement>(null)
  const token = useRef<HTMLSpanElement>(null)
  const stops = useRef<(HTMLLIElement | null)[]>([])
  // travel: how far the rail moves. from, to: where on the screen the token is at the start and
  // at the end. at: the middle of each stop's object along the rail. step: from stop to stop.
  const geo = useRef({ pinned: false, travel: 0, from: 0, to: 0, step: 1, at: [] as number[], r: 52 })
  const [pinned, setPinned] = useState(false)
  const [active, setActive] = useState(0)

  const { scrollYProgress } = useScroll({ target: root, offset: ['start start', 'end end'] })
  // A mouse wheel moves in steps. The spring turns the steps into rolling without adding any
  // travel of its own.
  const smooth = useSpring(scrollYProgress, { stiffness: 260, damping: 42, mass: 0.35 })

  const place = useCallback((p: number) => {
    const g = geo.current
    if (!g.pinned) return
    const x = -p * g.travel
    const roll = g.from + (g.to - g.from) * p
    if (track.current) track.current.style.transform = `translate3d(${x}px,0,0)`
    if (token.current) {
      token.current.style.transform = `translate3d(${roll - g.r}px,0,0)`
      ;(token.current.lastElementChild as HTMLElement).style.transform = `rotate(${(roll - x) / g.r}rad)`
    }
    // The token carries the light: full where it is, going out over one stop's length.
    let near = 0
    g.at.forEach((at, i) => {
      const away = Math.abs(at - (roll - x)) / g.step
      stops.current[i]?.style.setProperty('--light', (0.26 + 0.74 * clamp(1.32 - away * 1.15)).toFixed(3))
      if (away < Math.abs(g.at[near] - (roll - x)) / g.step) near = i
    })
    setActive(near)
  }, [])

  useEffect(() => {
    const mq = window.matchMedia(PINNED)
    const measure = () => {
      const g = geo.current
      const on = mq.matches
      if (g.pinned && !on) {
        // Back to the swipe row: leave nothing behind that the layout did not ask for.
        for (const el of [track.current, token.current, token.current?.lastElementChild as HTMLElement | null]) if (el) el.style.transform = ''
        for (const el of stops.current) el?.style.removeProperty('--light')
      }
      g.pinned = on
      setPinned(on)
      if (!on || !view.current || !track.current) return
      const base = track.current.getBoundingClientRect().left
      const boxes = stops.current.map((el) => el?.getBoundingClientRect())
      const first = boxes[0]
      const second = boxes[1]
      if (!first || !second) return
      g.step = second.left - first.left
      g.travel = g.step * (STOPS.length - 1)
      g.r = (token.current?.offsetWidth ?? 104) / 2
      g.at = stops.current.map((el, i) => {
        const o = el?.querySelector('.story-object')
        return (boxes[i]?.left ?? 0) - base + (o ? (o as HTMLElement).offsetWidth / 2 : 0)
      })
      // It starts at the page's left edge and ends beside the last object.
      g.from = first.left - base - g.step + g.r
      g.to = g.at[STOPS.length - 1] - g.travel + g.step * 0.36
      place(smooth.get())
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (view.current) ro.observe(view.current)
    mq.addEventListener('change', measure)
    return () => {
      ro.disconnect()
      mq.removeEventListener('change', measure)
    }
  }, [place, smooth])

  useMotionValueEvent(smooth, 'change', place)

  // The swipe row: the token rolls along with the finger.
  const onSwipe = () => {
    const el = row.current
    const c = token.current
    if (!el || !c || geo.current.pinned) return
    const max = el.scrollWidth - el.clientWidth
    if (max <= 0) return
    const x = (el.scrollLeft / max) * (el.clientWidth - c.offsetWidth - 40)
    c.style.transform = `translate3d(${x}px,0,0)`
    ;(c.lastElementChild as HTMLElement).style.transform = `rotate(${(x + el.scrollLeft) / (c.offsetWidth / 2)}rad)`
  }

  const go = (i: number) => {
    const g = geo.current
    const el = root.current
    if (!el || !g.pinned) return
    const p = clamp((g.at[i] - g.from) / (g.travel + g.to - g.from))
    window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top + p * (el.offsetHeight - window.innerHeight) })
  }

  return (
    <section ref={root} data-keeps-corner aria-labelledby="story-title" className="story tone tone-ink w-full">
      <div ref={view} className="story-view">
        <div ref={track} className="story-track">
          <div className="story-intro">
            <h2 id="story-title" className="words max-w-[8ch] text-display font-semibold">
              <Words text="Follow one payment." />
            </h2>
            <p className="mt-5 max-w-[24ch] text-lead text-foreground/80 [text-wrap:balance]">From the agent to the receiver, in six stops.</p>
          </div>
          <ol
            ref={row}
            onScroll={onSwipe}
            className="story-row no-scrollbar focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            {...(pinned ? {} : { tabIndex: 0, 'aria-label': 'Six stops, swipe or use the arrow keys' })}
          >
            {STOPS.map((s, i) => (
              <li key={s.object} ref={(el) => { stops.current[i] = el }} className="story-stop">
                <div className="story-lit-words">
                  <h3 className="max-w-[15ch] text-section font-semibold [text-wrap:balance]">{s.title}</h3>
                  <p className="mt-4 max-w-[38ch] text-lead leading-normal text-foreground/85 [text-wrap:pretty]">{s.text}</p>
                </div>
                <div className="story-object story-lit">
                  <StandingObject name={s.object} size={0.56} align="left" decorative sizes="(min-width: 1024px) 1000px, 130vw" />
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div aria-hidden="true" className="story-rail">
          <span ref={token} className="story-token">
            <span className="absolute bottom-[-3%] left-[14%] h-[7%] w-[72%] rounded-[50%] bg-black/45 blur-[5px]" />
            <span className="block h-full w-full">
              <Coin className="h-full w-full" />
            </span>
          </span>
          <Rail height={24} />
        </div>

        <nav aria-label="Stops" className="story-names">
          <ul className="frame grid grid-cols-6 gap-[var(--gap)]">
            {STOPS.map((s, i) => (
              <li key={s.object}>
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-current={active === i ? 'step' : undefined}
                  className={cn(
                    'group inline-flex min-h-11 items-center gap-2.5 rounded-full text-small transition-colors duration-200 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background',
                    active === i ? 'font-medium text-foreground' : 'text-foreground/70',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn('h-3 w-3 rounded-full transition-[background-color,scale,box-shadow] duration-200', active === i ? 'scale-110 bg-[#a884ff] shadow-[0_0_14px_3px_rgba(168,132,255,0.6)]' : 'bg-foreground/25 group-hover:bg-foreground/50')}
                  />
                  {s.name}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </section>
  )
}
