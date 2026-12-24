import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

/**
 * The console's one surface: a plain block with large corners, set apart from the page by its
 * own colour and not by a line around it.
 *
 * Tones exist because a few panels deliberately signal what they are: autopilot is accent
 * because it is the thing that spends without asking, warn and success carry a state. Everything
 * else is `default` and should stay that way, since a block that shouts about itself stops
 * meaning anything once every block does it. ink, lilac, violet and sand are the grounds of the
 * site (styles/frame.css): the colours of everything inside follow from them.
 */
const panelVariants = cva('rounded-panel', {
  variants: {
    tone: {
      default: 'bg-card',
      ink: 'tone tone-ink',
      lilac: 'tone tone-lilac',
      violet: 'tone tone-violet',
      sand: 'tone tone-sand',
      accent: 'bg-accent/[0.08] dark:bg-accent/20',
      brand: 'bg-accent/[0.06] dark:bg-accent/[0.14]',
      circle: 'bg-usdc/[0.08] dark:bg-usdc/[0.14]',
      warn: 'bg-warn/10',
      success: 'bg-ok/10',
    },
    padding: {
      default: 'p-6 sm:p-8',
      sm: 'p-5 sm:p-6',
      none: '',
    },
  },
  defaultVariants: { tone: 'default', padding: 'default' },
})

export interface PanelProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof panelVariants> {}

export const Panel = React.forwardRef<HTMLDivElement, PanelProps>(
  ({ className, tone, padding, ...props }, ref) => (
    <div ref={ref} className={cn(panelVariants({ tone, padding, className }))} {...props} />
  ),
)
Panel.displayName = 'Panel'

export { panelVariants }
