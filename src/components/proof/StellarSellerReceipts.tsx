/**
 * Seller receipts on Stellar: the payments that arrived, by the account that received them.
 *
 * A public read of GET /api/x402/stellar/receipts (lib/stellar/receipts.ts says what it serves
 * and what each row carries). A seller pastes the account they are paid at and sees what
 * arrived for it; with no account the block lists every receiving account on record.
 *
 * A service that does not offer the read yet answers 404, and the block says exactly that
 * instead of drawing an empty list, which would read as "no receipts". A read that failed says
 * that it failed. The first render is "one moment" for everybody.
 *
 * The block has no heading of its own: the floor it stands on says what it is, with
 * RECEIPT_WORDS.title and RECEIPT_WORDS.text, like every other floor of a proof page.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Notice } from '../site/Notice'
import { Button } from '../ui/button'
import { readShape } from '../../lib/shape'
import { isReceiptsAnswer, leftOut, receiptTime, receiptsPath, RECEIPTS_PATH, RECEIPT_WORDS as W, type Receipt, type ReceiptsAnswer, type Seller } from '../../lib/stellar/receipts'
import { Waiting } from './parts'
import { ReceiptFilter, ReceiptRow, ReceiptSums } from './SellerReceiptParts'

type State = { phase: 'loading' } | { phase: 'ready'; data: ReceiptsAnswer; rows: Receipt[] } | { phase: 'absent' } | { phase: 'failed' }

export default function StellarSellerReceipts({ className = '' }: { className?: string }) {
  const [state, setState] = useState<State>({ phase: 'loading' })
  const [payTo, setPayTo] = useState('')
  const [network, setNetwork] = useState('')
  const [draft, setDraft] = useState('')
  const [more, setMore] = useState(false)
  // The accounts on record stay offered while the next read is open, so the field does not jump.
  const [sellers, setSellers] = useState<Seller[]>([])
  const turn = useRef(0)

  /** One page. `keep` is what is already on the page when the next page is asked for. */
  const read = useCallback(async (filter: { payTo: string; network: string }, cursor: string | null, keep: Receipt[]) => {
    const mine = turn.current + 1
    turn.current = mine
    try {
      const data = await readShape<ReceiptsAnswer>(receiptsPath(filter, cursor), isReceiptsAnswer)
      if (mine !== turn.current) return
      setState({ phase: 'ready', data, rows: [...keep, ...data.receipts] })
      if (data.sellers) setSellers(data.sellers)
    } catch (e) {
      if (mine === turn.current) setState({ phase: (e as { status?: number }).status === 404 ? 'absent' : 'failed' })
    }
  }, [])

  useEffect(() => {
    void read({ payTo, network }, null, [])
    return () => {
      turn.current += 1
    }
  }, [read, payTo, network])

  const again = () => {
    setState({ phase: 'loading' })
    void read({ payTo, network }, null, [])
  }
  const showMore = async () => {
    if (state.phase !== 'ready' || !state.data.nextCursor) return
    setMore(true)
    await read({ payTo, network }, state.data.nextCursor, state.rows)
    setMore(false)
  }
  const show = (value: string) => {
    if (value === payTo) return again()
    setState({ phase: 'loading' })
    setPayTo(value)
  }
  const pickNetwork = (caip2: string) => {
    if (caip2 === network) return
    setState({ phase: 'loading' })
    setNetwork(caip2)
  }

  const data = state.phase === 'ready' ? state.data : null
  const rows = state.phase === 'ready' ? state.rows : []

  return (
    <div className={className}>
      <ReceiptFilter draft={draft} onDraft={setDraft} onShow={show} network={network} onNetwork={pickNetwork} sellers={sellers} filtered={payTo !== ''} busy={state.phase === 'loading'} />

      <div className="mt-8" aria-live="polite">
        {state.phase === 'loading' && <Waiting>{W.waiting}</Waiting>}

        {state.phase === 'absent' && <Notice role="status">{W.absent}</Notice>}

        {state.phase === 'failed' && (
          <Notice
            role="status"
            tone="careful"
            action={
              <Button variant="secondary" onClick={again}>
                {W.again}
              </Button>
            }
          >
            {W.failed}
          </Notice>
        )}

        {data && (
          <>
            {data.accounting && <ReceiptSums accounting={data.accounting} />}

            {rows.length === 0 ? (
              // The same room under the sums as the list below gets.
              <div className="mt-8">
                <Waiting>{data.filter.payTo ? W.noneFor : W.none}</Waiting>
              </div>
            ) : (
              <ul className="mt-8 border-t border-border">
                {rows.map((r, i) => (
                  <ReceiptRow key={`${r.tx ?? r.ts}-${i}`} receipt={r} i={i} />
                ))}
              </ul>
            )}

            {data.nextCursor && (
              <p className="mt-6">
                <Button variant="secondary" onClick={() => void showMore()} disabled={more}>
                  {more ? W.reading : `${W.more} (${rows.length} of ${data.total})`}
                </Button>
              </p>
            )}
            <p className="mt-6 max-w-[68ch] text-small text-foreground/80">
              Read live at {receiptTime(data.readAt)}. {data.total.toLocaleString('en-US')} {data.total === 1 ? 'payment' : 'payments'} arrived.{leftOut(data.notSettled)} {W.keeps}
            </p>
          </>
        )}
      </div>

      <p data-dev className="mt-4 max-w-[68ch] text-small text-foreground/70">
        For developers: the same as JSON at GET {RECEIPTS_PATH}, with payTo, network, limit and cursor. A row is listed once our own read of the transfer event found it in the
        ledger, whoever broadcast it. The kit label is self-reported by the settle call and is not verified.
      </p>
    </div>
  )
}
