import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

/**
 * The one button. A pill in three heights: 36, 44 and 52 px. It answers a pointer with colour
 * in 150 ms and never by growing, because a growing button blurs its own words and nudges its
 * neighbours. `asChild` lets it wrap a react-router <Link> or an <a> without changing markup
 * semantics.
 */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-[background-color,border-color,color,filter] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        // Primary CTA, brand purple pill, white text (was bg-accent text-white).
        default: 'bg-accent text-white hover:bg-accent-deep',
        // Secondary: the ink at a whisper, so it reads as a button on cream and on white alike.
        secondary: 'bg-foreground/[0.07] text-foreground hover:bg-foreground/[0.12]',
        // Inverse, solid neutral that flips with the theme (was bg-ink text-white).
        inverse: 'bg-foreground text-background hover:bg-foreground/85',
        // Outline, bordered, transparent fill.
        outline: 'border border-foreground/20 bg-transparent text-foreground hover:border-foreground/40 hover:bg-foreground/[0.04]',
        // Ghost, no chrome until hover.
        ghost: 'text-foreground hover:bg-foreground/[0.06]',
        // Link, inline text action.
        link: 'text-accent underline-offset-4 hover:underline',
      },
      size: {
        default: 'min-h-11 px-5 py-2 text-[15px]',
        lg: 'min-h-[52px] px-7 py-2.5 text-base',
        sm: 'min-h-9 px-4 py-1.5 text-sm',
        icon: 'h-11 w-11',
      },
      shape: {
        pill: 'rounded-full',
        rounded: 'rounded-xl',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
      shape: 'pill',
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, shape, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, shape, className }))}
        {...props}
      />
    )
  },
)
Button.displayName = 'Button'

export { Button, buttonVariants }
