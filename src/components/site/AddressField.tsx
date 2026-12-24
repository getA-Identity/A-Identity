import { type FormEvent, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'

/**
 * The one field of the product: an address, an agent number or a payment link goes in here.
 *
 * It looks the same wherever it stands, so a visitor who has used it once knows it. The form
 * has a real target, so it works before any script does; a page that answers in place calls
 * preventDefault in onSubmit. The font is mono because what goes in is data. The field is white in
 * every colour set, so its button keeps the violet of the light grounds: on a dark ground a button
 * is white, and that would be white on white here.
 */
export type FieldExample = { label: string; value: string }

export function AddressField({
  id,
  label,
  hint,
  value,
  onChange,
  onSubmit,
  action,
  name = 'q',
  placeholder = '0x...',
  button = 'Check',
  busy = false,
  busyLabel = 'Checking',
  examples,
  onExample,
  autoFocus,
  disabled = false,
  maxLength,
  className,
}: {
  id: string
  label: ReactNode
  /** One line under the field: what may go in, what it costs. */
  hint?: ReactNode
  value: string
  onChange: (value: string) => void
  onSubmit: (e: FormEvent<HTMLFormElement>) => void
  /** Where a plain GET goes when scripts have not arrived. */
  action?: string
  name?: string
  placeholder?: string
  button?: ReactNode
  busy?: boolean
  busyLabel?: string
  /** Real things to try, offered as small tokens under the field. */
  examples?: readonly FieldExample[]
  onExample?: (value: string) => void
  autoFocus?: boolean
  /** For a page that cannot take another one now, a payment under way for example. */
  disabled?: boolean
  maxLength?: number
  className?: string
}) {
  return (
    <form
      action={action}
      method="get"
      onSubmit={(e) => {
        // The button stays reachable while a check runs, so the press is stopped here.
        if (busy) e.preventDefault()
        else onSubmit(e)
      }}
      className={cn('w-full max-w-[560px]', className)}>
      <label htmlFor={id} className="text-small font-medium">
        {label}
      </label>
      <div className="mt-2 flex items-center gap-1.5 rounded-full bg-white p-1.5 text-ink [--action-hover:#4f2fa8] [--action-words:#ffffff] [--action:#7342e2] shadow-[0_1px_0_rgba(25,40,55,0.12),0_14px_34px_-14px_rgba(25,40,55,0.4)] focus-within:ring-[3px] focus-within:ring-accent dark:focus-within:ring-[#a884ff]">
        <input
          id={id}
          name={name}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          autoFocus={autoFocus}
          disabled={disabled}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="min-w-0 flex-1 bg-transparent py-2.5 pl-4 pr-1 font-mono text-base text-ink outline-hidden placeholder:text-ink/60"
        />
        <Button type="submit" disabled={disabled} aria-disabled={busy || undefined} className="shrink-0 disabled:opacity-100 aria-disabled:opacity-100">
          {busy ? (
            <>
              <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white/35 border-t-white motion-reduce:animate-none" />
              {busyLabel}
            </>
          ) : (
            button
          )}
        </Button>
      </div>
      {hint && (
        <p id={`${id}-hint`} className="mt-3 text-small leading-snug opacity-85">
          {hint}
        </p>
      )}
      {examples && examples.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-small opacity-85">Try</span>
          {examples.map((x) => (
            <button
              key={x.value}
              type="button"
              disabled={disabled}
              onClick={() => (onExample ? onExample(x.value) : onChange(x.value))}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-foreground/[0.07] pl-2 pr-4 text-small font-medium transition-colors duration-200 hover:bg-foreground/[0.15] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img src="/scene/coin-128.webp" alt="" aria-hidden="true" width={28} height={28} className="h-7 w-7 rounded-full" />
              {x.label}
            </button>
          ))}
        </div>
      )}
    </form>
  )
}
