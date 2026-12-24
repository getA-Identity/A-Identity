import { useId, type ReactNode } from 'react'
import { Ban, CircleCheck, CircleDashed, CircleEllipsis, Clock, ExternalLink, Radio } from 'lucide-react'
import { short } from '../../../lib/format'
import { chainLabel, isUnconfirmed, PAYMENT_WORDS, receiptChain, settlementOpen, UNCONFIRMED, type PaymentStatus } from '../../../lib/payment-words'
import ChainLogo from '../ChainLogo'
import { digits } from '../money'
import { plainNote } from '../plain'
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
  'onchain-vault': 'From your vault',
  'circle-agent-stack': 'From the Circle wallet',
  'session-key': "With the agent's key",
}

export type Terms = { amount: string; payee: string }

export default function PaymentRow({
  ix,
  busy,
  draft,
  refusing,
  onApprove,
  onSend,
  onEdit,
  onAskRefuse,
  onRefuse,
  onDraft,
  onReplace,
  onKeep,
}: {
  ix: Instruction
  /** This payment is being worked on right now. */
  busy: boolean
  /** The new terms being typed for it, or null when it is not being changed. */
  draft: Terms | null
  /** Refuse was pressed, and the page asks once more. */
  refusing: boolean
  onApprove: () => void
  onSend: () => void
  onEdit: () => void
  onAskRefuse: () => void
  onRefuse: () => void
  onDraft: (t: Terms) => void
  onReplace: () => void
  onKeep: () => void
}) {
  const id = useId()
  // Sent and not answered for: it waits for nobody, and it is not unsent.
  const open = isUnconfirmed(ix)
  const says = open ? { ...UNCONFIRMED, cls: 'text-warn', Icon: Radio } : { ...PAYMENT_WORDS[ix.status], ...MARK[ix.status] }
  const settled = ix.status === 'executed_onchain'
  const pending = ix.status === 'pending_approval'
  const sendable = ix.status === 'approved' || ix.status === 'auto_approved'
  const chain = receiptChain(ix.explorerUrl)
  const held = ix.enforcedBy && HELD_BY[ix.enforcedBy]
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-3 py-6 max-[359px]:grid-cols-1 sm:grid-cols-[11rem_minmax(0,1fr)_auto] xl:grid-cols-[12rem_minmax(0,1fr)_auto]">
      <div>
        <p className={`flex items-center gap-2 text-body font-semibold leading-snug ${says.cls}`}>
          <says.Icon size={18} aria-hidden="true" className="shrink-0" /> {says.word}
        </p>
        <p className="mt-1 text-small leading-snug text-foreground/75">{settled && !ix.explorerUrl ? 'It arrived.' : says.stage}</p>
        {/* The network is read off this row's own receipt. A receipt that is not in our list names none. */}
        {settled && chain && (
          <p className="mt-1.5 flex items-center gap-1.5 text-small text-foreground/80">
            <ChainLogo id={chain.id} size={18} /> {chainLabel(chain)}
          </p>
        )}
      </div>

      <div className="min-w-0 min-[360px]:col-span-2 sm:col-span-1 sm:col-start-2 sm:row-start-1">
        <p className="truncate font-mono text-body font-medium leading-snug" title={ix.payee}>
          {/^0x/i.test(ix.payee) ? short(ix.payee) : ix.payee}
        </p>
        {/* Shown for EVERY state, simulated included: there it is the reason nothing settled. */}
        {ix.policyNote && (
          <p className={`mt-1 break-words text-small leading-snug ${pending && ix.enforcedBy === 'onchain-vault' ? 'font-medium text-warn' : 'text-foreground/80'}`}>{plainNote(ix.policyNote)}</p>
        )}
        {(held || ix.count > 1) && (
          <p className="mt-2.5 flex flex-wrap gap-1.5">
            {held && <Tag>{held}</Tag>}
            {ix.count > 1 && <Tag>{ix.count} identical payments</Tag>}
          </p>
        )}
        {settled && ix.explorerUrl && (
          <a href={ix.explorerUrl} target="_blank" rel="noopener noreferrer" title={ix.txHash} className="relative mr-5 mt-1 inline-block py-1.5 leading-snug after:absolute after:inset-x-0 after:-inset-y-1 text-small font-medium text-accent underline-offset-4 hover:underline">
            See the receipt
            <ExternalLink size={14} aria-hidden="true" className="ml-1.5 inline align-[-2px]" />
          </a>
        )}
        {settled && !ix.explorerUrl && <p className="mt-1.5 text-small text-foreground/75">Paid. There is no public link for this one.</p>}
        {ix.status === 'executed_simulated' && <p className="mt-1.5 text-small text-foreground/75">Nothing was sent, so there is no receipt to open.</p>}
        <Why ix={ix} />
      </div>

      <div className="min-[360px]:col-start-2 min-[360px]:row-start-1 min-[360px]:text-right sm:col-start-3">
        <p className="text-sub font-semibold tabular-nums">
          {digits(ix.amountUsd * ix.count)} <span className="text-small font-medium">USDC</span>
        </p>
        <p className="mt-1 text-small text-foreground/75">
          {new Date(ix.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
        </p>
      </div>

      {/* A refusal cannot be taken back and counts against the agent, so it is asked twice. */}
      {refusing ? (
        <div role="group" aria-labelledby={`${id}-refuse`} className="rounded-card bg-foreground/[0.05] p-4 min-[360px]:col-span-2 sm:col-span-3 sm:p-5">
          <h3 id={`${id}-refuse`} className="text-body font-semibold">Refuse this payment?</h3>
          <p className="mt-1 max-w-[62ch] text-small leading-snug text-foreground/80">
            Nothing is sent. The refusal stays on this agent&apos;s record, can lower its score, and cannot be taken back.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <Button type="button" variant="inverse" onClick={onRefuse} disabled={busy}>{busy ? 'Refusing...' : 'Yes, refuse it'}</Button>
            <Button type="button" variant="ghost" onClick={onKeep} disabled={busy} autoFocus>Let it wait</Button>
          </div>
        </div>
      ) : /* Changing a waiting payment: yes or no is a false choice when only a digit is wrong. */
      draft ? (
        <div className="rounded-card bg-foreground/[0.05] p-4 min-[360px]:col-span-2 sm:col-span-3 sm:p-5">
          <h3 className="text-body font-semibold">Change it before you approve</h3>
          <p className="mt-1 max-w-[62ch] text-small leading-snug text-foreground/80">
            This refuses the payment above and puts a new one through your rules, so the list keeps both what was asked and what you approved. The refusal stays on this agent&apos;s record.
          </p>
          <div className="mt-4 flex flex-wrap items-end gap-2.5">
            <div className="min-w-0 flex-1 basis-[220px]">
              <label htmlFor={`${id}-payee`} className="text-small font-medium">Who gets it</label>
              <Input id={`${id}-payee`} value={draft.payee} onChange={(e) => onDraft({ ...draft, payee: e.target.value })} spellCheck={false} autoCapitalize="off" className="mt-1.5 font-mono text-small" />
            </div>
            <div className="w-32">
              <label htmlFor={`${id}-amount`} className="text-small font-medium">USDC</label>
              <Input id={`${id}-amount`} value={draft.amount} onChange={(e) => onDraft({ ...draft, amount: e.target.value })} inputMode="decimal" className="mt-1.5 tabular-nums" />
            </div>
            <Button type="button" onClick={onReplace} disabled={busy} size="lg">{busy ? 'Replacing...' : 'Replace it'}</Button>
            <Button type="button" variant="ghost" onClick={onKeep} size="lg">Keep it as it is</Button>
          </div>
        </div>
      ) : (
        (pending || sendable) && (
          <div className="flex flex-wrap items-center gap-2 min-[360px]:col-span-2 sm:col-start-2">
            {pending && (
              <Button type="button" onClick={onApprove} disabled={busy}>
                {busy ? 'Approving...' : 'Approve'}
              </Button>
            )}
            {pending && !settlementOpen(ix) && (
              <>
                <Button type="button" variant="secondary" onClick={onEdit} disabled={busy}>
                  Change it
                </Button>
                <Button type="button" variant="ghost" onClick={onAskRefuse} disabled={busy}>
                  Refuse
                </Button>
              </>
            )}
            {/* Approving only records the yes; the chain is read by the button that comes after it. */}
            {pending && open && <p className="text-small text-foreground/80">Approve it, then press Check it again.</p>}
            {/* Which chain this settles on is a property of the agent's vault, not of this
                button, so the button names none. */}
            {sendable && (
              <Button type="button" variant="inverse" onClick={onSend} disabled={busy}>
                {open ? (busy ? 'Looking...' : 'Check it again') : busy ? 'Sending...' : 'Send it now'}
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
  if (!chainNote && !serverNote) return null
  return (
    <details className="inline-block max-w-full text-small open:block">
      <summary className="inline-flex min-h-9 cursor-pointer items-center rounded-md font-medium text-foreground/75 underline decoration-foreground/30 underline-offset-4 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
        {chainNote ? 'The reason, written in public' : 'The reason, kept by our server'}
      </summary>
      <div className="mt-1.5 grid gap-2.5 text-foreground/80">
        {chainNote && (
          <>
            <p>Why this agent paid. It is written next to the payment, where anyone can look it up.</p>
            {ix.memoReason && <Line label="Reason">{ix.memoReason}</Line>}
            <Line label="Note number">{ix.memoId}</Line>
          </>
        )}
        {serverNote && (
          <>
            <p>Why this agent paid. A payment from a vault or a Circle wallet cannot carry a public note, so our server keeps this one.</p>
            {ix.offchainAuditReason && <Line label="Reason">{ix.offchainAuditReason}</Line>}
            <Line label="Record number">{ix.offchainAuditId}</Line>
          </>
        )}
        {ix.txHash && <Line label="Receipt number">{ix.txHash}</Line>}
      </div>
    </details>
  )
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p>
      <span className="block text-tiny text-foreground/75">{label}</span>
      <span className="block break-all font-mono text-small">{children}</span>
    </p>
  )
}
