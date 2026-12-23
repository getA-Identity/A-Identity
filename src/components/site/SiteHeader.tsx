import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion'
import { Lockup } from '../brand/Logo'
import ThemeToggle from '../ThemeToggle'
import { Button } from '../ui/button'
import SiteMenu from './SiteMenu'
import { APP_NAME, NAV_MAIN } from '../../lib/brand'
import { cn } from '../../lib/utils'

/**
 * The one header, on every public page.
 *
 * It stands on the rail. The token on that rail is where you are in the page: it rolls from
 * the left edge as you read and goes through the small gate at the right end when you reach
 * the bottom. It is moved by the visitor's own scrolling and by nothing else.
 *
 * Four links, one button, and a menu that holds the rest at every width, so a phone is never
 * left with a logo and nowhere to go.
 */
const linkClass = 'rounded-full px-2.5 py-2 lg:px-3.5 text-[15px] text-foreground/75 transition-colors duration-150 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'

function ProgressRail() {
  const { scrollYProgress: read } = useScroll()
  // A page that fits the window has nothing to scroll, and that is not the same as being read:
  // the token waits at the start.
  const scrollYProgress = useTransform(read, (v) => (document.documentElement.scrollHeight - window.innerHeight < 4 ? 0 : v))
  const reduced = useReducedMotion() ?? false
  const [turns, setTurns] = useState(20)
  useEffect(() => {
    // One turn per circumference travelled, so the token rolls and does not slide.
    const measure = () => setTurns(window.innerWidth / (Math.PI * 15))
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  const x = useTransform(scrollYProgress, (v) => `${v * 100}%`)
  const rotate = useTransform(scrollYProgress, (v) => (reduced ? 0 : v * 360 * turns))
  const lit = useTransform(scrollYProgress, [0.97, 1], [0, 1])
  return (
    <div aria-hidden="true" className="relative h-[3px] w-full bg-[var(--rail-front)] [overflow-x:clip]">
      <div className="absolute inset-x-0 top-0 h-px bg-[var(--rail-edge)]" />
      <div className="absolute inset-y-0 left-5 right-[32.5px] sm:left-8 sm:right-[44.5px]">
        <motion.div className="absolute inset-0" style={{ x, opacity: 1 }}>
          {/* Drawn rather than pictured: at this size the picture's thin rim disappears. */}
          <motion.span className="absolute bottom-[2px] left-0 h-[15px] w-[15px] rounded-full border-2 border-accent bg-[#f0efea] dark:border-[#a884ff]" style={{ rotate, opacity: 1 }}>
            <span className="absolute left-1/2 top-px h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-accent" />
          </motion.span>
        </motion.div>
      </div>
      {/* The small gate the token ends in. */}
      <span className="absolute bottom-0 right-4 block h-[17px] w-[18px] rounded-t-[4px] bg-ink dark:bg-[#2a3b4c] sm:right-7">
        <span className="absolute bottom-[1px] left-1/2 h-[12px] w-[12px] -translate-x-1/2 rounded-full border-2 border-[#8a5fe0] bg-[#0f1a26]" />
        <motion.span className="absolute bottom-[1px] left-1/2 h-[12px] w-[12px] -translate-x-1/2 rounded-full border-2 border-[#34d399]" style={{ opacity: lit }} />
      </span>
    </div>
  )
}

/** Addresses that belong to a menu entry without standing under its path. */
const BELONGS: Record<string, string> = { '/celo-proof': '/proof', '/celo-payment': '/proof' }
const isHere = (href: string, pathname: string) => {
  const at = BELONGS[pathname] ?? pathname
  return at === href || at.startsWith(`${href}/`)
}

export default function SiteHeader() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => setOpen(false), [pathname])

  return (
    <header className="sticky top-0 z-50 w-full bg-background/95 text-foreground backdrop-blur-xl print:hidden">
      <div className="mx-auto flex h-16 w-full max-w-[1400px] items-center justify-between gap-4 px-5 sm:px-8">
        <Link to="/" aria-label={`${APP_NAME} home`} className="-ml-1 flex min-h-11 shrink-0 items-center rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
          <Lockup height={40} eager alt="" className="max-w-none" />
        </Link>

        <nav aria-label="Main" className="hidden items-center md:flex">
          {NAV_MAIN.map((l) =>
            l.external ? (
              <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" className={linkClass}>
                {l.label}
              </a>
            ) : (
              <Link
                key={l.label}
                to={l.href}
                aria-current={isHere(l.href, pathname) ? 'page' : undefined}
                className={cn(linkClass, 'aria-[current=page]:text-foreground aria-[current=page]:font-medium')}
              >
                {l.label}
              </Link>
            ),
          )}
        </nav>

        <div className="flex shrink-0 items-center gap-1 lg:gap-1.5">
          <ThemeToggle className="hidden sm:inline-flex" />
          <Link to="/login" className={cn(linkClass, 'hidden lg:inline-block')}>
            Sign in
          </Link>
          <Button asChild className="hidden sm:inline-flex">
            <Link to="/contact">Talk to us</Link>
          </Button>
          <button
            ref={trigger}
            type="button"
            onClick={() => setOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={open}
            className="group inline-flex min-h-11 items-center gap-2.5 rounded-full pl-3 pr-1.5 text-[15px] font-medium text-foreground transition-colors hover:bg-foreground/[0.06] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Menu
            <span aria-hidden="true" className="grid h-8 w-8 content-center justify-items-center gap-[5px] rounded-full bg-foreground/[0.08] transition-[gap] duration-200 group-hover:gap-[7px]">
              <span className="h-[1.75px] w-3.5 rounded-full bg-foreground" />
              <span className="h-[1.75px] w-3.5 rounded-full bg-foreground" />
            </span>
          </button>
        </div>
      </div>
      <ProgressRail />
      <SiteMenu open={open} onClose={() => { setOpen(false); trigger.current?.focus() }} />
    </header>
  )
}
