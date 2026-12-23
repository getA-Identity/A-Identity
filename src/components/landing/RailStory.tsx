import { useCallback, useEffect, useRef, useState } from 'react'
import { useMotionValueEvent, useScroll, useSpring } from 'framer-motion'
import { Coin, Rail } from '../site/Rail'
import { ObjectPicture } from '../site/ObjectPicture'
import { type ObjectName } from '../site/objects'
import { cn } from '../../lib/utils'

/*
 * One payment, in six stops.
 *
 * Six ink blocks of uneven height stand on the rail, each with one object, one heading and one
 * sentence. On a wide screen the section holds still while the visitor scrolls: the line moves
 * sideways, the token rolls along it at the same speed, and each block stands up as it arrives.
 * It is moved by the visitor's own scrolling and by nothing else, and the six names under the
 * rail jump straight to a stop.
 *
 * On a phone, on a short window and in the saved page it is a row to swipe, with the same token
 * rolling under it. For someone who asked for less motion the six stand in a plain grid. All
 * three layouts are CSS (see .story in index.css); this file only moves things.
 */
type Stop = { object: ObjectName; name: string; title: string; text: string; cut: string }

const STOPS: readonly Stop[] = [
  { object: 'agent', name: 'The payment', title: 'Your agent is about to pay.', text: 'It has an address and a price. It does not know who is behind them.', cut: '0px' },
  { object: 'reason', name: 'The answer', title: 'We answer before the money moves.', text: "OK to pay, be careful, or don't pay. The reason comes with it, in plain words.", cut: '34px' },
  { object: 'switch', name: 'The decision', title: 'You decide.', text: 'The answer is advice. Your own rules, or a person, make the last call.', cut: '76px' },
  { object: 'safe', name: 'The money', title: 'We never hold the money.', text: 'Your agent pays from its own wallet. Nothing passes through us.', cut: '16px' },
  { object: 'record', name: 'The record', title: 'Every paid check leaves a receipt.', text: 'What was asked, when, and the transaction behind it, so you can show it later.', cut: '54px' },
  { object: 'plug', name: 'The setup', title: 'It plugs into the agent you already run.', text: 'One small library, or one MCP address. Your agent asks first, then pays.', cut: '0px' },
]

const PINNED = '(min-width: 1024px) and (min-height: 600px) and (prefers-reduced-motion: no-preference)'
const clamp = (v: number) => Math.min(1, Math.max(0, v))

export default function RailStory() {
  const root = useRef<HTMLElement>(null)
  const view = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLOListElement>(null)
  const token = useRef<HTMLSpanElement>(null)
  const cards = useRef<(HTMLLIElement | null)[]>([])
  const geo = useRef({ pinned: false, width: 0, travel: 0, lefts: [] as number[], stops: [] as number[], r: 42 })
  const [pinned, setPinned] = useState(false)
  const [active, setActive] = useState(0)

  const { scrollYProgress } = useScroll({ target: root, offset: ['start 67px', 'end end'] })
  // A mouse wheel moves in steps. The spring turns the steps into rolling without adding any
  // travel of its own.
  const smooth = useSpring(scrollYProgress, { stiffness: 260, damping: 42, mass: 0.35 })

  const place = useCallback((p: number) => {
    const g = geo.current
    if (!g.pinned) return
    const x = -p * g.travel
    const roll = g.width * (0.05 + 0.7 * p)
    if (track.current) track.current.style.transform = `translate3d(${x}px,0,0)`
    if (token.current) {
      token.current.style.transform = `translate3d(${roll}px,0,0)`
      const turn = (roll - x) / g.r
      ;(token.current.lastElementChild as HTMLElement).style.transform = `rotate(${turn}rad)`
    }
    // A block that is still arriving stands lower, behind the rail, and comes up to its height.
    g.lefts.forEach((left, i) => {
      const t = clamp((left + x - g.width * 0.58) / (g.width * 0.42))
      const el = cards.current[i]
      if (el) el.style.transform = t ? `translate3d(0,${(t * t * 46).toFixed(2)}%,0)` : ''
    })
    let near = 0
    g.stops.forEach((s, i) => { if (p >= s - 0.5 / g.stops.length) near = i })
    setActive(near)
  }, [])

  useEffect(() => {
    const mq = window.matchMedia(PINNED)
    const measure = () => {
      const g = geo.current
      const on = mq.matches
      if (g.pinned && !on) {
        // Back to the swipe row: leave nothing behind that the layout did not ask for.
        for (const el of [track.current, token.current, token.current?.lastElementChild as HTMLElement | null, ...cards.current]) if (el) el.style.transform = ''
      }
      g.pinned = on
      setPinned(on)
      if (!on || !view.current || !track.current) return
      g.width = view.current.clientWidth
      g.travel = Math.max(0, track.current.scrollWidth - g.width)
      g.r = (token.current?.offsetWidth ?? 84) / 2
      const base = track.current.getBoundingClientRect().left
      g.lefts = cards.current.map((el) => (el ? el.getBoundingClientRect().left - base : 0))
      g.stops = cards.current.map((el, i) => (el && g.travel ? clamp((g.lefts[i] + el.offsetWidth / 2 - g.width / 2) / g.travel) : 0))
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
    window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - 67 + g.stops[i] * g.travel })
  }

  return (
    <section ref={root} data-keeps-corner aria-labelledby="story-title" className="story w-full bg-background text-foreground">
      <div ref={view} className="story-view">
        <div ref={track} className="story-track">
          <div className="story-intro">
            <h2 id="story-title" className="text-[clamp(2.375rem,1.2rem+3.6vw,4.25rem)] font-semibold leading-[1] tracking-[-0.038em]">
              Follow one payment.
            </h2>
            <p className="mt-4 max-w-[24ch] text-[clamp(1.0625rem,1rem+0.35vw,1.25rem)] leading-normal text-foreground/75 [text-wrap:balance]">From your agent to the payee, in six stops.</p>
          </div>
          <ol
            ref={row}
            onScroll={onSwipe}
            className="story-cards no-scrollbar focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            {...(pinned ? {} : { tabIndex: 0, 'aria-label': 'Six stops, swipe or use the arrow keys' })}
          >
            {STOPS.map((s, i) => (
              <li key={s.object} ref={(el) => { cards.current[i] = el }} className="story-card bg-ink text-cream" style={{ ['--cut' as string]: s.cut }}>
                <div className="relative z-10 px-7 pt-7 sm:px-9 sm:pt-9">
                  <h3 className="max-w-[16ch] text-[clamp(1.5625rem,1.15rem+1.15vw,2.375rem)] font-semibold leading-[1.06] tracking-[-0.03em]">{s.title}</h3>
                  <p className="mt-3 max-w-[32ch] text-[clamp(1.0625rem,1rem+0.25vw,1.1875rem)] leading-snug text-cream/80">{s.text}</p>
                </div>
                <ObjectPicture name={s.object} decorative sizes="(min-width: 1024px) 540px, 84vw" className="story-picture" />
              </li>
            ))}
          </ol>
        </div>

        <div aria-hidden="true" className="story-rail">
          <span ref={token} className="story-token">
            <span className="absolute bottom-[-3%] left-[14%] h-[7%] w-[72%] rounded-[50%] bg-black/35 blur-[5px]" />
            <span className="block h-full w-full">
              <Coin className="h-full w-full" />
            </span>
          </span>
          <Rail height={24} />
        </div>

        <nav aria-label="Stops" className="story-stops">
          <ul className="mx-auto flex max-w-[1336px] justify-between gap-2">
            {STOPS.map((s, i) => (
              <li key={s.object}>
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-current={active === i ? 'step' : undefined}
                  className={cn(
                    'inline-flex min-h-11 items-center gap-2.5 rounded-full px-3 text-[15px] transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                    active === i ? 'font-medium text-foreground' : 'text-foreground/70',
                  )}
                >
                  <span aria-hidden="true" className={cn('h-2.5 w-2.5 rounded-full border-2 transition-colors duration-150', active === i ? 'border-accent bg-accent dark:border-[#a884ff] dark:bg-[#a884ff]' : 'border-foreground/35')} />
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
