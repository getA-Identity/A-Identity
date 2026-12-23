import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { EASE_ENTER, EASE_GLIDE } from '../../../lib/motion'
import { Coin, Rail } from '../../site/Rail'

/**
 * The payments that wait for a person, as tokens standing in line on the rail. The oldest is in
 * front, at the right. When one is answered it rolls off and the line moves up, so the picture
 * is always the list under it and never more.
 */
const SHOWN = 5
const SIZE = 52

export default function WaitingRail({ waiting, prepared, loading }: { waiting: readonly { id: string; amount: number }[]; /** Approved and not sent yet. */ prepared: number; loading: boolean }) {
  const reduced = useReducedMotion() ?? false
  const n = waiting.length
  const total = waiting.reduce((sum, w) => sum + w.amount, 0)
  const line = waiting.slice(0, SHOWN)
  return (
    <section aria-label="Waiting for you" className="flex min-h-[252px] flex-col overflow-hidden rounded-[24px] bg-ink text-cream">
      <div className="px-5 pt-5 sm:px-7 sm:pt-7" aria-live="polite">
        <h2 className="text-[clamp(1.375rem,1.2rem+0.7vw,1.75rem)] font-semibold leading-[1.12] tracking-[-0.026em]">
          {loading ? 'Reading your payments' : n === 0 ? 'Nothing waits for you.' : n === 1 ? '1 payment waits for you.' : `${n} payments wait for you.`}
        </h2>
        {!loading && (
          <p className="mt-2 text-[17px] leading-snug text-cream/85">
            {n === 0 ? 'A payment above a limit stops here first.' : `${total.toFixed(2)} USDC. Nothing is sent before you say yes.`}
          </p>
        )}
        {prepared > 0 && <p className="mt-1.5 text-[15px] text-cream/85">{prepared} more {prepared === 1 ? 'is' : 'are'} cleared and not sent yet.</p>}
      </div>
      <div aria-hidden="true" className="mt-auto flex flex-row-reverse items-end gap-4 px-7 pt-5">
        <AnimatePresence initial={false} mode="popLayout">
          {line.map((w) => (
            <motion.span
              key={w.id}
              layout={reduced ? false : 'position'}
              initial={{ opacity: 0, x: reduced ? 0 : -60 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduced ? { opacity: 0 } : { x: 420, transition: { duration: 0.9, ease: EASE_GLIDE } }}
              transition={{ duration: 0.6, ease: EASE_ENTER }}
              className="flex shrink-0 flex-col items-center gap-1.5"
            >
              <span className="text-sm font-medium tabular-nums text-cream/85">{w.amount < 0.01 ? w.amount.toFixed(4) : w.amount.toFixed(2)}</span>
              <motion.span className="block" exit={reduced ? undefined : { rotate: 900, transition: { duration: 0.9, ease: EASE_GLIDE } }}>
                <Coin size={SIZE} eager />
              </motion.span>
            </motion.span>
          ))}
        </AnimatePresence>
        {n > SHOWN && <span className="mb-4 mr-auto text-[15px] text-cream/85">and {n - SHOWN} more</span>}
      </div>
      <Rail height={16} className="shrink-0" />
      <div className="h-6 shrink-0" />
    </section>
  )
}
