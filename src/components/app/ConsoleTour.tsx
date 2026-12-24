import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '../ui/button'

/**
 * First-run guided tour.
 *
 * A spotlight travels between real elements (marked with `data-tour` attributes)
 * while a small card explains what each one is for, with Back / Next / Skip.
 * Steps whose target is not on screen (the menu on a phone, a checklist that is
 * already done) are skipped, so the tour never points at nothing.
 *
 * The overlay swallows page interaction while open. Positioning runs on ONE
 * requestAnimationFrame loop: scroll, resize, and DOM listeners only mark the
 * loop dirty; a single callback measures the target once per frame and writes
 * transform and size straight to the spotlight and card elements, with no React
 * state on the hot path. The loop parks once the rect has held still for a few
 * frames and wakes again on the next event. Step-to-step travel gets a 300ms
 * glide (.cn-tour-glide); while the page scrolls the frame is written directly
 * every frame so it stays glued to its target instead of trailing a tween.
 */
export type TourStep = {
  /** Matches an element carrying data-tour="<target>". */
  target: string
  title: string
  body: string
}

type Rect = { top: number; left: number; width: number; height: number }

const PAD = 8
const CARD_W = 340
/** Room kept between the card, the light and the edges of the window. */
const GAP = 12
/** Where the top of a target comes to rest when the card is docked: just under the floating bar. */
const DOCK_TOP = 80
/** The least of a target that still shows what it is. Less than this in the light and it is brought back. */
const MIN_LIT = 48
/** A docked card has to leave this much of the window's height to the target. */
const MIN_ROOM = 160
/** Frames the target rect must hold still before the loop parks. */
const STABLE_FRAMES = 3
/** Step-to-step glide length; mirrors .cn-tour-glide in console.css. */
const GLIDE_MS = 300

/** Room under the page, in the page itself: the body's own height does not grow with a padding. */
function giveRoom(px: string) {
  const page = document.getElementById('console-page')
  if (page) page.style.paddingBottom = px
}

type Place = 'near' | 'beside' | 'dock' | 'half'

/**
 * Where the card goes, from the size of the target alone, so it is known before the page scrolls.
 *
 * near: under the target, or over it. It needs room for the card on both sides of a centred target.
 * beside: the target is too tall for that and there is room at its left or right (the menu).
 * dock: everything else, and always on a phone. The card stands at the foot of the window, the
 * target comes to rest under the bar, and the light ends where the card begins. So the card never
 * lies on the thing it explains, however tall that is.
 * half: a phone on its side, too low for both one over the other. The card takes one side of the
 * window and the light keeps the other.
 */
function placeFor(rect: Rect, card: number, vw: number, vh: number): Place {
  if (vw < 640) return 'dock'
  if ((vh - rect.height) / 2 >= card + GAP * 2) return 'near'
  const side = Math.max(vw - rect.left - rect.width, rect.left)
  if (side >= CARD_W + GAP * 2 && card + GAP * 2 <= vh) return 'beside'
  return vh - DOCK_TOP - card - GAP * 2 < MIN_ROOM ? 'half' : 'dock'
}

/**
 * The card's corner for a target that is where it is now. The card keeps top/left positioning (not
 * transform) because cn-pop-in animates transform and would override an inline one while playing.
 */
function cardPosition(place: Place, rect: Rect, card: number, vw: number, vh: number) {
  if (place === 'dock') return { top: vh - card - GAP, left: vw < 640 ? GAP : Math.max(GAP, Math.min(rect.left, vw - CARD_W - GAP)) }
  // At the left only for a target that lies in the right half.
  if (place === 'half') return { top: Math.max(GAP, vh - card - GAP), left: rect.left > vw / 2 ? GAP : vw - CARD_W - GAP }
  if (place === 'beside') {
    const right = rect.left + rect.width + GAP
    return {
      left: right + CARD_W + GAP <= vw ? right : Math.max(GAP, rect.left - CARD_W - GAP),
      top: Math.min(Math.max(GAP, rect.top + rect.height / 2 - card / 2), vh - card - GAP),
    }
  }
  const below = rect.top + rect.height + GAP
  return {
    top: below + card + GAP <= vh ? below : Math.max(GAP, rect.top - card - GAP),
    left: Math.max(GAP, Math.min(rect.left, vw - CARD_W - GAP)),
  }
}

export default function ConsoleTour({
  open,
  onClose,
  steps: allSteps,
  storageKey,
}: {
  open: boolean
  onClose: () => void
  /** This page's stops, in order; invisible targets are skipped at runtime. */
  steps: TourStep[]
  /** localStorage key marking this page's tour as seen. */
  storageKey: string
}) {
  const [idx, setIdx] = useState(0)
  const spotRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  /** True once the spotlight has been placed at least once this open; the
      first placement never glides, every later step change does. */
  const shownRef = useRef(false)

  // Only steps whose target is actually rendered and visible.
  const steps = useMemo(() => {
    if (!open) return allSteps
    return allSteps.filter((s) => {
      const el = document.querySelector(`[data-tour="${s.target}"]`)
      if (!el) return false
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
  }, [open, allSteps])

  const step = steps[idx]

  // Reset to the first step each time the tour opens.
  useEffect(() => {
    if (open) {
      setIdx(0)
      shownRef.current = false
    }
  }, [open])

  // Bring the target on screen, then track it with the frame loop until its
  // rect stops changing; scroll, resize, and DOM swaps re-arm the loop.
  useEffect(() => {
    if (!open || !step) return
    const spot = spotRef.current
    const card = cardRef.current
    if (!spot || !card) return
    const selector = `[data-tour="${step.target}"]`
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    // The glide is for step-to-step travel only: never on the first placement
    // of a fresh open, never under reduced motion. It ends on the first scroll
    // event (direct tracking takes over) or when its duration runs out.
    let glideTimer: number | undefined
    const endGlide = () => {
      spot.classList.remove('cn-tour-glide')
      if (glideTimer !== undefined) {
        window.clearTimeout(glideTimer)
        glideTimer = undefined
      }
    }
    if (!reduced && shownRef.current) {
      spot.classList.add('cn-tour-glide')
      glideTimer = window.setTimeout(endGlide, GLIDE_MS)
    }

    const target = document.querySelector<HTMLElement>(selector)
    const cardH = () => card.offsetHeight
    /** The target as it is lit, with a little room around it, before the card takes its part. */
    const lit = (b: DOMRect): Rect => ({ top: b.top - PAD, left: b.left - PAD, width: b.width + PAD * 2, height: b.height + PAD * 2 })
    const placeNow = (r: Rect) => placeFor(r, cardH(), window.innerWidth, window.innerHeight)

    // Room under the page while a card is docked, so that even the last block can come up to the bar.
    // It stays until the tour closes: taking it away between two stops would make the page jump.
    const bring = (el: Element, smooth: boolean) => {
      const r = lit(el.getBoundingClientRect())
      const behavior = smooth && !reduced ? 'smooth' : 'auto'
      const place = placeNow(r)
      if (place !== 'dock' && place !== 'half') {
        el.scrollIntoView({ block: 'center', behavior })
        return
      }
      giveRoom(`${window.innerHeight - DOCK_TOP}px`)
      window.scrollTo({ top: Math.max(0, window.scrollY + r.top - DOCK_TOP), behavior })
    }
    /** How often the target was brought back after the page moved under it. */
    let brought = 0

    let raf: number | undefined
    let lastRect: Rect | null = null
    let stable = 0
    let revealed = false

    const frame = () => {
      raf = undefined
      const el = document.querySelector(selector)
      const b = el?.getBoundingClientRect()
      if (!b || b.width <= 0 || b.height <= 0) {
        // Target left the page (a tab or route swap): fade the frame out
        // rather than leaving it parked over nothing, and keep seeking every
        // frame so it comes back the moment the target does.
        if (revealed) {
          revealed = false
          spot.style.opacity = '0'
          card.style.visibility = 'hidden'
        }
        lastRect = null
        stable = 0
        raf = requestAnimationFrame(frame)
        return
      }
      const r = lit(b)
      const moved =
        !lastRect ||
        r.top !== lastRect.top ||
        r.left !== lastRect.left ||
        r.width !== lastRect.width ||
        r.height !== lastRect.height
      if (moved) {
        // Transform moves the spotlight without forcing layout of the page;
        // width/height are written directly and never transition outside the
        // glide. The card is placed in the same pass so it cannot lag.
        spot.style.transform = `translate3d(${r.left}px, ${r.top}px, 0)`
        spot.style.width = `${r.width}px`
        const place = placeNow(r)
        const pos = cardPosition(place, r, cardH(), window.innerWidth, window.innerHeight)
        // The light ends above a docked card. What it hides of a tall target is dark, never covered.
        const height = place === 'dock' ? Math.max(0, Math.min(r.height, pos.top - GAP - r.top)) : r.height
        spot.style.height = `${height}px`
        if (place === 'half' && r.left < pos.left) spot.style.width = `${Math.max(0, Math.min(r.width, pos.left - GAP - r.left))}px`
        card.style.top = `${pos.top}px`
        card.style.left = `${pos.left}px`
        lastRect = r
        stable = 0
      } else {
        stable += 1
      }
      if (!revealed) {
        revealed = true
        shownRef.current = true
        spot.style.visibility = 'visible'
        spot.style.opacity = '1'
        card.style.visibility = 'visible'
        // Only now can it take focus: a hidden element refuses it.
        card.querySelector<HTMLElement>('[data-tour-next]')?.focus({ preventScroll: true })
      }
      // Keep measuring until the rect holds still for a few frames (a smooth
      // scrollIntoView is still in flight until then), then park. The
      // listeners below stay armed and wake the loop again.
      if (stable < STABLE_FRAMES) {
        raf = requestAnimationFrame(frame)
        return
      }
      // A picture that loaded late can push the target under the card. Bring it back, twice at most:
      // after that the page is left alone.
      if (brought < 2 && placeNow(r) === 'dock' && el) {
        const seen = Math.min(r.top + r.height, window.innerHeight - cardH() - GAP * 2) - Math.max(r.top, 0)
        if (seen < Math.min(MIN_LIT, r.height)) {
          brought += 1
          bring(el, true)
        }
      }
    }

    // Handlers only mark the loop dirty and make sure one frame is queued; all
    // reading and writing happens inside the single rAF callback above.
    const wake = () => {
      stable = 0
      if (raf === undefined) raf = requestAnimationFrame(frame)
    }
    const onScroll = () => {
      endGlide()
      wake()
    }

    if (target) bring(target, true)
    frame()
    window.addEventListener('resize', wake)
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    // Route and tab swaps do not necessarily scroll; watching the DOM catches
    // the target vanishing (or returning) while the loop is parked.
    const mo = new MutationObserver(wake)
    mo.observe(document.body, { childList: true, subtree: true })

    return () => {
      if (raf !== undefined) cancelAnimationFrame(raf)
      endGlide()
      mo.disconnect()
      window.removeEventListener('resize', wake)
      document.removeEventListener('scroll', onScroll, { capture: true })
    }
  }, [open, step])

  // Whatever had focus before the tour gets it back afterwards, and the page its own height.
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    return () => {
      giveRoom('')
      if (before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [open])

  const finish = useCallback(() => {
    try {
      localStorage.setItem(storageKey, 'done')
    } catch {
      /* private mode */
    }
    onClose()
  }, [onClose, storageKey])

  // Seen is seen. Unmounting while open means the reader navigated away mid-tour; that
  // is a decision, not an accident, and re-opening on the next visit turned this into a
  // recurring blocker rather than a one-time introduction.
  const seenRef = useRef(storageKey)
  seenRef.current = storageKey
  const openRef = useRef(open)
  openRef.current = open
  useEffect(() => () => {
    if (!openRef.current) return
    try {
      localStorage.setItem(seenRef.current, 'done')
    } catch {
      /* private mode */
    }
  }, [])

  // Keyboard: arrows advance, Escape leaves.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish()
      if (e.key === 'Tab') {
        // The page behind is dimmed and out of reach, so Tab stays on the card.
        const stops = [...(cardRef.current?.querySelectorAll<HTMLElement>('button') ?? [])]
        if (stops.length === 0) return
        e.preventDefault()
        const at = stops.indexOf(document.activeElement as HTMLElement)
        stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus()
      }
      if (e.key === 'ArrowRight') setIdx((i) => Math.min(i + 1, steps.length - 1))
      if (e.key === 'ArrowLeft') setIdx((i) => Math.max(i - 1, 0))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, steps.length, finish])

  if (!open || !step) return null

  const last = idx === steps.length - 1

  return (
    <div
      className="fixed inset-0 z-[80]"
      role="dialog"
      aria-modal="true"
      aria-label="Console tour"
      onPointerDown={(e) => {
        // A press anywhere outside the card leaves the tour, as with every other overlay. If it
        // were swallowed, someone who has already decided what to do would press and see nothing.
        if (cardRef.current?.contains(e.target as Node)) return
        finish()
      }}
    >
      {/* The light: the page dims everywhere except the target, and the 9999px shadow IS the
          dim. Place and size are written by the frame loop, so no React render happens on
          scroll. Hidden until the first measurement places it. */}
      <div
        ref={spotRef}
        className="cn-tour-spot absolute left-0 top-0 rounded-panel ring-[3px] ring-ring"
        style={{ visibility: 'hidden', boxShadow: '0 0 0 9999px rgba(15, 26, 38, 0.6)' }}
      />

      {/* The card is a new element at every step, so its entrance plays again; the frame loop
          writes its place in the same pass as the light. */}
      <div key={idx} ref={cardRef} className="cn-pop-in absolute rounded-panel bg-card p-5 max-sm:!w-[calc(100vw-24px)] shadow-[0_24px_60px_-20px_rgba(15,26,38,0.6)]" style={{ visibility: 'hidden', width: CARD_W }}>
        <div className="flex items-start justify-between gap-3">
          <p className="pt-2 text-small tabular-nums text-foreground/75">
            {idx + 1} of {steps.length}
          </p>
          <Button type="button" variant="ghost" size="icon" onClick={finish} aria-label="Skip the tour" className="-mr-2 -mt-2">
            <X size={20} aria-hidden="true" />
          </Button>
        </div>
        <div aria-live="polite">
          <h3 className="mt-1 text-sub font-semibold">{step.title}</h3>
          <p className="mt-2 text-body text-foreground/80">{step.body}</p>
        </div>
        <div className="mt-5 flex items-center gap-2">
          <Button type="button" data-tour-next onClick={() => (last ? finish() : setIdx((i) => i + 1))}>
            {last ? 'Done' : 'Next'}
          </Button>
          {idx > 0 && (
            <Button type="button" variant="ghost" onClick={() => setIdx((i) => i - 1)}>
              Back
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
