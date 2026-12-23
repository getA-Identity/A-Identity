import { type ReactNode } from 'react'
import { Check, CircleAlert, X } from 'lucide-react'
import { CHAIN_BY_ID, type ChainId } from '../../lib/chains'
import type { AgentIdentity, Reputation } from '../../lib/mcp-client'
import { adverseRecordOf, NO_VERDICT_NOTE, previewVerdict, UNKNOWN_PAYEE_NOTE, type RecordRead } from '../../lib/trust-preview'
import { cn } from '../../lib/utils'
import { answerOf } from '../product/answer'

/**
 * The four live reads behind an answer, in the order a payer should ask them:
 *
 *   1. Is there a real identity on chain (ERC-8004)?
 *   2. Did it prove its wallet (KYA, Know Your Agent), or was that proof taken back?
 *   3. How has it behaved, as a score from 0 to 1000?
 *   4. What follows from that, with the reasons.
 *
 * They are shown together the moment they are here. An earlier version let them appear one by
 * one on a timer, which made a finished read look like work and kept the answer back for three
 * seconds.
 */

function verdictReasons(score: number, kya: string | undefined, verified: boolean, sybil: string | undefined, onPlatform: boolean, adverseRecord: boolean | null, contested: number): string[] {
  const r: string[] = []
  if (kya === 'revoked') r.push('KYA attestation revoked (flagged as an incident)')
  if (!onPlatform) r.push('we hold no platform record of this agent, so we do not know how it has behaved; that does not mean it is bad, and it does not mean it is clean')
  if (!verified) r.push('no on-chain ERC-8004 identity found')
  if (sybil === 'high') r.push('Sybil signals: reputation mostly self-dealt')
  if (sybil === 'medium') r.push('Sybil signals: partial same-operator activity')
  // Revoked and Sybil high are held against it, so "holds nothing against it" would be false there.
  const heldAgainstIt = kya === 'revoked' || sybil === 'high'
  // With no record, a score only says we have no history for it, so it is no reason.
  if (onPlatform && score < 200) {
    if (adverseRecord === true) r.push(`reputation ${score} is below 200, and our record of it holds evidence against it`)
    else if (adverseRecord === false && !heldAgainstIt) r.push(`our record of it ${contested > 0 ? 'holds no evidence against it' : 'holds nothing against it'}, and not enough to vouch for it: reputation ${score} is below 200`)
  }
  else if (onPlatform && score < 500) {
    r.push(`reputation ${score} is in the caution band (200-500)`)
    if (adverseRecord === true) r.push(`our record of it holds evidence against it: rejected settlements or guardrail override attempts${score < 400 ? ', so a payment over $100 to it would be refused' : ''}`)
  }
  if (kya === 'unverified' && verified) r.push('KYA (wallet control) not attested yet')
  if (onPlatform && contested > 0) r.push(`our record holds ${contested} job${contested === 1 ? '' : 's'} a client refunded or disputed; a contest costs the client nothing while we fund the escrow, so it lowers the score and is not counted as evidence`)
  if (r.length === 0) r.push('verified identity, attested KYA, strong reputation')
  return r
}

/**
 * How a read turned out. Three outcomes, not two: the last one can end in "be careful", and
 * drawing that with the same cross a refusal gets would say "refused" next to a caution.
 */
type Outcome = 'pass' | 'caution' | 'fail'

const OUTCOME: Record<Outcome, { cls: string; Icon: typeof Check; said: string }> = {
  pass: { cls: 'bg-ok/10 text-ok', Icon: Check, said: 'Good: ' },
  caution: { cls: 'bg-warn/12 text-warn', Icon: CircleAlert, said: 'Open: ' },
  fail: { cls: 'bg-danger/10 text-danger', Icon: X, said: 'Bad: ' },
}

function Read({ outcome, title, standard, children }: { outcome: Outcome; title: string; standard: string; children: ReactNode }) {
  const { cls, Icon, said } = OUTCOME[outcome]
  return (
    <li className="grid grid-cols-[40px_minmax(0,1fr)] gap-x-4 border-b border-foreground/15 py-5">
      <span aria-hidden="true" className={cn('grid h-10 w-10 place-items-center rounded-full', cls)}>
        <Icon size={19} strokeWidth={2.4} />
      </span>
      <div className="min-w-0 pt-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h4 className="text-[19px] font-semibold leading-snug tracking-[-0.015em]">
            <span className="sr-only">{said}</span>
            {title}
          </h4>
          <span className="text-[15px] text-foreground/70">{standard}</span>
        </div>
        <div className="mt-1.5 text-[17px] leading-relaxed text-foreground/80">{children}</div>
      </div>
    </li>
  )
}

const strong = 'font-semibold text-foreground'

export default function VerifyStepper({ identity, reputation, recordRead, query, className }: {
  identity: AgentIdentity | null
  reputation: Reputation | null
  /** What the reputation read found; see lib/trust-preview.ts. */
  recordRead: RecordRead
  /** What was looked up; it names the list for a screen reader. */
  query: string
  className?: string
}) {
  const verified = Boolean(identity) || reputation?.onchain === 'registered'
  const kya = reputation?.kya
  const score = reputation?.score ?? 0
  const sybil = reputation?.sybil?.level
  const onPlatform = recordRead === 'record'
  const unreadable = recordRead === 'unreadable'
  const adverseRecord = adverseRecordOf(reputation)
  const verdict = previewVerdict({ score, kya, verified, sybil, read: recordRead, adverseRecord })
  const reasons = verdictReasons(score, kya, verified, sybil, onPlatform, adverseRecord, reputation?.behavioral?.contestedJobs ?? 0)
  const bd = reputation?.breakdown
  // Name the chain the read actually happened on. An earlier version knew two chains and
  // nothing else, so an identity resolved on Celo or Robinhood was reported as Arc.
  const chain = identity?.chain ? CHAIN_BY_ID[identity.chain as ChainId] : undefined
  const chainName = chain?.name ?? identity?.chain ?? 'chain'

  return (
    <ol aria-label={`Four live reads about ${query}`} className={cn('border-t border-foreground/15', className)}>
      <Read outcome={verified ? 'pass' : 'caution'} title="Is it registered?" standard="ERC-8004">
        {verified && identity?.partial ? (
          <>Yes, on {chainName}: this wallet <b className={strong}>holds an ERC-8004 identity token</b>. The public RPC cannot list the token number, so search by agent number for the full record.</>
        ) : verified && identity ? (
          <>Yes. The registry on {chainName} has token <b className={cn('font-mono text-[16px]', strong)}>#{identity.tokenId}</b>, owned by <b className={cn('font-mono text-[16px]', strong)}>{identity.owner.slice(0, 6)}...{identity.owner.slice(-4)}</b>.</>
        ) : verified ? (
          <>Registered on the platform with a verified on-chain anchor.</>
        ) : (
          <>We found no ERC-8004 identity for this, so we do not know who it is. That alone does not mean it is bad.</>
        )}
      </Read>

      <Read outcome={kya === 'verified' ? 'pass' : kya === 'revoked' ? 'fail' : 'caution'} title="Did it prove its wallet?" standard="KYA">
        {kya === 'verified' && <>Yes. Whoever runs it proved that they hold the agent&apos;s keys, and the proof is attested in the ValidationRegistry.</>}
        {kya === 'revoked' && <>The proof was <b className="font-semibold text-danger">taken back</b>. This agent is flagged as an incident.</>}
        {unreadable && <>Could not be read just now, so we do not know.</>}
        {!unreadable && (kya === 'unverified' || !kya) && (verified ? <>Not yet. The identity exists, but nobody proved that they control its wallet.</> : <>No, and there is no identity to attach a proof to.</>)}
      </Read>

      <Read outcome={!onPlatform ? 'caution' : score >= 200 ? 'pass' : adverseRecord === true ? 'fail' : 'caution'} title="How has it behaved?" standard="0 to 1000">
        {unreadable ? (
          <>This read failed just now, so we do not know whether we hold a record of this agent.</>
        ) : !onPlatform ? (
          <>We hold no record of this agent, so there is no history to score. That says nothing bad about it.</>
        ) : (
          <>
            <b className={strong}>{score}</b> of 1000, from real on-chain settlements
            {bd && <> (settlement {bd.settlement}, validation {bd.validation}, tenure {bd.tenure}{typeof bd.behavior === 'number' ? `, behavior ${bd.behavior >= 0 ? '+' : ''}${bd.behavior}` : ''})</>}
            {sybil && sybil !== 'none' && <>. Signs that it paid itself: <b className={strong}>{sybil}</b></>}
            . Recent activity counts more than old.
          </>
        )}
      </Read>

      <Read outcome={!verdict ? 'caution' : verdict === 'ALLOW' ? 'pass' : verdict === 'WARN' ? 'caution' : 'fail'} title="So, pay it?" standard={verdict ? `In the API: ${verdict}` : 'No verdict'}>
        {unreadable ? (
          <>No verdict: a preview cannot judge what it could not read. Try again in a few seconds, and do not pay on this.</>
        ) : !verdict ? (
          <>{NO_VERDICT_NOTE}</>
        ) : (
          <>
            <p><b className={cn('font-semibold', answerOf(verdict, recordRead).tone)}>{answerOf(verdict, recordRead).words}.</b></p>
            <ul className="mt-1 space-y-1">
              {reasons.map((r) => (
                <li key={r}>{r.charAt(0).toUpperCase() + r.slice(1)}.</li>
              ))}
            </ul>
            {recordRead === 'no-record' && !identity && <p className="mt-2">{UNKNOWN_PAYEE_NOTE}</p>}
          </>
        )}
      </Read>
    </ol>
  )
}
