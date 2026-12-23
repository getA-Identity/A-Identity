/**
 * The receipt for one owner transaction: full hash, ledger, explorer link, status.
 *
 * It lives ABOVE whatever refetches after a write, so the refetch that shows the vault's
 * new state cannot take the hash with it. A pending receipt keeps asking the network's RPC
 * whether the transaction made a ledger; "not found" is reported as still pending, because
 * a submitted transaction stays valid for its time bound and may yet land. Only a ledger
 * saying FAILED is a failure.
 */
import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Clock, XCircle } from 'lucide-react'
import { localTime, pollTransaction, txExplorerUrl } from '../../../lib/stellar/vault-read'
import { CopyButton, Mono, Out } from './bits'
import { LINK } from './look'

export type Receipt = {
  /** What was done, in words: "Freeze", "Withdrawal of 5 USDC". */
  what: string
  outcome: 'settled' | 'pending' | 'failed'
  hash?: string
  ledger?: number
  /** CAIP-2. */
  network: string
  summary?: string
  submittedAt: string
}

/** How often, and for how long, a pending transaction is checked. */
const POLL_MS = 4000
const POLL_FOR_MS = 3 * 60_000

export default function TxReceipt({
  receipt,
  onUpdate,
  onSettled,
}: {
  receipt: Receipt
  onUpdate: (r: Receipt) => void
  /** Called once when a pending receipt turns settled, so the page can read the vault again. */
  onSettled?: () => void
}) {
  const [gaveUp, setGaveUp] = useState(false)
  const [checks, setChecks] = useState(0)
  /** Bumped by "Check again", which starts a fresh polling window. */
  const [round, setRound] = useState(0)
  const latest = useRef({ receipt, onUpdate, onSettled })
  latest.current = { receipt, onUpdate, onSettled }

  useEffect(() => {
    if (receipt.outcome !== 'pending' || !receipt.hash) return
    let alive = true
    const started = Date.now()
    const hash = receipt.hash
    const network = receipt.network
    const tick = async () => {
      if (!alive) return
      const r = await pollTransaction(network, hash)
      if (!alive) return
      setChecks((n) => n + 1)
      const cur = latest.current
      if (r.status === 'settled') {
        cur.onUpdate({ ...cur.receipt, outcome: 'settled', ledger: r.ledger })
        cur.onSettled?.()
        return
      }
      if (r.status === 'failed') {
        cur.onUpdate({ ...cur.receipt, outcome: 'failed', ledger: r.ledger })
        cur.onSettled?.()
        return
      }
      if (Date.now() - started > POLL_FOR_MS) {
        setGaveUp(true)
        return
      }
      timer = setTimeout(() => void tick(), POLL_MS)
    }
    let timer = setTimeout(() => void tick(), POLL_MS)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [receipt.outcome, receipt.hash, receipt.network, round])

  const href = receipt.hash ? txExplorerUrl(receipt.network, receipt.hash) : null
  const tone =
    receipt.outcome === 'settled' ? 'bg-ok/[0.07]' : receipt.outcome === 'failed' ? 'bg-danger/[0.07]' : 'bg-warn/10'

  return (
    <div className={`rounded-[20px] px-5 py-4 text-[16px] leading-relaxed ${tone}`} role="status" aria-live="polite">
      <div className="flex items-start gap-3 font-semibold text-foreground">
        {receipt.outcome === 'settled' ? (
          <CheckCircle2 size={20} className="mt-[3px] shrink-0 text-ok" aria-hidden="true" />
        ) : receipt.outcome === 'failed' ? (
          <XCircle size={20} className="mt-[3px] shrink-0 text-danger" aria-hidden="true" />
        ) : (
          <Clock size={20} className="mt-[3px] shrink-0 text-warn" aria-hidden="true" />
        )}
        <span className="min-w-0">
          {receipt.outcome === 'settled'
            ? `${receipt.what}: settled in ledger ${receipt.ledger?.toLocaleString('en-US') ?? '(not reported)'}.`
            : receipt.outcome === 'failed'
              ? `${receipt.what}: landed in ledger ${receipt.ledger?.toLocaleString('en-US') ?? '(not reported)'} and FAILED. Nothing in the vault changed; the network fee was still charged.`
              : `${receipt.what}: submitted, not in a ledger yet.`}
        </span>
      </div>
      {receipt.summary && (
        <div className="mt-1 text-[15px] text-foreground/75">
          {/* The backend's words about the call it prepared, before the wallet signed it, so a
              "NOT signed" here describes that preparation, not the settled transaction. */}
          <span className="font-semibold text-foreground/75">The call as prepared, before your signature: </span>
          {receipt.summary}
        </div>
      )}
      {receipt.hash ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-[15px] font-medium text-foreground/80">Transaction</span>
          <Mono>{receipt.hash}</Mono>
          <CopyButton text={receipt.hash} label="Copy hash" />
          {href && (
            <Out href={href} className="text-[15px]">
              View on the explorer
            </Out>
          )}
        </div>
      ) : (
        <div className="mt-2 text-[15px] text-foreground/75">The backend returned no transaction hash.</div>
      )}
      <div className="mt-2 text-[15px] leading-relaxed text-foreground/75">
        Submitted at {localTime(receipt.submittedAt)} (local).
        {receipt.outcome === 'pending' &&
          (gaveUp ? (
            <>
              {' '}Still not seen in a ledger after {Math.round(POLL_FOR_MS / 60_000)} minutes. That is not a failure: it may still land
              until its time bound passes. Do not sign it again.{' '}
              <button
                type="button"
                onClick={() => {
                  setGaveUp(false)
                  setRound((n) => n + 1)
                }}
                className={LINK}
              >
                Check again
              </button>
            </>
          ) : (
            <> Checking the network every few seconds ({checks} checks so far). Do not sign it again.</>
          ))}
      </div>
    </div>
  )
}
