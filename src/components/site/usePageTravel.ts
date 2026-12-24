import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FOOTER_COLUMNS, NAV_MAIN } from '../../lib/brand'
import { tabIsOld } from '../../lib/fresh'
import { canMove, move } from '../../lib/travel'

/**
 * From one page to the next along the rail.
 *
 * The whole site stands on one rail, so a new page does not blink into place: it comes in from
 * the side and pushes the old one out, and the bar stays where it is. Forward is to the right in
 * the order of the menu, back is to the left.
 *
 * Only a plain press on a link between two public pages travels. The browser's own back and
 * forward, a link with an anchor, a new tab, a visitor who asked for less motion and a browser
 * without view transitions all change pages the plain way.
 */
export type PageAt = (pathname: string) => (() => Promise<unknown>) | null

/** The pages in the order they stand: home, the bar from left to right, then the rest. */
const ORDER = ['/', ...new Set([...NAV_MAIN, ...FOOTER_COLUMNS.flatMap((c) => c.links)].filter((l) => l.href.startsWith('/')).map((l) => l.href))]
const placeOf = (path: string) => ORDER.findIndex((o) => path === o || (o !== '/' && path.startsWith(`${o}/`)))

function isBack(from: string, to: string): boolean {
  if (from.startsWith(`${to}/`)) return true
  const a = placeOf(from)
  const b = placeOf(to)
  return a >= 0 && b >= 0 && b < a
}

/** The address behind a link, if it is one of ours that a plain press would open in this tab. */
function linkOf(target: EventTarget | null): URL | null {
  const a = target instanceof Element ? target.closest('a[href]') : null
  if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== '_self') || a.hasAttribute('download')) return null
  const url = new URL(a.href)
  return url.origin === window.location.origin && url.pathname !== window.location.pathname ? url : null
}

/** Set while a public page is mounted, for the one form that opens a page by itself. */
let go: ((to: string) => boolean) | null = null
/** Travels to an address. False when that is not possible now, and the caller changes pages itself. */
export const travelTo = (to: string): boolean => go?.(to) ?? false

export function usePageTravel(pageAt: PageAt) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const arrived = useRef<(() => void) | null>(null)
  /** Counts the presses, so that a slow page never opens over the one somebody asked for after it. */
  const asked = useRef(0)

  // The new page is in the document: the picture of it can be taken.
  useLayoutEffect(() => {
    arrived.current?.()
    arrived.current = null
  }, [pathname])

  const travel = useCallback(
    (to: string): boolean => {
      const url = new URL(to, window.location.origin)
      const mine = ++asked.current
      const load = pageAt(url.pathname)
      if (!load) return false
      // The site was published again while this tab was open: the next page is the new one.
      if (tabIsOld()) {
        window.location.assign(url.href)
        return true
      }
      if (url.hash || !canMove()) return false
      const from = window.location.pathname
      const path = url.pathname + url.search
      const start = () => {
        // Somebody pressed another link, or the browser's own back, while the file was on its way.
        if (mine !== asked.current || window.location.pathname !== from) return
        document.documentElement.style.setProperty('--way', isBack(from, url.pathname) ? '-1' : '1')
        move(
          'page',
          () =>
            new Promise<void>((resolve) => {
              arrived.current?.()
              arrived.current = resolve
              navigate(path)
              // Never hold the page still for long, whatever happens to the new one.
              window.setTimeout(resolve, 900)
            }),
        )
      }
      // The file of a page that a newer version has replaced is gone from the server: open the address anew.
      load().then(start, () => window.location.assign(path))
      return true
    },
    [navigate, pageAt],
  )

  useEffect(() => {
    go = travel
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const url = linkOf(e.target)
      if (!url) return
      // The link's own handlers still run (the menu closes); only its jump is taken over.
      if (travel(url.pathname + url.search + url.hash)) e.preventDefault()
    }
    // The page behind a link is fetched as soon as somebody points at it.
    const warmed = new Set<string>()
    const warm = (e: Event) => {
      const url = linkOf(e.target)
      if (!url || warmed.has(url.pathname)) return
      warmed.add(url.pathname)
      pageAt(url.pathname)?.().catch(() => warmed.delete(url.pathname))
    }
    // In the capture phase, so that it is before the router's own handler on the link.
    document.addEventListener('click', onClick, true)
    document.addEventListener('pointerover', warm, { passive: true })
    document.addEventListener('focusin', warm)
    document.addEventListener('touchstart', warm, { passive: true })
    return () => {
      go = null
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('pointerover', warm)
      document.removeEventListener('focusin', warm)
      document.removeEventListener('touchstart', warm)
    }
  }, [travel, pageAt])
}
