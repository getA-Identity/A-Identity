import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { motion, useMotionValueEvent, useScroll, useTransform } from 'framer-motion'
import { Lockup } from '../brand/Logo'
import { Button } from '../ui/button'
import MoodButton from './MoodButton'
import SiteMenu from './SiteMenu'
import StopsRow from './StopsRow'
import { useBarStops } from './barStops'
import { useGlide } from './useGlide'
import { APP_NAME, NAV_MAIN } from '../../lib/brand'
import { cn } from '../../lib/utils'

/**
 * The one bar, on every public page (SiteFrame mounts it once and it stays while pages change).
 *
 * At the top of a page it is not a bar at all: the logo and the buttons stand on the page's own
 * edges, over its title. As you read on it draws together by a third into one floating bar, and
 * the menu is that same bar opened downwards. styles/bar.css holds the three shapes.
 *
 * The round button is the token of the picture: its violet ring closes as you read, and turns
 * green when you have reached the end.
 */

/** Addresses that belong to a menu entry without standing under its path. */
const BELONGS: Record<string, string> = { '/celo-proof': '/proof', '/celo-payment': '/proof' }
const isHere = (href: string, pathname: string) => {
  const at = BELONGS[pathname] ?? pathname
  return at === href || at.startsWith(`${href}/`)
}

function BarLinks({ pathname, off }: { pathname: string; off: boolean }) {
  const { row, light, follow } = useGlide<HTMLElement>(pathname)
  return (
    <nav ref={row} aria-label="Main" inert={off} className={cn('bar-links', off && 'opacity-0')} {...follow}>
      <span ref={light} aria-hidden="true" className="glide" />
      {NAV_MAIN.map((l) =>
        l.external ? (
          <a key={l.label} data-glide href={l.href} target="_blank" rel="noopener noreferrer" className="bar-link">
            {l.label}
          </a>
        ) : (
          <Link key={l.label} data-glide to={l.href} aria-current={isHere(l.href, pathname) ? 'page' : undefined} className="bar-link">
            {l.label}
          </Link>
        ),
      )}
    </nav>
  )
}

/** The ring round the menu button: how far down the page you are. */
function ReadRing({ onEnd }: { onEnd: (end: boolean) => void }) {
  const { scrollYProgress: read } = useScroll()
  // A page that fits the window has nothing to scroll, and that is not the same as being read.
  const seen = useTransform(read, (v) => (document.documentElement.scrollHeight - window.innerHeight < 4 ? 0 : v))
  // The value can change while this very component is drawn, so the bar hears it a moment later.
  useMotionValueEvent(seen, 'change', (v) => queueMicrotask(() => onEnd(v > 0.985)))
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <circle className="bar-ring-track" cx="20" cy="20" r="19" />
      <motion.circle className="bar-ring-read" cx="20" cy="20" r="19" style={{ pathLength: seen, opacity: 1 }} />
    </svg>
  )
}

export default function SiteHeader() {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [down, setDown] = useState(false)
  const [end, setEnd] = useState(false)
  const bar = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const { stops, label, active, shown } = useBarStops()

  useEffect(() => {
    const read = () => setDown(window.scrollY > 12)
    read()
    window.addEventListener('scroll', read, { passive: true })
    return () => window.removeEventListener('scroll', read)
  }, [])

  // A link of the menu was followed: the menu goes, and ScrollToTop puts the keyboard on the title
  // of the new page. On the page you are already on nothing takes it, so the button gets it back.
  const followed = useCallback(() => {
    const link = document.activeElement
    if (link instanceof HTMLAnchorElement && link.pathname === window.location.pathname) trigger.current?.focus()
    setOpen(false)
  }, [])
  useEffect(() => setOpen(false), [pathname])

  // While the menu is open it is all there is: everything beside the bar is switched off for the
  // keyboard and for a screen reader, the page behind does not scroll, and Escape closes it.
  useEffect(() => {
    if (!open || !bar.current) return
    const off: HTMLElement[] = []
    for (let n: HTMLElement | null = bar.current; n && n !== document.body; n = n.parentElement)
      for (const s of n.parentElement?.children ?? [])
        if (s !== n && s instanceof HTMLElement && !s.inert && s.tagName !== 'SCRIPT') {
          s.inert = true
          off.push(s)
        }
    const root = document.documentElement
    root.style.overflow = 'hidden'
    root.style.scrollbarGutter = 'stable'
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('keydown', key)
    return () => {
      for (const s of off) s.inert = false
      root.style.overflow = ''
      root.style.scrollbarGutter = ''
      document.removeEventListener('keydown', key)
    }
  }, [open])

  return (
    // The bar and the pages it leads to are English, also over a page of the Turkish blog.
    <header ref={bar} lang="en" data-shape={open ? 'open' : down ? 'pill' : 'rest'} className="bar">
      <div aria-hidden="true" className="bar-scrim" onClick={() => setOpen(false)} />
      <div className="bar-box">
        <a href="#page" className="bar-skip">
          Skip to the page
        </a>
        <div className="bar-row">
          <Link to="/" aria-label={`${APP_NAME} home`} onClick={() => setOpen(false)} className="bar-logo -ml-1 flex min-h-11 shrink-0 items-center rounded-lg">
            <Lockup height={40} eager alt="" className="on-page max-w-none" />
            <Lockup height={40} alt="" on="colour" className="on-stage max-w-none" />
          </Link>

          <BarLinks pathname={pathname} off={open} />

          <div className="flex shrink-0 items-center gap-1.5">
            <Link to="/login" className="bar-link bar-door max-[1119px]:hidden">
              Sign in
            </Link>
            {/* At the top the page has its own violet button. Once that is gone the bar carries it. */}
            <Button asChild variant={down && !open ? 'default' : 'outline'} className="min-h-10 px-[18px] max-md:hidden">
              <Link to="/contact">Talk to us</Link>
            </Button>
            <MoodButton className="md:ml-1" />
            <button
              ref={trigger}
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              aria-controls="site-menu"
              aria-label={open ? 'Close the menu' : 'Open the menu'}
              data-read-all={end || undefined}
              className="bar-ring"
            >
              <ReadRing onEnd={setEnd} />
              <span aria-hidden="true" className="bar-line" />
              <span aria-hidden="true" className="bar-line" />
            </button>
          </div>
        </div>

        <div className="bar-floor" data-up={(shown && !open) || undefined}>
          <div>
            <StopsRow stops={stops} label={label} active={active} className="pb-2 pl-2 pr-7" />
          </div>
        </div>

        <div id="site-menu" className="bar-floor" data-up={open || undefined} inert={!open}>
          <div>
            <SiteMenu onFollow={followed} />
          </div>
        </div>
      </div>
    </header>
  )
}
