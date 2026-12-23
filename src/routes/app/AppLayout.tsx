import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { ChevronDown, CircleHelp, Compass, Lock, LogIn, LogOut, Menu, Search, User, X } from 'lucide-react'
import CommandBar from '../../components/app/CommandBar'
import ConsoleTour from '../../components/app/ConsoleTour'
import { TOURS } from '../../components/app/tours'
import { Lockup } from '../../components/brand/Logo'
import { Rail } from '../../components/site/Rail'
import ThemeToggle from '../../components/ThemeToggle'
import { useTheme } from '../../components/ThemeProvider'
import { Button } from '../../components/ui/button'
import { Skeleton } from '../../components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu'
import { useAuth } from '../../store/auth'
import { APP_NAME } from '../../lib/brand'
import { cn } from '../../lib/utils'
import { useMcpHealth, type McpStatus } from '../../hooks/useMcp'
import { useScreenTransition } from '../../hooks/useScreenTransition'
import { apiFetch, wakeBackend } from '../../lib/api'
import { analyticsActive, track } from '../../lib/analytics'
import '../../console.css'

/**
 * The console's frame: a menu on the left, a length of rail stood upright beside it, and the
 * page. There is no window inside the window: the page is the same cream as the menu and
 * scrolls with the browser, so a phone, a keyboard and a long list all behave as they should.
 *
 * The token stands on the upright rail beside the screen you are on and rolls to the next one.
 *
 * Five screens are always in the menu: how the agent is doing, what it paid for, who it is,
 * what it may spend, and where it hires. The rest is under More, which opens by itself while
 * you are on one of its screens.
 */
const NAV = [
  { to: '/app', label: 'Overview', end: true },
  { to: '/app/checks', label: 'Checks', end: false },
  { to: '/app/agent-id', label: 'Agent ID', end: false },
  { to: '/app/permissions', label: 'Limits', end: false },
  // Hiring a skill is one of the first things a new account does, so it is not behind More.
  { to: '/app/marketplace', label: 'Marketplace', end: false },
] as const

const NAV_MORE = [
  { to: '/app/wallet', label: 'Wallet' },
  { to: '/app/settlements', label: 'Payments' },
  { to: '/app/earnings', label: 'Earnings' },
  // Public: reads any Stellar vault with no session. Owner actions ask for one when needed.
  { to: '/app/vault/stellar', label: 'Stellar vault' },
  // Public: reads any Arc vault with no session; deploy and owner actions are signed in the
  // owner's own wallet, never by us.
  { to: '/app/vault/arc', label: 'Arc vault' },
] as const

/** Whether More was left open, per browser. */
const MORE_OPEN_KEY = 'aid-rail-more-open'

/**
 * Screens that are reachable but not in the menu's list. Your profile is opened from your name,
 * where people look for it. The NEAR vault page is static instructions, opened by its address.
 * The top bar still has to be able to name both, which is what this is for.
 */
const OFF_MENU = [
  { to: '/app/profile', label: 'Profile' },
  { to: '/app/vault/near', label: 'NEAR vault' },
] as const

/** Every screen, for the name in the top bar. */
const ALL_NAV: readonly { to: string; label: string }[] = [...NAV, ...NAV_MORE, ...OFF_MENU]

/**
 * Broadcast that the signed-in person's photo changed, so the shell's disc updates the
 * moment the server confirms it instead of on the next reload. A window event rather than
 * a store because there is exactly one publisher (the profile screen) and one listener
 * (this shell), and a store would outlive both.
 */
export const USER_AVATAR_CHANGED = 'a-identity:user-avatar-changed'
export function publishUserAvatarChanged(avatarUrl: string | null) {
  window.dispatchEvent(new CustomEvent<string | null>(USER_AVATAR_CHANGED, { detail: avatarUrl }))
}

const ROW =
  'flex min-h-11 items-center rounded-full px-4 text-base transition-colors duration-150 hover:bg-foreground/[0.06] hover:text-foreground'
const rowClass = (isActive: boolean) => cn(ROW, isActive ? 'font-semibold text-foreground' : 'text-foreground/75')

/** A line of the account menu, tall enough for a thumb. */
const ITEM = 'min-h-11 gap-3 rounded-xl px-3 text-[15px] text-foreground/85'

function initials(name: string) {
  return name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

/**
 * The signed-in person as a disc: their photo when they set one, their initials when they
 * did not. One definition, so the menu and the top bar can never show different things
 * about the same account.
 */
function UserDisc({ src, name }: { src: string | null; name: string }) {
  if (!src) return <>{name ? initials(name) : 'AI'}</>
  // Decorative: every disc sits inside a control that is already labelled.
  return <img src={src} alt="" className="h-full w-full rounded-full object-cover" />
}

/** While a screen's code loads: the shape of every screen's head, so nothing jumps when it lands. */
function ScreenLoading() {
  return (
    <div className="mx-auto w-full max-w-[1080px]" role="status" aria-label="Loading">
      <Skeleton className="h-10 w-56" />
      <Skeleton className="mt-3 h-6 w-full max-w-md" />
      <div className="console-head-rail mt-7">
        <Rail height={12} className="w-auto" />
      </div>
    </div>
  )
}

/** How our server is doing, in one line. The words carry it; the dot only helps. */
const HEALTH: Record<McpStatus, { dot: string; words: string }> = {
  online: { dot: 'bg-ok', words: 'Live on-chain data' },
  waking: { dot: 'bg-warn', words: 'Backend waking up, ~30s' },
  checking: { dot: 'bg-foreground/40', words: 'Connecting...' },
  offline: { dot: 'bg-danger', words: 'Backend unreachable, trying again' },
}

function Health({ status, className }: { status: McpStatus; className?: string }) {
  const h = HEALTH[status]
  return (
    <p className={cn('flex items-center gap-2.5 text-[15px] text-foreground/75', className)}>
      <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', h.dot)} />
      {h.words}
    </p>
  )
}

/**
 * The upright rail and the token on it. The token stands beside the link of the page you are on,
 * wherever that link is: in the list, under More, or your own name at the foot. It is measured
 * from the page itself, so it stays right when More opens or the list scrolls. On a page the menu
 * does not name, there is no token.
 */
function SideRail({ where }: { where: string }) {
  const rail = useRef<HTMLDivElement>(null)
  const [y, setY] = useState<number | null>(null)
  useLayoutEffect(() => {
    const aside = rail.current?.parentElement
    if (!aside) return
    const measure = () => {
      const here = aside.querySelector('a[aria-current="page"]')
      if (!here) return setY(null)
      const a = aside.getBoundingClientRect()
      const b = here.getBoundingClientRect()
      setY(b.height > 0 ? b.top - a.top + b.height / 2 : null)
    }
    measure()
    aside.addEventListener('scroll', measure, { capture: true, passive: true })
    window.addEventListener('resize', measure)
    return () => {
      aside.removeEventListener('scroll', measure, { capture: true })
      window.removeEventListener('resize', measure)
    }
  }, [where])
  return (
    <div ref={rail} aria-hidden="true" className="console-side-rail">
      <span className="console-side-token" style={{ transform: `translateY(${y ?? 0}px)`, opacity: y === null ? 0 : 1 }}>
        {/* One turn per circumference travelled, so it rolls and does not slide. Drawn, like the
            token in the site's header: at this size the picture's thin rim disappears. */}
        <span style={{ transform: `rotate(${((y ?? 0) / (Math.PI * 24)) * 360}deg)` }} />
      </span>
    </div>
  )
}

export default function AppLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const user = useAuth((s) => s.user)
  const verified = useAuth((s) => s.verified)
  const logout = useAuth((s) => s.logout)
  const mcp = useMcpHealth()
  // An unverified (guest) session is browse-only: reads work, but the backend rejects
  // its writes. Surface it up front so an action never fails silently.
  const isGuest = Boolean(user) && !verified

  // Pre-warm the free-tier backend the moment the console opens, so it is already awake
  // by the time the user clicks Anchor / Execute / Provision.
  useEffect(() => {
    wakeBackend()
  }, [])

  // One event per console visit. The tag loads when the browser is idle (App.tsx), which on
  // a direct load of a console URL is after this effect, so the event waits for the same
  // idle slot instead of being dropped into a module that has not started yet. Only the
  // first path segment after /app goes with it: never an id or an address.
  useEffect(() => {
    const screen = location.pathname.split('/')[2] || 'overview'
    const fire = () => track('console_opened', { screen })
    if (analyticsActive()) {
      fire()
      return
    }
    if (window.requestIdleCallback) {
      const id = window.requestIdleCallback(fire, { timeout: 5000 })
      return () => window.cancelIdleCallback?.(id)
    }
    const t = window.setTimeout(fire, 5000)
    return () => window.clearTimeout(t)
    // Once per shell mount, not per navigation inside it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The signed-in person's photo, if they set one. Read once from their own account
  // profile and then kept live by the event the profile screen publishes, so the disc
  // changes the moment the server confirms it. A failed or unreachable read leaves it
  // null, which is the initials disc: this is decoration and must never block the shell.
  const [avatar, setAvatar] = useState<string | null>(null)
  useEffect(() => {
    if (!user) {
      setAvatar(null)
      return
    }
    let alive = true
    apiFetch('/api/user/profile')
      .then((res) => (res.ok ? (res.json() as Promise<{ profile?: { avatarUrl?: string } | null }>) : null))
      .then((data) => {
        if (alive) setAvatar(data?.profile?.avatarUrl ?? null)
      })
      .catch(() => {
        /* backend cold or unreachable: keep the initials */
      })
    return () => {
      alive = false
    }
  }, [user])
  useEffect(() => {
    const onAvatar = (e: Event) => setAvatar((e as CustomEvent<string | null>).detail ?? null)
    window.addEventListener(USER_AVATAR_CHANGED, onAvatar)
    return () => window.removeEventListener(USER_AVATAR_CHANGED, onAvatar)
  }, [])

  // Command surface. Cmd+K on a Mac, Ctrl+K elsewhere, and "/" when the caret is not
  // already in a field.
  const [cmdOpen, setCmdOpen] = useState(false)
  const cmdKeyLabel =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.userAgent) ? '⌘K' : 'Ctrl K'
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement
      const typing = el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setCmdOpen((v) => !v)
        return
      }
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        setCmdOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The menu on a phone: a sheet from the left. Closes on navigation and on Escape, holds the page
  // still behind it, takes the focus while it is open and gives it back to the button after.
  const [drawerOpen, setDrawerOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const drawer = useRef<HTMLElement>(null)
  const closeDrawer = useCallback(() => setDrawerOpen(false), [])
  useEffect(() => {
    setDrawerOpen(false)
  }, [location.pathname])
  useEffect(() => {
    if (!drawerOpen) return
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeButton.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer()
      if (e.key !== 'Tab') return
      const stops = drawer.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
      if (!stops?.length) return
      const first = stops[0]
      const last = stops[stops.length - 1]
      const inside = drawer.current?.contains(document.activeElement)
      if (e.shiftKey ? !inside || document.activeElement === first : !inside || document.activeElement === last) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      }
    }
    const button = menuButton.current
    // A phone turned on its side can be wide enough for the menu itself; then the sheet leaves.
    const wide = window.matchMedia('(min-width: 1024px)')
    const onWide = () => wide.matches && setDrawerOpen(false)
    window.addEventListener('keydown', onKey)
    wide.addEventListener('change', onWide)
    return () => {
      document.body.style.overflow = before
      window.removeEventListener('keydown', onKey)
      wide.removeEventListener('change', onWide)
      // Only here is the page behind no longer inert, and an inert button refuses focus.
      button?.focus({ preventScroll: true })
    }
  }, [drawerOpen, closeDrawer])

  // More: remembered per browser, and always open while you are on one of its screens so
  // the active row is never hidden.
  const inMore = NAV_MORE.some((n) => location.pathname.startsWith(n.to))
  const [moreOpenPref, setMoreOpenPref] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MORE_OPEN_KEY) === '1'
    } catch {
      return false
    }
  })
  const moreOpen = moreOpenPref || inMore
  const toggleMore = () => {
    const next = !moreOpen
    setMoreOpenPref(next)
    try {
      localStorage.setItem(MORE_OPEN_KEY, next ? '1' : '0')
    } catch {
      /* storage blocked: the toggle still works for this visit */
    }
  }

  // Longest match wins: /app matches every console path, so it is considered last.
  const current = [...ALL_NAV].sort((a, b) => b.to.length - a.to.length).find((n) => location.pathname.startsWith(n.to))
  const title = current?.label ?? 'Overview'

  const onLogout = () => {
    logout()
    navigate('/')
  }

  const { theme } = useTheme()

  // Guided tours, one per screen. Only the Overview tour opens by itself, once, on the
  // first visit: a tour popping up on every screen was a wall between a person and the
  // screen they came for. Every other tour waits for the help button or the account menu.
  // Seen-state is per page, per browser.
  const [tourOpen, setTourOpen] = useState(false)
  const pageTour = TOURS[location.pathname]
  useEffect(() => {
    setTourOpen(false)
    if (!pageTour || location.pathname !== '/app') return
    try {
      if (localStorage.getItem(pageTour.storageKey)) return
    } catch {
      return
    }
    const t = setTimeout(() => setTourOpen(true), 1300)
    return () => clearTimeout(t)
  }, [location.pathname, pageTour])
  const replayTour = () => {
    if (pageTour) setTourOpen(true)
  }

  // One screen after another: the old one fades out, then the new one's rows arrive.
  const { node, screenKey, phase } = useScreenTransition()

  /** The menu's inner blocks, shared by the side of a wide window and the sheet on a phone. */
  const menu = (
    <>
      <Link to="/" aria-label={`${APP_NAME} home`} className="ml-5 inline-flex w-fit items-center rounded-lg">
        <Lockup height={40} eager alt="" className="max-w-none" />
      </Link>

      <nav className="mt-7 min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-1 pl-3 pr-7 [scrollbar-width:thin]" aria-label="Console">
        <ul className="flex flex-col gap-0.5">
          {NAV.map(({ to, label, end }) => (
            <li key={to}>
              <NavLink to={to} end={end} className={({ isActive }) => rowClass(isActive)}>
                {label}
              </NavLink>
            </li>
          ))}
        </ul>

        <button type="button" onClick={toggleMore} aria-expanded={moreOpen} className={cn(ROW, 'mt-4 w-full justify-between text-foreground/75')}>
          More
          <ChevronDown size={18} aria-hidden="true" className={cn('transition-transform duration-200', moreOpen && 'rotate-180')} />
        </button>
        {moreOpen && (
          <ul className="flex flex-col gap-0.5">
            {NAV_MORE.map(({ to, label }) => (
              <li key={to}>
                <NavLink to={to} className={({ isActive }) => rowClass(isActive)}>
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        )}
      </nav>

      <Health status={mcp} className="mt-4 pl-7 pr-6" />

      {/* Who is signed in, and the way into your own account. The photo and the name are one link;
          the log out button stays beside it so a control is never nested in a link. */}
      <div className="mt-3 flex items-center gap-1 pl-3 pr-5">
        {!user ? (
          // The vault screens are open to visitors, so this frame can have nobody signed in: say
          // so, and offer the way in, instead of an empty card.
          <>
            <span className="min-w-0 flex-1 pl-4 text-[15px] text-foreground/75">Not signed in</span>
            <Button asChild variant="secondary" size="default">
              <Link to="/login">
                <LogIn size={17} aria-hidden="true" />
                Sign in
              </Link>
            </Button>
          </>
        ) : (
          <>
            <NavLink to="/app/profile" title="Your profile" className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-full py-1.5 pl-2 pr-3 transition-colors duration-150 hover:bg-foreground/[0.06]">
              <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-ink text-sm font-semibold text-cream dark:bg-[#2a3b4c]">
                <UserDisc src={avatar} name={user.name ?? ''} />
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[15px] font-medium">{user.name ?? 'Signed in'}</span>
                <span className="mt-0.5 block truncate text-sm text-foreground/70">{user.email ?? ''}</span>
              </span>
            </NavLink>
            <Button type="button" variant="ghost" size="icon" onClick={onLogout} aria-label="Log out" title="Log out" className="shrink-0 text-foreground/70">
              <LogOut size={18} aria-hidden="true" />
            </Button>
          </>
        )}
      </div>
    </>
  )

  return (
    <div className={cn('console-shell min-h-dvh w-full bg-background text-foreground lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]', theme === 'dark' && 'dark')}>
      <aside data-tour="rail" className="sticky top-0 z-30 hidden h-dvh flex-col pb-5 pt-4 lg:flex">
        {menu}
        <SideRail where={`${location.pathname} ${moreOpen} ${Boolean(user)}`} />
      </aside>

      {drawerOpen && (
        <>
          <div className="cn-scrim fixed inset-0 z-40 bg-ink/50 lg:hidden" onClick={closeDrawer} aria-hidden="true" />
          <aside
            ref={drawer}
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            className="cn-drawer fixed inset-y-0 left-0 z-50 flex w-[min(19rem,calc(100vw-3.5rem))] flex-col bg-background lg:hidden"
            style={{
              paddingTop: 'calc(1rem + env(safe-area-inset-top))',
              paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))',
              paddingLeft: 'env(safe-area-inset-left)',
            }}
          >
            {menu}
            <Button ref={closeButton} type="button" variant="ghost" size="icon" onClick={closeDrawer} aria-label="Close menu" className="absolute right-5 text-foreground/80" style={{ top: 'calc(0.9rem + env(safe-area-inset-top))' }}>
              <X size={20} aria-hidden="true" />
            </Button>
            <SideRail where={`${location.pathname} ${moreOpen} ${Boolean(user)}`} />
          </aside>
        </>
      )}

      {/* The page. It clips sideways, because the rails in it run to both edges of the window. */}
      <div className="flex min-w-0 flex-col" inert={drawerOpen}>
        <header className="sticky top-0 z-20 bg-background">
          <div className="flex h-16 items-center justify-between gap-3 px-3 sm:px-8 lg:px-12">
            <div className="flex min-w-0 items-center gap-1.5">
              <Button ref={menuButton} type="button" variant="ghost" size="icon" onClick={() => setDrawerOpen(true)} aria-label="Open menu" aria-haspopup="dialog" aria-expanded={drawerOpen} className="shrink-0 lg:hidden">
                <Menu size={20} aria-hidden="true" />
              </Button>
              <p className="flex min-w-0 items-baseline gap-2 text-[15px]">
                <span className="hidden text-foreground/70 lg:inline">Console</span>
                <span aria-hidden="true" className="hidden text-foreground/70 lg:inline">/</span>
                <span className="truncate font-medium">{title}</span>
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
              <Button type="button" variant="secondary" data-tour="command" onClick={() => setCmdOpen(true)} className="mr-1 hidden gap-2.5 pl-4 pr-2.5 font-normal text-foreground/80 sm:inline-flex">
                <Search size={17} aria-hidden="true" />
                Go to
                <kbd className="ml-1 rounded-full bg-foreground/[0.08] px-2.5 py-1 font-sans text-[13px] leading-none text-foreground/75">{cmdKeyLabel}</kbd>
              </Button>
              <Button type="button" variant="ghost" size="icon" onClick={() => setCmdOpen(true)} aria-label="Go to a screen or look up an agent" className="sm:hidden">
                <Search size={19} aria-hidden="true" />
              </Button>

              {pageTour && (
                <Button type="button" variant="ghost" size="icon" onClick={replayTour} aria-label="Show the page tour" title="Page tour">
                  <CircleHelp size={19} aria-hidden="true" />
                </Button>
              )}

              <ThemeToggle />

              {/* Your account: who you are, how the backend is doing, and the way out, one press
                  away on every screen. With nobody signed in it is a plain way in instead. */}
              {!user ? (
                <Button asChild className="ml-1">
                  <Link to="/login">Sign in</Link>
                </Button>
              ) : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      data-tour="account"
                      aria-label="Account menu"
                      className="ml-0.5 grid h-11 w-11 place-items-center rounded-full transition-colors duration-150 hover:bg-foreground/[0.06] data-[state=open]:bg-foreground/[0.1]"
                    >
                      <span className="grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-ink text-[13px] font-semibold text-cream dark:bg-[#2a3b4c]">
                        <UserDisc src={avatar} name={user.name ?? ''} />
                      </span>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-[264px]">
                    <DropdownMenuLabel className="px-3 pb-2 pt-2.5">
                      <span className="block text-base font-semibold text-foreground">{user.name ?? 'Signed in'}</span>
                      <span className="mt-0.5 block truncate text-sm text-foreground/70">{user.email ?? ''}</span>
                    </DropdownMenuLabel>
                    <Health status={mcp} className="px-3 pb-2.5 text-sm" />
                    <DropdownMenuSeparator className="bg-foreground/15" />
                    <DropdownMenuItem className={ITEM} onSelect={() => navigate('/app/profile')}>
                      <User size={17} aria-hidden="true" />
                      Your profile
                    </DropdownMenuItem>
                    {isGuest && (
                      <DropdownMenuItem className={ITEM} onSelect={() => navigate('/login')}>
                        <Lock size={17} aria-hidden="true" className="text-warn" />
                        Sign in to act (guest is read-only)
                      </DropdownMenuItem>
                    )}
                    {pageTour && (
                      <DropdownMenuItem className={ITEM} onSelect={replayTour}>
                        <Compass size={17} aria-hidden="true" />
                        Replay this page's tour
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem className={ITEM} onSelect={onLogout}>
                      <LogOut size={17} aria-hidden="true" />
                      Log out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>

          {/* A guest can look at everything and change nothing. Say it before they try. */}
          {isGuest && (
            <p className="flex items-start gap-2.5 bg-warn/10 px-5 py-2.5 text-[15px] leading-snug sm:px-8 lg:px-12">
              <Lock size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-warn" />
              <span>
                You're browsing read-only as a guest. Registering, approving, and paying won't save.{' '}
                <Link to="/login" className="font-medium underline underline-offset-4">
                  Sign in with your wallet to act
                </Link>
              </span>
            </p>
          )}

          {/* The backend may nap and take about 30 seconds to wake. */}
          {mcp === 'waking' && (
            <p role="status" className="flex items-start gap-2.5 bg-warn/10 px-5 py-2.5 text-[15px] leading-snug sm:px-8 lg:px-12">
              <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-warn" />
              Our server is waking up. Live data appears here in a moment, usually within 30 seconds.
            </p>
          )}
        </header>

        {/* The room at the foot keeps the last row clear of the feedback button. */}
        <main className="flex-1 overflow-x-clip px-5 pb-32 pt-6 sm:px-8 sm:pt-8 lg:px-12">
          <div key={screenKey} className={cn('console-screen', phase !== 'idle' && `phase-${phase}`)}>
            <Suspense fallback={<ScreenLoading />}>{node}</Suspense>
          </div>
        </main>
      </div>

      <CommandBar open={cmdOpen} onClose={() => setCmdOpen(false)} />
      {pageTour && <ConsoleTour open={tourOpen} onClose={() => setTourOpen(false)} steps={pageTour.steps} storageKey={pageTour.storageKey} />}
    </div>
  )
}
