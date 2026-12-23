import { useId, type ReactNode } from 'react'
import { Ban, CircleCheck, CircleDashed, CircleEllipsis, Clock, ExternalLink } from 'lucide-react'
import { short } from '../../../lib/format'
import { CHAINS, type Chain } from '../../../lib/chains'
import { PAYMENT_WORDS, type PaymentStatus } from '../../../lib/payment-words'
import ChainLogo from '../ChainLogo'
import { Tag } from '../../site/Tag'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'

export type Status = PaymentStatus

export type Instruction = {
  id: string
  agentId: string
  type: string
  amountUsd: number
  count: number
  payee: string
  memo: string
  status: Status
  policyNote: string
  txHash?: string
  /** A settlement already sent for this instruction with no known outcome. It may have moved
   *  money, so it is approved to read it again and is never edited into a second payment. */
  unconfirmedTx?: string
  unconfirmedCircleTx?: string
  circleIdempotencyKey?: string
  explorerUrl?: string
  enforcedBy?: 'server' | 'circle-agent-stack' | 'onchain-vault' | 'session-key'
  /** On-chain Memo audit trail (Arc Memo precompile): the indexed memoId and the
   *  decoded "why" payload emitted alongside the USDC transfer. */
  memoId?: string
  memoReason?: string
  /**
   * The same "why" payload for settlements that CANNOT carry a Memo: the vault and the
   * Circle wallet are smart contracts and cannot call the precompile. Written by the
   * server after the receipt, so it is a real audit record but NOT on-chain evidence.
   * The two never both appear on one instruction, and the UI must not dress this one up
   * as a chain receipt.
   */
  offchainAuditId?: string
  offchainAuditReason?: string
  createdAt: string
}

/** Whether a settlement was sent for this instruction with no known outcome yet. */
export function settlementOpen(ix: { unconfirmedTx?: string; unconfirmedCircleTx?: string; circleIdempotencyKey?: string }): boolean {
  return Boolean(ix.unconfirmedTx || ix.unconfirmedCircleTx || ix.circleIdempotencyKey)
}

/**
 * Which chain a row settled on, READ FROM THE ROW rather than assumed.
 *
 * The explorer URL the backend attaches to a receipt is the one piece of chain evidence a row
 * carries, so the name is matched against the generated chain registry. A new chain names
 * itself here the day it lands in the registry, and a URL we do not recognise stays generic
 * ("on chain") instead of borrowing a chain's name it cannot prove.
 */
export function receiptChain(explorerUrl?: string): Chain | undefined {
  if (!explorerUrl) return undefined
  return CHAINS.find((c) => c.explorer && explorerUrl.startsWith(c.explorer))
}

/** "Arc testnet" / "Base mainnet". Never typed anywhere, always read off the registry. */
export function chainLabel(c: Chain): string {
  return `${c.shortName} ${c.testnet ? 'testnet' : 'mainnet'}`
}

/** The explorer's own host, so a receipt link names where it actually goes. */
function explorerHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return 'the explorer'
  }
}

/**
 * The mark of each state. The words are in lib/payment-words. Only a settled row is green and a
 * simulation has a dashed mark: the word, the shape of the mark and the sentence each carry the
 * state alone, and the colour comes last.
 */
const MARK: Record<Status, { cls: string; Icon: typeof Clock }> = {
  pending_approval: { cls: 'text-warn', Icon: Clock },
  approved: { cls: '', Icon: CircleEllipsis },
  auto_approved: { cls: '', Icon: CircleEllipsis },
  executed_onchain: { cls: 'text-ok', Icon: CircleCheck },
  executed_simulated: { cls: 'text-foreground/75', Icon: CircleDashed },
  rejected: { cls: 'text-danger', Icon: Ban },
}

const HELD_BY: Partial<Record<NonNullable<Instruction['enforcedBy']>, string>> = {
  'onchain-vault': 'On-chain vault',
  'circle-agent-stack': 'Circle Agent Wallet',
  'session-key': 'Session key',
}

export type Terms = { amount: string; payee: string }

export default function PaymentRow({
  ix,
  busy,
  draft,
  onApprove,
  onSend,
  onEdit,
  onDraft,
  onReplace,
  onKeep,
}: {
  ix: Instruction
  /** This payment is being worked on right now. */
  busy: boolean
  /** The new terms being typed for it, or null when it is not being changed. */
  draft: Terms | null
  onApprove: () => void
  onSend: () => void
  onEdit: () => void
  onDraft: (t: Terms) => void
  onReplace: () => void
  onKeep: () => void
}) {
  const id = useId()
  const says = { ...PAYMENT_WORDS[ix.status], ...MARK[ix.status] }
  const settled = ix.status === 'executed_onchain'
  const pending = ix.status === 'pending_approval'
  const sendable = ix.status === 'approved' || ix.status === 'auto_approved'
  const chain = receiptChain(ix.explorerUrl)
  const held = ix.enforcedBy && HELD_BY[ix.enforcedBy]
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-3 py-5 sm:grid-cols-[11.5rem_minmax(0,1fr)_auto]">
      <div>
        <p className={`flex items-center gap-2 text-[17px] font-semibold ${says.cls}`}>
          <says.Icon size={18} aria-hidden="true" className="shrink-0" /> {says.word}
        </p>
        <p className="mt-1 text-[15px] leading-snug text-foreground/75">{settled && !ix.explorerUrl ? 'On chain.' : says.stage}</p>
        {/* The chain is read off this row's own receipt. No receipt, no chain name. */}
        {settled && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[15px] text-foreground/80">
            {chain ? (
              <>
                <ChainLogo id={chain.id} size={18} /> {chainLabel(chain)}
              </>
            ) : (
              'Chain not recognised'
            )}
          </p>
        )}
      </div>

      <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
        <p className="truncate font-mono text-base font-medium" title={ix.payee}>
          {/^0x/i.test(ix.payee) ? short(ix.payee) : ix.payee}
        </p>
        {/* Shown for EVERY state, simulated included: there it is the reason nothing settled. */}
        {ix.policyNote && (
          <p className={`mt-1 break-words text-[15px] leading-snug ${pending && ix.enforcedBy === 'onchain-vault' ? 'font-medium text-warn' : 'text-foreground/80'}`}>{ix.policyNote}</p>
        )}
        {(held || ix.count > 1) && (
          <p className="mt-2.5 flex flex-wrap gap-1.5">
            {held && <Tag>{held}</Tag>}
            {ix.count > 1 && <Tag>{ix.count} identical payments</Tag>}
          </p>
        )}
        {settled && ix.explorerUrl && (
          <a href={ix.explorerUrl} target="_blank" rel="noopener noreferrer" title={ix.txHash} className="relative mr-5 mt-1 inline-flex min-h-9 items-center gap-1.5 after:absolute after:inset-x-0 after:-inset-y-1 text-[15px] font-medium text-accent underline-offset-4 hover:underline dark:text-[#b79cff]">
            {ix.memoId ? 'Memo on' : 'Receipt on'} {explorerHost(ix.explorerUrl)}
            <ExternalLink size={14} aria-hidden="true" className="shrink-0" />
          </a>
        )}
        {settled && !ix.explorerUrl && <p className="mt-1.5 text-[15px] text-foreground/75">Settled, no explorer link on this rail.</p>}
        {ix.status === 'executed_simulated' && <p className="mt-1.5 text-[15px] text-foreground/75">Nothing was broadcast, so there is no receipt to open.</p>}
        <Why ix={ix} />
      </div>

      <div className="col-start-2 row-start-1 text-right sm:col-start-3">
        <p className="text-[21px] font-semibold leading-tight tracking-[-0.02em] tabular-nums">
          {(ix.amountUsd * ix.count).toFixed(ix.amountUsd < 0.01 ? 4 : 2)} <span className="text-[15px] font-medium tracking-normal">USDC</span>
        </p>
        <p className="mt-1 text-[15px] text-foreground/75">
          {new Date(ix.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
        </p>
      </div>

      {/* Changing a waiting payment: yes or no is a false choice when only a digit is wrong. */}
      {draft ? (
        <div className="rounded-[20px] bg-foreground/[0.05] p-4 col-span-2 sm:col-span-3 sm:p-5">
          <h3 className="text-[17px] font-semibold">Change it before you approve</h3>
          <p className="mt-1 max-w-[62ch] text-[15px] leading-snug text-foreground/80">
            This cancels the payment above and puts a new one through your rules, so the list keeps both what was asked and what you approved.
          </p>
          <div className="mt-4 flex flex-wrap items-end gap-2.5">
            <div className="min-w-0 flex-1 basis-[220px]">
              <label htmlFor={`${id}-payee`} className="text-[15px] font-medium">Who gets it</label>
              <Input id={`${id}-payee`} value={draft.payee} onChange={(e) => onDraft({ ...draft, payee: e.target.value })} spellCheck={false} autoCapitalize="off" className="mt-1.5 font-mono text-[15px]" />
            </div>
            <div className="w-32">
              <label htmlFor={`${id}-amount`} className="text-[15px] font-medium">USDC</label>
              <Input id={`${id}-amount`} value={draft.amount} onChange={(e) => onDraft({ ...draft, amount: e.target.value })} inputMode="decimal" className="mt-1.5 tabular-nums" />
            </div>
            <Button type="button" onClick={onReplace} disabled={busy} className="min-h-12">{busy ? 'Replacing...' : 'Replace it'}</Button>
            <Button type="button" variant="ghost" onClick={onKeep} className="min-h-12">Keep it as it is</Button>
          </div>
        </div>
      ) : (
        (pending || sendable) && (
          <div className="flex flex-wrap items-center gap-2 col-span-2 sm:col-start-2">
            {pending && (
              <Button type="button" onClick={onApprove} disabled={busy}>
                {busy ? 'Approving...' : 'Approve'}
              </Button>
            )}
            {pending && !settlementOpen(ix) && (
              <Button type="button" variant="secondary" onClick={onEdit} disabled={busy}>
                Change it
              </Button>
            )}
            {/* Which chain this settles on is a property of the agent's vault, not of this
                button, so the button names none. */}
            {sendable && (
              <Button type="button" variant="inverse" onClick={onSend} disabled={busy}>
                {busy ? 'Settling...' : 'Send it now'}
              </Button>
            )}
          </div>
        )
      )}
    </li>
  )
}

/**
 * Why the agent paid. A memo on the chain is evidence; a reason our server
 * kept is a note. They never carry the same words.
 */
function Why({ ix }: { ix: Instruction }) {
  const chainNote = Boolean(ix.memoId)
  const serverNote = Boolean(ix.offchainAuditId) && !chainNote
  if (!chainNote && !serverNote) return ix.txHash ? <span className="inline-flex min-h-9 items-center font-mono text-sm text-foreground/75" title={ix.txHash}>{short(ix.txHash)}</span> : null
  return (
    <details className="inline-block max-w-full text-[15px] open:block">
      <summary className="inline-flex min-h-9 cursor-pointer items-center rounded-md font-medium text-foreground/75 underline decoration-foreground/30 underline-offset-4 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
        {chainNote ? 'The reason, written on the chain' : 'The reason, kept by our server'}
      </summary>
      <div className="mt-1.5 grid gap-2.5 text-foreground/80">
        {chainNote && (
          <>
            <p>Why this agent paid, written to the chain via the Memo precompile.</p>
            {ix.memoReason && <Line label="Reason">{ix.memoReason}</Line>}
            <Line label="Memo id">{ix.memoId}</Line>
          </>
        )}
        {serverNote && (
          <>
            <p>
              Why this agent paid. The vault and the Circle wallet are contracts and cannot call the Memo precompile, so
              this is kept by the server, not on the chain.
            </p>
            {ix.offchainAuditReason && <Line label="Reason">{ix.offchainAuditReason}</Line>}
            <Line label="Record id">{ix.offchainAuditId}</Line>
          </>
        )}
        {ix.txHash && <Line label="Transaction">{ix.txHash}</Line>}
      </div>
    </details>
  )
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p>
      <span className="block text-sm text-foreground/70">{label}</span>
      <span className="block break-all font-mono text-sm">{children}</span>
    </p>
  )
}
