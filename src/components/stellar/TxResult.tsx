import { txUrl, type ChainWrite, type PasskeyNetwork } from '../../lib/stellar/passkey'
import type { FeePayerNamed } from '../../lib/stellar/passkey-api'
import { FullHash, TxLink } from './bits'
import DecodedAuth from './DecodedAuth'
import FeePayer from './FeePayer'

/**
 * The outcome of one chain write, in the vocabulary the rest of the product uses, and for a
 * settled one everything a reader needs to check it: the whole hash (copyable), its explorer
 * page, who paid the fee, and, for a passkey-signed write, the decoded authorization. A
 * pending one is submitted but unconfirmed, so it reads as pending with its hash, never as
 * a failure.
 */
export default function TxResult({
  net,
  write,
  what,
  feePayer,
  decode = true,
}: {
  net: PasskeyNetwork
  write: ChainWrite
  what: string
  feePayer?: FeePayerNamed | null
  /** Show the decoded authorization. Off for writes our operator signed, which carry none of the passkey's. */
  decode?: boolean
}) {
  if (write.outcome === 'settled') {
    return (
      <div className="grid gap-3">
        <p className="text-small text-foreground/80">
          {what}: done, and on the public record.{write.ledger ? <span data-dev> Ledger {write.ledger}.</span> : null}
        </p>
        <FullHash hash={write.txHash} url={write.explorerUrl} />
        <FeePayer net={net} hash={write.txHash} named={feePayer} />
        {decode && (
          <details data-dev className="group">
            <summary className="flex min-h-11 w-fit cursor-pointer items-center rounded-md text-small font-medium text-accent underline underline-offset-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">For developers: what was signed</summary>
            <div className="mt-2">
              <DecodedAuth net={net} hash={write.txHash} />
            </div>
          </details>
        )}
      </div>
    )
  }
  if (write.outcome === 'prepared') {
    return (
      <p className="text-small text-warn">
        The service that pays the network fees is not set up for this side, so nothing was sent.
        <span data-dev className="mt-1 block text-foreground/75">For developers: {write.reason}</span>
      </p>
    )
  }
  if (write.outcome === 'refused') {
    return <p className="text-small text-warn">{write.reason}</p>
  }
  if (write.outcome === 'pending') {
    return (
      <p className="text-small text-warn">
        {what}: {write.reason} Open the receipt before you try again.{' '}
        <TxLink hash={write.txHash} url={txUrl(net, write.txHash)} />
      </p>
    )
  }
  return (
    <p className="text-small text-danger">
      {write.reason}
      {write.txHash ? (
        <>
          {' '}
          <TxLink hash={write.txHash} url={txUrl(net, write.txHash)} />
        </>
      ) : null}
    </p>
  )
}
