import { type ReactNode } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Check } from 'lucide-react'
import { EASE_GLIDE } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { Coin } from './Rail'

/**
 * Steps down a rail. The rail stands upright on the left, each step is a stop on it, and the
 * token waits at the step you are on. When the step changes the token rolls to it.
 *
 * Use it only for a real order: first this, then that. The state is also said in words for a
 * screen reader, because a token on a line says nothing to one.
 */
export type RailStep = { id: string; title: ReactNode; state: 'done' | 'now' | 'next'; aside?: ReactNode; children?: ReactNode }

const SAID = { done: 'Done: ', now: 'Now: ', next: 'Later: ' } as const

export function RailSteps({ steps, name, className, size = 'default' }: { steps: readonly RailStep[]; /** Unique on the page: ties the token to this rail. */ name: string; className?: string; size?: 'default' | 'sm' }) {
  const reduced = useReducedMotion() ?? false
  const turn = steps.findIndex((s) => s.state === 'now')
  const sm = size === 'sm'
  return (
    <ol className={cn('rail-steps relative', sm ? 'rail-steps-sm' : '', className)}>
      {steps.map((s) => (
        <li key={s.id} id={s.id} className="relative" aria-current={s.state === 'now' ? 'step' : undefined}>
          <span aria-hidden="true" className="rail-stop">
            {s.state === 'now' ? (
              <motion.span layoutId={`rail-token-${name}`} className="rail-stop-token" transition={{ duration: reduced ? 0 : 0.7, ease: EASE_GLIDE }}>
                <motion.span className="block" animate={{ rotate: reduced ? 0 : turn * 210 }} initial={false} transition={{ duration: 0.7, ease: EASE_GLIDE }}>
                  <Coin size={sm ? 40 : 56} eager className="h-full w-full" />
                </motion.span>
              </motion.span>
            ) : (
              <span className={cn('rail-stop-dot', s.state === 'done' ? 'rail-stop-done' : '')}>{s.state === 'done' && <Check size={sm ? 12 : 15} strokeWidth={3} />}</span>
            )}
          </span>
          <div className="rail-step-body">
            <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1">
              <h3 className={cn('font-semibold tracking-[-0.018em]', sm ? 'text-[17px]' : 'text-[clamp(1.25rem,1.14rem+0.5vw,1.625rem)] leading-[1.2]', s.state === 'next' && 'text-foreground/75')}>
                <span className="sr-only">{SAID[s.state]}</span>
                {s.title}
              </h3>
              {s.aside && <span className="text-[15px] text-foreground/70">{s.aside}</span>}
            </div>
            {s.children && <div className={cn('text-foreground/80', sm ? 'mt-1 text-[15px]' : 'mt-3 text-[17px] leading-relaxed')}>{s.children}</div>}
          </div>
        </li>
      ))}
    </ol>
  )
}
