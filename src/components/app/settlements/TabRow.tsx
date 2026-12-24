import { useRef, type KeyboardEvent } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { EASE_ENTER } from '../../../lib/motion'
import { cn } from '../../../lib/utils'

/**
 * The views of one console page, in one row of one pill. A single plate marks the view you are on
 * and slides to the next one, so the eye follows it to what changed.
 *
 * It is a real tab list: one stop for the Tab key, the arrow keys move between the views, and
 * each view is named by its tab. On a phone the tabs draw closer, and wrap only when they must.
 */
export type TabItem<T extends string> = { id: T; label: string }

export const tabId = (name: string, id: string) => `${name}-tab-${id}`
export const paneId = (name: string, id: string) => `${name}-pane-${id}`

export function TabRow<T extends string>({ tabs, active, onSelect, label, name, tour }: { tabs: readonly TabItem<T>[]; active: T; onSelect: (id: T) => void; label: string; /** Ties the tabs to their panes on this page. */ name: string; tour?: string }) {
  const row = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion() ?? false
  const onKey = (e: KeyboardEvent) => {
    const at = tabs.findIndex((t) => t.id === active)
    const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null
    if (to === null) return
    e.preventDefault()
    const next = tabs[(to + tabs.length) % tabs.length]
    onSelect(next.id)
    row.current?.querySelector<HTMLElement>(`#${tabId(name, next.id)}`)?.focus()
  }
  return (
    <div ref={row} role="tablist" aria-label={label} data-tour={tour} onKeyDown={onKey} className="flex w-fit max-w-full flex-wrap gap-1 rounded-panel bg-card p-1.5">
      {tabs.map((t) => {
        const on = t.id === active
        return (
          <button
            key={t.id}
            id={tabId(name, t.id)}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={on ? paneId(name, t.id) : undefined}
            tabIndex={on ? 0 : -1}
            onClick={() => onSelect(t.id)}
            className={cn(
              'relative inline-flex min-h-11 cursor-pointer items-center rounded-full px-3 text-small sm:px-5 font-medium transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              on ? 'text-background' : 'text-foreground/80 hover:bg-foreground/[0.06] hover:text-foreground',
            )}
          >
            {on && <motion.span aria-hidden="true" layoutId={`tab-plate-${name}`} transition={{ duration: reduced ? 0 : 0.42, ease: EASE_ENTER }} className="absolute inset-0 rounded-full bg-foreground forced-colors:bg-[Highlight]" />}
            <span className="relative">{t.label}</span>
          </button>
        )
      })}
    </div>
  )
}
