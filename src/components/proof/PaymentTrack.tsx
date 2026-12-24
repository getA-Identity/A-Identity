import { useState, type ReactNode } from 'react'
import { Coin, Rail } from '../site/Rail'
import { DisplayHeading } from '../ui/display'
import { nth } from '../site/Band'

/**
 * The newest payments of a log, each one a token on the rail.
 *
 * Press a token and its receipt lies open beside the list: how much, for what, whose money it was
 * and where its receipt is. The list under the tokens holds the same payments as rows, so
 * nothing has to be pressed to read them, and pointing at a row lights up its token.
 */
export type Payment = {
  key: string
  /** The number, then its unit: "0.005 USDC". */
  amount: string
  /** What was bought, in a few words: "for a risk check, through Circle". */
  what: ReactNode
  /** "14d ago", or null when the log kept no time. */
  when: string | null
  /** Whose money it was, and anything else a reader must not miss. */
  chips?: ReactNode
  /** The receipt, as a link where there is one. */
  link: ReactNode
  /** What a screen reader hears for the token. */
  said: string
}

/** One payment as a row: amount, whose, when, receipt. Every row of a page is equally high. */
export function PaymentRow({ p, i = 0, on = false, onPoint }: { p: Payment; i?: number; on?: boolean; onPoint?: () => void }) {
  return (
    <li onPointerEnter={onPoint} data-on={on || undefined} className="proof-row rise grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1.5 py-4 sm:min-h-[84px] sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_auto] sm:py-3" style={nth(i)}>
      <span className="min-w-0">
        <span className="block text-body font-semibold leading-snug tabular-nums">{p.amount}</span>
        <span className="block text-small text-foreground/75">{p.what}</span>
      </span>
      <span className="col-start-1 row-start-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small text-foreground/75 sm:col-start-auto sm:row-start-auto">
        {/* One width for every row, so the marks beside it stand under each other. */}
        {p.when && <span className="sm:w-[5rem]">{p.when}</span>}
        {p.chips}
      </span>
      <span className="col-start-2 row-start-1 whitespace-nowrap text-right text-small text-foreground/75 sm:col-start-auto sm:row-start-auto sm:min-w-[6.5rem]">{p.link}</span>
    </li>
  )
}

export default function PaymentTrack({ title, text, payments, empty, children }: { title: string; text?: ReactNode; payments: readonly Payment[]; /** What is said while there is nothing to show. */ empty?: ReactNode; /** What follows the rows: how they are counted, the rest of the log. */ children?: ReactNode }) {
  const [picked, setPicked] = useState<string | null>(null)
  // The log is read again every minute. A payment that has left the list gives way to the newest.
  const at = Math.max(0, payments.findIndex((p) => p.key === picked))
  const now = payments[at]
  const space = now ? now.amount.indexOf(' ') : -1
  return (
    <>
      <div className="grid-12 items-end !gap-y-8">
        <div className="lg:col-span-4 lg:pb-10">
          <DisplayHeading>{title}</DisplayHeading>
          {text && <div className="mt-4 max-w-[36ch] text-body text-foreground/75">{text}</div>}
        </div>
        <div role="group" aria-label="The newest payments, one token each" className="track lg:col-span-8">
          {payments.map((p, i) => (
            <button key={p.key} type="button" aria-pressed={i === at} aria-label={p.said} onClick={() => setPicked(p.key)} className="track-stop rise" style={nth(i)}>
              <span className="track-coin">
                <Coin size={84} className="h-full w-full" />
              </span>
            </button>
          ))}
        </div>
      </div>
      <Rail height={20} className="rail-bleed" />

      <div className="grid-12 mt-[var(--head)]">
        <div className="lg:col-span-4">
          {now && (
            <div aria-live="polite" className="rounded-panel bg-card p-6 sm:p-8 lg:sticky lg:top-[104px]">
              <p className="text-small text-foreground/75">{at === 0 ? 'The newest payment' : `${at + 1} of the newest ${payments.length}`}</p>
              {/* A new key per payment, so the receipt comes up from under the last one. */}
              <div key={now.key} className="receipt">
                <p className="mt-4 text-figure font-semibold tabular-nums">
                  {space > 0 ? now.amount.slice(0, space) : now.amount}
                  {space > 0 && <span className="mt-2 block text-title">{now.amount.slice(space + 1)}</span>}
                </p>
                <p className="mt-4 text-body">
                  {now.what}
                  {now.when && `, ${now.when}`}
                </p>
                <div className="mt-6 flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-border pt-5 text-small">
                  {now.link}
                  {now.chips && <span className="flex flex-wrap gap-2">{now.chips}</span>}
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="min-w-0 lg:col-span-8">
          {now ? (
            <ul className="border-t border-border">
              {payments.map((p, i) => (
                <PaymentRow key={p.key} p={p} i={i} on={i === at} onPoint={() => setPicked(p.key)} />
              ))}
            </ul>
          ) : (
            empty
          )}
          {children}
        </div>
      </div>
    </>
  )
}
