/**
 * One movement of the whole window at a time: from page to page along the rail, or from one set
 * of colours into the next. The browser plays both on pictures of the page (a view transition).
 *
 * While such a picture is up nothing under it can be pressed: the browser gives the press to the
 * picture. So a press ends the movement at once and is then handed on to what lies under it.
 * Nobody ever has to wait until the site stops moving.
 */
export type Move = 'page' | 'mood'

let running: { end: () => void } | null = null

/** Whether the browser can do it, the tab is in front and the visitor wants to see it. */
export const canMove = () =>
  typeof document.startViewTransition === 'function' && document.visibilityState === 'visible' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** The press that ended a movement belongs to the page: this gives it the click it would have had. */
function handOn(e: MouseEvent) {
  const root = document.documentElement
  if (e.target !== root) return
  const under = document.elementFromPoint(e.clientX, e.clientY)
  if (!under || under === root) return
  e.stopImmediatePropagation()
  under.closest<HTMLElement>('input, textarea, select')?.focus()
  under.dispatchEvent(new MouseEvent('click', e))
}

/**
 * Plays `change` as a movement. For styles/travel.css and moods.css <html> says which kind it is
 * (data-travel), and from the moment the old picture is taken also that the new one is being
 * drawn (data-leg="in").
 */
export function move(kind: Move, change: () => void | Promise<void>) {
  running?.end()
  const root = document.documentElement
  delete root.dataset.leg
  root.dataset.travel = kind
  const picture = document.startViewTransition(() => {
    if (running === mine) root.dataset.leg = 'in'
    return change()
  })
  const end = () => picture.skipTransition()
  const press = () => {
    end()
    window.addEventListener('click', handOn, { capture: true, once: true })
  }
  // A page that is still coming in gives way to somebody who reads on. The colours can go on
  // opening meanwhile: what is in that picture is the page itself.
  const read = kind === 'page' ? (['wheel', 'keydown', 'touchmove'] as const) : []
  window.addEventListener('pointerdown', press, { capture: true, passive: true, once: true })
  for (const r of read) window.addEventListener(r, end, { passive: true, once: true })
  const mine = { end }
  running = mine
  const over = () => {
    window.removeEventListener('pointerdown', press, { capture: true })
    for (const r of read) window.removeEventListener(r, end)
    if (running !== mine) return
    running = null
    delete root.dataset.travel
    delete root.dataset.leg
  }
  picture.finished.then(over, over)
}
