import { motion, useReducedMotion } from 'framer-motion'
import { EASE_GLIDE } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { Coin } from '../site/Rail'

/**
 * The topics of the blog as stops along a rail. The token stands at the one you chose; choose
 * another and it rolls there, and the wall below is built again from those posts.
 */
export function Topics({ topics, picked, onPick, label, all }: { topics: readonly string[]; picked: string | null; onPick: (topic: string | null) => void; label: string; all: string }) {
  const reduced = useReducedMotion() ?? false
  const stops = [null, ...topics]
  const at = stops.indexOf(picked)
  return (
    <div className="no-scrollbar -mx-[var(--gutter)] overflow-x-auto px-[var(--gutter)]">
      <div role="group" aria-label={label} className="topics">
        {stops.map((name) => {
          const on = name === picked
          return (
            <button
              key={name ?? 'all'}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(name)}
              className={cn(
                'relative min-w-14 rounded-card px-3.5 text-small transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                on ? 'font-medium text-foreground' : 'text-foreground/75 hover:text-foreground',
              )}
            >
              <span aria-hidden="true" className="topics-stop">
                <span className="topics-dot" />
                {on && (
                  <motion.span layoutId="blog-topic-token" className="topics-token" transition={{ duration: reduced ? 0 : 0.8, ease: EASE_GLIDE }}>
                    <motion.span className="block" initial={false} animate={{ rotate: reduced ? 0 : at * 190 }} transition={{ duration: 0.8, ease: EASE_GLIDE }}>
                      <Coin size={56} eager className="h-full w-full" />
                    </motion.span>
                  </motion.span>
                )}
              </span>
              <span className="flex min-h-11 items-center justify-center whitespace-nowrap">{name ?? all}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
