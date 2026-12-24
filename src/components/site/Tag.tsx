import { type ReactNode } from 'react'
import { cn } from '../../lib/utils'

/**
 * A small label that says what kind of thing you are looking at: live, an example, a testnet, a
 * plan. The word carries it; the colour only helps.
 */
const TONE = {
  plain: 'bg-foreground/[0.07] text-foreground/80',
  live: 'bg-ok/10 text-ok',
  careful: 'bg-warn/10 text-warn',
  stop: 'bg-danger/10 text-danger',
  accent: 'bg-row text-accent',
  onInk: 'bg-foreground/[0.12] text-foreground/90',
} as const

export function Tag({ tone = 'plain', children, className }: { tone?: keyof typeof TONE; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex min-h-7 items-center rounded-full px-3 text-tiny font-medium', TONE[tone], className)}>{children}</span>
}
