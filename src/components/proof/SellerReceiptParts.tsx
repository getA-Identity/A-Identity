import { type FormEvent } from 'react'
import { AddressField } from '../site/AddressField'
import { ago, short } from '../../lib/format'
import { CHAINS } from '../../lib/chains'
import { isStellarAddress, receiptTime, RECEIPT_WORDS as W, type Receipt, type ReceiptsAnswer, type Seller } from '../../lib/stellar/receipts'
import { cn } from '../../lib/utils'
import { PaymentRow, type Payment } from './PaymentTrack'
import { Chip, OutLink, tapRow } from './parts'
import { bought, networkName } from './words'

/**
 * The pieces of the seller receipts block: the field a seller pastes an account into, the two
 * sums that are never added together, and one receipt as a row of the same shape as every other
 * payment row on the proof pages.
 */

const STELLAR = CHAINS.filter((c) => c.ecosystem === 'stellar')

const money = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 7 })}`
const count = (n: number) => n.toLocaleString('en-US')

function paymentOf(r: Receipt, i: number): Payment {
  const when = Number.isNaN(new Date(r.ts).getTime()) ? null : ago(r.ts)
  const amount = `${r.amountUsd.toLocaleString('en-US', { maximumFractionDigits: 7 })} ${r.assetSymbol}`
  const said = `${amount} for ${bought(r.tool)}${when ? `, ${when}` : ''}`
  return {
    key: `${r.tx ?? r.ts}-${i}`,
    amount,
    when,
    said,
    what: (
      <>
        <span className="block">
          for {bought(r.tool)}, {receiptTime(r.ts)}
        </span>
        <span className="block">
          paid to{' '}
          <span className="font-mono" title={r.payTo}>
            {short(r.payTo)}
          </span>
          , {r.seller === 'outside' ? 'an outside seller' : 'an account of ours'}
        </span>
        <span className="block">
          by{' '}
          <span className="font-mono" title={r.payer}>
            {short(r.payer)}
          </span>
          , {r.payerLabel === 'internal' ? 'an account of ours' : 'not one of ours'}
        </span>
        {r.kit && (
          <span className="block">
            sent with{' '}
            <span data-names className="font-mono">
              {r.kit}
            </span>
            , as its sender named itself
          </span>
        )}
      </>
    ),
    chips: (
      <>
        <Chip tone={r.testnet === false ? 'ok' : 'warn'}>{r.testnet === false ? 'real money' : r.testnet ? 'test money' : r.network}</Chip>
        {r.kind === 'facilitated' ? <Chip tone="warn">carried for another seller</Chip> : <Chip tone="muted">our own sale</Chip>}
        {r.payerLabel === 'internal' && <Chip tone="warn">our own money</Chip>}
      </>
    ),
    link: r.explorerUrl ? (
      <OutLink href={r.explorerUrl} mono={false} className={tapRow} label={`Receipt: ${said}`}>
        Receipt
      </OutLink>
    ) : (
      'no receipt link'
    ),
  }
}

/** One receipt as a payment row. Whose money, whose account and whose sale it was stay on the row. */
export function ReceiptRow({ receipt, i }: { receipt: Receipt; i: number }) {
  return <PaymentRow p={paymentOf(receipt, i)} i={i} />
}

/** Our own sales and the payments we only carried, side by side and never summed. */
export function ReceiptSums({ accounting: a }: { accounting: NonNullable<ReceiptsAnswer['accounting']> }) {
  const accounts = a.facilitated.outsideSellerAccounts
  return (
    <dl className="grid gap-x-[var(--gap)] gap-y-8 sm:grid-cols-2">
      <div>
        <dt className="text-small text-foreground/75">{W.own}</dt>
        <dd className="mt-1">
          <span className="text-section font-semibold tabular-nums">{count(a.ownSales.count)}</span> <span className="text-body">{money(a.ownSales.usd)}</span>
          <span className="mt-2 block text-small text-foreground/80">
            {count(a.ownSales.internalPayer.count)} paid from our own accounts, {count(a.ownSales.externalPayer.count)} from others.
          </span>
        </dd>
      </div>
      <div>
        <dt className="text-small text-foreground/75">{W.carried}</dt>
        <dd className="mt-1">
          <span className="text-section font-semibold tabular-nums">{count(a.facilitated.count)}</span> <span className="text-body">{money(a.facilitated.usd)}</span>
          <span className="mt-2 block text-small text-foreground/80">
            {W.carriedNote} {count(a.facilitated.outsideSeller.count)} went to {count(accounts)} outside {accounts === 1 ? 'seller' : 'sellers'}, {count(a.facilitated.ourSeller.count)} to
            other accounts of ours.
          </span>
        </dd>
      </div>
    </dl>
  )
}

const pick = 'min-h-11 rounded-full px-4 text-small font-medium transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'

/** The account a seller is paid at, and the network. An address of the wrong shape is refused here, before anything is asked. */
export function ReceiptFilter({
  draft,
  onDraft,
  onShow,
  network,
  onNetwork,
  sellers,
  filtered,
  busy,
}: {
  draft: string
  onDraft: (v: string) => void
  /** Called with a well-formed address, or with '' for every account. */
  onShow: (payTo: string) => void
  network: string
  onNetwork: (caip2: string) => void
  /** The receiving accounts on record, offered as things to try. */
  sellers: readonly Seller[]
  filtered: boolean
  busy: boolean
}) {
  const typed = draft.trim()
  const wrong = typed !== '' && !isStellarAddress(typed)
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!wrong) onShow(typed)
  }
  const choices = [{ id: '', label: W.every }, ...STELLAR.map((c) => ({ id: c.caip2, label: `${networkName(c.name)}, ${c.testnet ? 'test money' : 'real money'}` }))]
  return (
    <div>
      <AddressField
        id="stellar-receipts-account"
        name="payTo"
        label={W.field}
        hint={wrong ? <span className="font-medium text-danger">{W.wrong}</span> : W.hint}
        value={draft}
        onChange={onDraft}
        onSubmit={submit}
        placeholder="G... or C..."
        button={W.show}
        busy={busy}
        busyLabel={W.reading}
        maxLength={56}
        examples={sellers.slice(0, 3).map((s) => ({ label: `${short(s.payTo)}, ${s.seller === 'ours' ? 'ours' : 'an outside seller'}`, value: s.payTo }))}
        onExample={(v) => {
          onDraft(v)
          onShow(v)
        }}
      />
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <div role="group" aria-label={W.networks} className="flex flex-wrap gap-2">
          {choices.map((c) => (
            <button key={c.id} type="button" aria-pressed={network === c.id} onClick={() => onNetwork(c.id)} className={cn(pick, network === c.id ? 'bg-foreground text-background' : 'bg-foreground/[0.07] text-foreground hover:bg-foreground/[0.15]')}>
              <span data-names>{c.label}</span>
            </button>
          ))}
        </div>
        {filtered && (
          <button
            type="button"
            onClick={() => {
              onDraft('')
              onShow('')
            }}
            className={cn(pick, 'text-accent underline decoration-1 underline-offset-4 hover:no-underline')}
          >
            {W.clear}
          </button>
        )}
      </div>
    </div>
  )
}
