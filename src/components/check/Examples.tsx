import { type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Band, nth } from '../site/Band'
import { Coin } from '../site/Rail'

/**
 * Real things to try, right under the rail. Each is a token: press one and it goes through the
 * gate above, and its place here stays empty until it has been answered. What you see is what
 * goes into the field, so nothing about an example is hidden.
 */
export type Example = {
  label: string
  /** What goes into the field. Null while the page is still asking the server for it. */
  value: string | null
  /** The value, short enough to stand on a card. */
  shown?: string
}

const COLS: Record<number, string> = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3' }

export default function Examples({
  title = 'Or press a real one',
  aside,
  examples,
  active,
  onPress,
  disabled = false,
  children,
}: {
  title?: string
  aside?: ReactNode
  examples: readonly Example[]
  /** What is being checked right now, as it stands in the field. */
  active: string | null
  onPress: (value: string) => void
  disabled?: boolean
  /** Something the visitor has to know before using the field: a pause, the wallet that pays. */
  children?: ReactNode
}) {
  return (
    <Band size="tight" label="Examples">
      {children && <div className="mb-8 space-y-4">{children}</div>}
      <div className="flex flex-wrap items-center justify-between gap-x-10 gap-y-1 pb-4">
        <h2 className="text-small font-medium text-foreground/80">{title}</h2>
        {aside && <p className="text-small text-foreground/80">{aside}</p>}
      </div>
      <ul className={cn('grid gap-[var(--gap)]', COLS[examples.length])}>
        {examples.map((t, i) => {
          const gone = t.value === null || (disabled && t.value === active)
          const off = disabled || t.value === null
          return (
            <li key={t.label} className="rise" style={nth(i)}>
              {/* Not the disabled attribute: a keyboard would lose its place the moment it is pressed. */}
              <button
                type="button"
                aria-disabled={off || undefined}
                onClick={() => !off && t.value !== null && onPress(t.value)}
                className="check-token group flex h-full w-full cursor-pointer items-center gap-5 rounded-panel bg-card p-6 text-left text-card-foreground transition-colors duration-200 hover:bg-row focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring aria-disabled:cursor-default aria-disabled:hover:bg-card sm:max-lg:flex-col sm:max-lg:items-start"
              >
                <span aria-hidden="true" className="relative block h-16 w-16 shrink-0">
                  <span className={cn('absolute inset-0 rounded-full border-2 border-dashed border-foreground/30 transition-opacity duration-200', !gone && 'opacity-0')} />
                  <Coin size={64} eager className={cn('check-token-coin h-full w-full', gone && 'check-token-gone')} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sub font-semibold">{t.label}</span>
                  <span className="mt-1 block truncate font-mono text-small text-foreground/80">{t.shown ?? t.value ?? 'Reading it'}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </Band>
  )
}
