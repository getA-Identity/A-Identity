import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { EASE_ENTER, EASE_GLIDE } from '../../../lib/motion'
import { Coin, Rail } from '../../site/Rail'
import { digits, usdc } from '../money'

/**
 * The payments that wait for a person, as tokens standing in line on the rail. The oldest is in
 * front, at the right. When one is answered it rolls off and the line moves up, so the picture
 * is always the list under it and never more. It stands on violet, the ground where you decide.
 *
 * Only payments that really wait are counted. One that was sent and has no receipt yet may have
 * arrived, so it gets its own line and never the words "nothing is sent".
 */
const SHOWN = 4
const SIZE = 84

export default function WaitingRail({
  waiting,
  prepared,
  unconfirmed,
  loading,
  unread = false,
}: {
  waiting: readonly { id: string; amount: number }[]
  /** Approved and not sent yet. */
  prepared: number
  /** Sent, with no receipt yet. */
  unconfirmed: number
  loading: boolean
  /** The list did not come back, so nobody can say that nothing waits. */
  unread?: boolean
}) {
  const reduced = useReducedMotion() ?? false
  const n = waiting.length
  const total = waiting.reduce((sum, w) => sum + w.amount, 0)
  const line = waiting.slice(0, SHOWN)
  return (
    <section aria-label="Waiting for you" className="tone tone-violet flex h-full min-h-[340px] flex-col overflow-hidden rounded-panel">
      <div className="px-6 pt-6 sm:px-8 sm:pt-8" aria-live="polite">
        <h2 className="text-title font-semibold [text-wrap:balance]">
          {loading ? 'Reading your payments' : unread ? 'We could not see what waits.' : n === 0 ? 'Nothing waits for you.' : n === 1 ? '1 payment waits for you.' : `${n} payments wait for you.`}
        </h2>
        {!loading && (
          <p className="mt-2 text-body text-foreground/90">{unread ? 'The list of payments did not come back. A payment that needs your yes still waits for it.' : n === 0 ? 'A payment above a limit stops here first.' : `${usdc(total)}, not sent before you say yes.`}</p>
        )}
        {prepared > 0 && (
          <p className="mt-1.5 text-small text-foreground/90">
            {prepared} more {prepared === 1 ? 'is' : 'are'} cleared and not sent yet.
          </p>
        )}
        {unconfirmed > 0 && (
          <p className="mt-1.5 text-small text-foreground/90">
            {unconfirmed} more {unconfirmed === 1 ? 'was sent and is' : 'were sent and are'} not confirmed yet.
          </p>
        )}
      </div>
      <div aria-hidden="true" className="mt-auto flex flex-row-reverse items-end gap-4 px-6 pt-6 sm:px-8">
        <AnimatePresence initial={false} mode="popLayout">
          {line.map((w) => (
            <motion.span
              key={w.id}
              layout={reduced ? false : 'position'}
              initial={{ opacity: 0, x: reduced ? 0 : -60 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduced ? { opacity: 0 } : { x: 420, transition: { duration: 0.9, ease: EASE_GLIDE } }}
              transition={{ duration: 0.6, ease: EASE_ENTER }}
              className="flex min-w-0 flex-col items-center gap-2"
            >
              <span className="text-small font-medium tabular-nums">{digits(w.amount)}</span>
              <motion.span className="-mb-[3px] block max-w-full" exit={reduced ? undefined : { rotate: 900, transition: { duration: 0.9, ease: EASE_GLIDE } }}>
                <Coin size={SIZE} eager className="h-auto max-w-full" />
              </motion.span>
            </motion.span>
          ))}
        </AnimatePresence>
        {n > SHOWN && <span className="mb-8 mr-auto shrink-0 text-small text-foreground/90">and {n - SHOWN} more</span>}
      </div>
      <Rail height={16} className="relative z-[1] shrink-0" />
      <div className="h-7 shrink-0" />
    </section>
  )
}
