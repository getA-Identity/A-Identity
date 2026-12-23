import type { ReactNode } from 'react'
import { cn } from '../../../lib/utils'

/** A field with its name above it and, if it needs one, a line of help under it. */
export function Field({ id, label, hint, children, className }: { id: string; label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-base font-medium">
        {label}
      </label>
      <div className="mt-2">{children}</div>
      {hint && <p className="mt-2 text-[15px] leading-snug text-foreground/75">{hint}</p>}
    </div>
  )
}

/** One of a few choices, as a pill that stays pressed. */
export function Choice({ on, onClick, children, label, className }: { on: boolean; onClick: () => void; children: ReactNode; label?: string; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      className={cn(
        'inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-base transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
        on ? 'bg-ink font-medium text-cream dark:bg-foreground dark:text-background' : 'bg-foreground/[0.07] hover:bg-foreground/[0.13]',
        className,
      )}
    >
      {children}
    </button>
  )
}
