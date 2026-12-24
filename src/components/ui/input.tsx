import * as React from 'react'
import { cn } from '../../lib/utils'

/**
 * shadcn-style Input. A thin, prop-forwarding wrapper over the native <input>
 * (value/onChange/disabled/etc. all pass straight through), styled with the
 * brand tokens so it themes light/dark. Drop-in for existing text inputs.
 */
const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex min-h-[52px] w-full rounded-card border border-foreground/20 bg-card px-4 py-2.5 text-base text-foreground transition-colors duration-150',
        'placeholder:text-foreground/60',
        'hover:border-foreground/35 focus:border-accent focus:outline-hidden focus:ring-2 focus:ring-ring/35',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  ),
)
Input.displayName = 'Input'

export { Input }
