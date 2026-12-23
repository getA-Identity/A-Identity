import { useRef, type KeyboardEvent } from 'react'
import { cn } from '../../../lib/utils'

/**
 * The views of one console page, in one row. The dot is the same one that marks the stop you
 * are at on the long pages of the site: this is where you are.
 *
 * It is a real tab list: one stop for the Tab key, the arrow keys move between the views, and
 * each view is named by its tab. On a phone the row wraps, so no view hides past the edge.
 */
export type TabItem<T extends string> = { id: T; label: string }

export const tabId = (name: string, id: string) => `${name}-tab-${id}`
export const paneId = (name: string, id: string) => `${name}-pane-${id}`

export function TabRow<T extends string>({ tabs, active, onSelect, label, name, tour }: { tabs: readonly TabItem<T>[]; active: T; onSelect: (id: T) => void; label: string; /** Ties the tabs to their panes on this page. */ name: string; tour?: string }) {
  const row = useRef<HTMLDivElement>(null)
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
    <div ref={row} role="tablist" aria-label={label} data-tour={tour} onKeyDown={onKey} className="-mx-3 flex flex-wrap gap-x-1">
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
              'inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[17px] transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              on ? 'font-medium text-foreground' : 'text-foreground/70',
            )}
          >
            <span aria-hidden="true" className={cn('h-2.5 w-2.5 rounded-full border-2 transition-colors duration-150', on ? 'border-accent bg-accent dark:border-[#a884ff] dark:bg-[#a884ff]' : 'border-foreground/35')} />
            {t.label}
          </button>
        )
      })}
    </div>
  )
}
