import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

/**
 * The one button. A pill in three heights: 52 px for the one thing a page wants, 44 px for
 * everything else, 36 px inside the console's tables. Its colours come from the ground it stands
 * on, so it is violet on cream and white on violet without being told.
 *
 * It answers a pointer with colour, an arrow at its end moves on by three pixels, and it gives
 * way a little when it is pressed. It never grows: a growing button blurs its own words.
 */
const buttonVariants = cva(
  'btn inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap border border-transparent font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-60',
  {
    variants: {
      variant: {
        default: 'bg-action text-action hover:bg-action-hover',
        // The ink at a whisper, so it reads as a button on every ground.
        secondary: 'bg-foreground/[0.08] text-foreground hover:bg-foreground/[0.14]',
        inverse: 'bg-foreground text-background hover:bg-foreground/85',
        outline: 'border-foreground/20 bg-transparent text-foreground hover:border-foreground/45 hover:bg-foreground/[0.05]',
        ghost: 'text-foreground hover:bg-foreground/[0.07]',
        link: 'text-accent underline-offset-4 hover:underline',
      },
      size: {
        default: 'min-h-11 px-5 py-2 text-small',
        lg: 'min-h-[52px] px-7 py-2.5 text-base',
        sm: 'min-h-9 px-4 py-1.5 text-small',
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
