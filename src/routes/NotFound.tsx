import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { animate, motion, useMotionValue } from 'framer-motion'
import ThemeScope from '../components/ThemeScope'
import { OwlOnDisc, OwlSwitch } from '../components/site/Owl'
import { Coin, Rail } from '../components/site/Rail'
import { Button } from '../components/ui/button'
import { DisplayHeading, Lede } from '../components/ui/display'
import { EASE_DRAW, useReducedMotion } from '../lib/motion'
import { usePageMeta } from '../lib/head'
import '../styles/company.css'

/**
 * 404: the rail stops here.
 *
 * The catch-all used to redirect to `/`, which quietly told a visitor their link was fine
 * and they had simply arrived home. A dead link deserves to be named. Every other page is a stop
 * on the rail, so this one is the place where the rail was never laid: it ends in a clean cut,
 * the token waits at the edge and the owl has nothing to do. The token can be pushed off. There
 * is always another one.
 */
const SAID = ['Go on, push it.', 'There it goes.', 'We have more.', 'It never gets old.'] as const

function LineEnd() {
  const [pushed, setPushed] = useState(0)
  const [falling, setFalling] = useState(false)
  const busy = useRef(false)
  const coin = useRef<HTMLButtonElement>(null)
  const reduced = useReducedMotion() ?? false
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const rotate = useMotionValue(0)

  const push = async () => {
    if (busy.current) return
    setPushed((n) => n + 1)
    const el = coin.current
    if (reduced || !el) return
    busy.current = true
    setFalling(true)
    const size = el.offsetWidth
    const turn = (distance: number) => (distance / (Math.PI * size)) * 360
    const over = size * 0.62
    // To the edge and just over it, then down: sideways it keeps its speed, downwards it gains.
    const off = size * 1.7
    rotate.set(0)
    void animate(rotate, turn(off), { duration: 1.15, ease: [0.45, 0, 0.8, 0.8] })
    await animate(x, over, { duration: 0.42, ease: [0.5, 0, 0.9, 0.7] })
    void animate(x, off, { duration: 0.75, ease: 'linear' })
    await animate(y, window.innerHeight, { duration: 0.75, ease: [0.55, 0, 0.9, 0.5] })
    // The next one rolls in from where they all come from.
    const start = -(el.offsetLeft + size)
    y.set(0)
    x.set(start)
    rotate.set(turn(start))
    void animate(rotate, 0, { duration: 1.3, ease: EASE_DRAW })
    window.setTimeout(() => setFalling(false), 500)
    await animate(x, 0, { duration: 1.3, ease: EASE_DRAW })
    busy.current = false
  }

  return (
    <div className="line-end">
      <div className="line-end-owl">
        <OwlOnDisc>
          <OwlSwitch pose={falling ? 'down' : 'resting'} poses={['resting', 'down']} eager className="w-full" />
        </OwlOnDisc>
      </div>
      <motion.button
        ref={coin}
        type="button"
        onClick={() => void push()}
        aria-label="Push the token over the edge"
        className="line-end-coin z-10 cursor-pointer rounded-full focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        style={{ x, y, opacity: 1 }}
      >
        <motion.span className="block h-full w-full" style={{ rotate, opacity: 1 }}>
          <Coin size={128} eager className="h-full w-full" />
        </motion.span>
      </motion.button>
      <div className="line-end-rail">
        <Rail height="var(--thick)" />
        {/* The cut: the top face runs back at a slant, and the end face is in its own shadow. */}
        <svg aria-hidden="true" viewBox="0 0 46 100" preserveAspectRatio="none" className="line-end-cut">
          <path d="M0 2 H46 L0 30 Z" fill="var(--rail-top)" />
          <path d="M0 30 L46 2 V72 L0 100 Z" fill="var(--rail-foot)" />
        </svg>
        <p aria-live="polite" className="absolute right-0 top-full pt-4 text-small text-foreground/80 lg:pt-5">
          {SAID[pushed === 0 ? 0 : ((pushed - 1) % (SAID.length - 1)) + 1]}
        </p>
      </div>
    </div>
  )
}

export default function NotFound() {
  // Without this, a dead URL inherits the homepage title, description and canonical
  // from index.html, which tells both the tab bar and any crawler that the page is
  // fine. A 404 in an SPA cannot send a status code, so noindex is the next best
  // signal, and the title should say what actually happened.
  usePageMeta({ title: 'Page not found | A-Identity', description: 'There is no page at this address. The link is old or has a typo in it.', noindex: true })

  return (
    <ThemeScope className="tone tone-lilac flex min-h-screen flex-col">
      <main className="relative flex flex-1 flex-col overflow-x-clip lg:min-h-[640px]">
        <LineEnd />
        <div className="frame grid-12 relative flex-1 lg:pointer-events-none lg:items-center">
          <div className="pb-28 pt-10 lg:pointer-events-auto lg:col-span-5 lg:col-start-8 lg:pb-32">
            <DisplayHeading size="display">There is no page here.</DisplayHeading>
            <Lede className="mt-5">The link is old or has a typo in it. Nothing is broken.</Lede>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link to="/">Go home</Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link to="/check">Check an address</Link>
              </Button>
            </div>
            <Button asChild variant="link" className="mt-3 px-0">
              <Link to="/faq">Read common questions</Link>
            </Button>
          </div>
        </div>
      </main>
    </ThemeScope>
  )
}
