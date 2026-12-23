import type { ReactNode } from 'react'
import { ArrowUpRight, Loader2 } from 'lucide-react'
import { accountUrl, txUrl } from '../../lib/algorand/x402pay'
import type { Stop } from '../../lib/algorand/purchase'
import { short } from '../../lib/format'
import { cn } from '../../lib/utils'
import { sentence } from './format'

export function TxLink({ tx, children }: { tx: string; children?: ReactNode }) {
  return (
    <a
      href={txUrl(tx)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-0.5 break-all font-mono font-medium text-accent underline underline-offset-4 hover:no-underline dark:text-[#b79cff]"
    >
      {children ?? short(tx, 6)}
      <ArrowUpRight size={13} className="shrink-0" />
    </a>
  )
}

export function AccountLink({ address }: { address: string }) {
  return (
    <a
      href={accountUrl(address)}
      target="_blank"
      rel="noopener noreferrer"
      title={address}
      className="font-mono text-foreground underline decoration-foreground/25 underline-offset-2 hover:decoration-foreground"
    >
      {address.length > 12 ? `${address.slice(0, 6)}...${address.slice(-4)}` : address}
    </a>
  )
}

/**
 * One line per ending, each saying what happened to the money. Only true sentences.
 * `noun` is what was being bought: "report" for the detailed report, "answer" for the rest.
 */
export function StopText({ stop, noun = 'report' }: { stop: Stop; noun?: 'report' | 'answer' }) {
  switch (stop.kind) {
    case 'cancelled':
      return <>Payment cancelled. Nothing was charged.</>
    case 'refusal':
      return <>{sentence(stop.text)} Nothing was charged.</>
    case 'wallet':
      return (
        <>
          {stop.wallet}: {sentence(stop.text)} Nothing was charged.
        </>
      )
    case 'before':
      return <>Something went wrong before paying. Nothing was charged.</>
    case 'refused':
      return <>The payment was refused: {stop.reason}. Nothing was charged.</>
    case 'unavailable':
      return <>The {noun} could not be made right now. Nothing was charged.</>
    case 'pending':
      return (
        <>
          Your payment was sent but is not confirmed yet. Check it here: <TxLink tx={stop.tx} />. Do not pay again.
        </>
      )
    case 'unknown':
      return (
        <>
          We could not confirm what happened. Check your wallet before trying again. Your payment, if it went through:{' '}
          <TxLink tx={stop.tx} />
        </>
      )
    case 'paid_unreadable':
      return (
        <>
          Your payment went through, but the {noun} could not be shown. Receipt: <TxLink tx={stop.tx} />
        </>
      )
  }
}

/** Where a payment is, once a wallet is known: checking its USDC, waiting for the signature, confirming. */
export function PayProgress({
  step,
  price,
  onCancel,
  className,
}: {
  step: { s: 'checking' | 'signing' | 'confirming'; from: string; wallet: string }
  price: string
  onCancel: () => void
  className?: string
}) {
  return (
    <div className={cn('rounded-[20px] bg-foreground/[0.06] px-5 py-4', className)} role="status" aria-live="polite">
      <p className="flex items-center gap-2 text-[17px] font-semibold leading-snug text-foreground">
        <Loader2 size={18} className="shrink-0 animate-spin text-accent motion-reduce:animate-none dark:text-[#b79cff]" />
        {step.s === 'checking' ? 'Checking the USDC in your wallet...' : step.s === 'signing' ? `Approve the ${price} payment in your wallet` : 'Confirming on Algorand...'}
      </p>
      <p className="mt-1.5 text-[15px] leading-snug text-foreground/80">
        Paying from <span className="font-mono">{short(step.from, 4)}</span> in {step.wallet}.
        {step.s === 'confirming' && ' This can take up to a minute. Keep this page open.'}
      </p>
      {step.s === 'signing' && (
        <button type="button" onClick={onCancel} className="mt-1 inline-flex min-h-11 items-center text-[15px] font-medium text-foreground/85 underline underline-offset-4 hover:text-foreground">
          Cancel
        </button>
      )}
    </div>
  )
}

/** The box a stop is shown in: amber when money may be out, quiet otherwise. */
export function StopBox({ stop, noun, className, children }: { stop: Stop; noun?: 'report' | 'answer'; className?: string; children?: ReactNode }) {
  return (
    <div
      role="alert"
      className={cn(
        // A refusal reason can carry a 58-character address; it wraps instead of widening the page.
        'break-words rounded-[20px] px-5 py-4 text-[16px] leading-relaxed [overflow-wrap:anywhere]',
        stop.kind === 'pending' || stop.kind === 'unknown' ? 'bg-warn/10 text-foreground' : 'bg-foreground/[0.06] text-foreground/85',
        className,
      )}
    >
      <StopText stop={stop} noun={noun} />
      {children}
    </div>
  )
}
